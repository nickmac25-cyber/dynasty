import { norm } from "./dynastyEngine";
import type {
  DkCompetition,
  DkEnrichedPlayer,
  DkEntryRow,
  DkEntrySlotValue,
  DkLineupSlot,
  DkPosition,
  DkRawDraftable,
  DkSavedLineup,
  DkSlateMode,
  DkSlatePayload,
  DkSlateSummary,
  DkSlotLabel,
  Position,
  SlimPlayer,
  WeeklyContextPayload,
} from "../types/dynasty";

export interface DkSlatesResponse {
  cachedAt: number;
  ttlMs: number;
  defaultDraftGroupId: number | null;
  slates: DkSlateSummary[];
}

export type DkOptimizeObjective = "projection" | "ceiling";
export type DkStackStrategy = "none" | "qb_stack" | "game_stack" | "onslaught";

export const CLASSIC_SLOTS: Array<{ label: DkSlotLabel; accepts: DkPosition[] }> = [
  { label: "QB", accepts: ["QB"] },
  { label: "RB", accepts: ["RB"] },
  { label: "RB", accepts: ["RB"] },
  { label: "WR", accepts: ["WR"] },
  { label: "WR", accepts: ["WR"] },
  { label: "WR", accepts: ["WR"] },
  { label: "TE", accepts: ["TE"] },
  { label: "FLEX", accepts: ["RB", "WR", "TE"] },
  { label: "DST", accepts: ["DST"] },
];

export const SHOWDOWN_SLOTS: Array<{ label: DkSlotLabel; accepts: DkPosition[] }> = [
  { label: "CPT", accepts: ["QB", "RB", "WR", "TE", "K", "DST"] },
  { label: "FLEX", accepts: ["QB", "RB", "WR", "TE", "K", "DST"] },
  { label: "FLEX", accepts: ["QB", "RB", "WR", "TE", "K", "DST"] },
  { label: "FLEX", accepts: ["QB", "RB", "WR", "TE", "K", "DST"] },
  { label: "FLEX", accepts: ["QB", "RB", "WR", "TE", "K", "DST"] },
  { label: "FLEX", accepts: ["QB", "RB", "WR", "TE", "K", "DST"] },
];

export function createEmptyLineupSlots(mode: DkSlateMode): DkLineupSlot[] {
  const template = mode === "showdown" ? SHOWDOWN_SLOTS : CLASSIC_SLOTS;
  return template.map((s, idx) => ({
    slotIndex: idx,
    slotLabel: s.label,
    acceptedPositions: s.accepts,
    player: null,
  }));
}

const clientDkSlateCache = new Map<number, { ts: number; data: DkSlatePayload }>();
const CLIENT_DK_TTL = 2 * 60 * 1000;

interface RawDkApiResponse {
  draftables?: Array<{
    draftableId?: number;
    playerId?: number;
    playerDkId?: number;
    displayName?: string;
    shortName?: string;
    position?: string;
    rosterSlotId?: number;
    salary?: number;
    isDisabled?: boolean;
    status?: string;
    newsStatus?: string;
    playerImage50?: string;
    teamAbbreviation?: string;
    competition?: { competitionId?: number; name?: string; startTime?: string };
    draftStatAttributes?: Array<{ id?: number; value?: string; sortValue?: string; quality?: string }>;
  }>;
  competitions?: Array<{
    competitionId?: number;
    name?: string;
    startTime?: string;
    venue?: string;
    weather?: { icon?: string; isDome?: boolean };
    homeTeam?: { abbreviation?: string };
    awayTeam?: { abbreviation?: string };
  }>;
}

function normalizeClientDkDraftables(draftGroupId: number, raw: RawDkApiResponse): DkSlatePayload {
  const rawCompetitions = Array.isArray(raw.competitions) ? raw.competitions : [];
  const compMap = new Map<number, DkCompetition>();

  for (const c of rawCompetitions) {
    const cid = Number(c.competitionId || 0);
    if (!cid) continue;
    const nameStr = String(c.name || "");
    const parts = nameStr.split("@").map((s) => s.trim());
    const awayTeam = String(c.awayTeam?.abbreviation || parts[0] || "");
    const homeTeam = String(c.homeTeam?.abbreviation || parts[1] || "");
    compMap.set(cid, {
      competitionId: cid,
      name: nameStr || `${awayTeam} @ ${homeTeam}`,
      awayTeam,
      homeTeam,
      startTime: String(c.startTime || ""),
      venue: String(c.venue || ""),
      isDome: Boolean(c.weather?.isDome),
      weatherIcon: c.weather?.icon ? String(c.weather.icon) : null,
    });
  }

  const rawDraftables = Array.isArray(raw.draftables) ? raw.draftables : [];
  const isShowdown = rawDraftables.some((d) => d.rosterSlotId === 511 || d.rosterSlotId === 512);
  const mode: DkSlateMode = isShowdown ? "showdown" : "classic";

  const validPos = new Set<DkPosition>(["QB", "RB", "WR", "TE", "K", "DST"]);
  const flexSalaryByPlayerId = new Map<number, number>();
  if (isShowdown) {
    for (const d of rawDraftables) {
      if (d.rosterSlotId === 512 && d.playerId && typeof d.salary === "number") {
        flexSalaryByPlayerId.set(d.playerId, d.salary);
      }
    }
  }

  const seenClassicPlayerIds = new Set<number>();
  const players: DkRawDraftable[] = [];
  const ordered = isShowdown
    ? rawDraftables
    : [...rawDraftables].sort((a, b) => (a.rosterSlotId === 70 ? 1 : 0) - (b.rosterSlotId === 70 ? 1 : 0));

  for (const d of ordered) {
    if (d.isDisabled) continue;
    const pos = String(d.position || "").toUpperCase() as DkPosition;
    if (!validPos.has(pos)) continue;
    const salary = Number(d.salary || 0);
    const playerId = Number(d.playerId || 0);
    const rosterSlotId = Number(d.rosterSlotId || 0);
    if (!playerId || salary <= 0) continue;

    if (!isShowdown) {
      if (seenClassicPlayerIds.has(playerId)) continue;
      seenClassicPlayerIds.add(playerId);
    }

    const isCaptain = isShowdown && rosterSlotId === 511;
    const compId = Number(d.competition?.competitionId || 0);
    const comp = compMap.get(compId);
    const teamAbbr = String(d.teamAbbreviation || "").toUpperCase();
    let oppAbbr = "";
    let isHome = false;
    if (comp) {
      if (comp.homeTeam.toUpperCase() === teamAbbr) {
        oppAbbr = comp.awayTeam.toUpperCase();
        isHome = true;
      } else if (comp.awayTeam.toUpperCase() === teamAbbr) {
        oppAbbr = comp.homeTeam.toUpperCase();
        isHome = false;
      }
    }

    const attrs = Array.isArray(d.draftStatAttributes) ? d.draftStatAttributes : [];
    const fppgAttr = attrs.find((a) => a.id === 90);
    const oprkAttr = attrs.find((a) => a.id === -2);
    const fppg = Number(fppgAttr?.sortValue ?? fppgAttr?.value ?? 0) || 0;
    const oprkRankNum = Number(oprkAttr?.sortValue);
    const oprkRank = Number.isFinite(oprkRankNum) && oprkRankNum > 0 ? oprkRankNum : null;
    const qRaw = oprkAttr?.quality;
    const oprkQuality = qRaw === "High" || qRaw === "Medium" || qRaw === "Low" ? qRaw : null;

    players.push({
      draftableId: Number(d.draftableId || 0),
      playerId,
      playerDkId: Number(d.playerDkId || playerId),
      displayName: String(d.displayName || d.shortName || ""),
      shortName: String(d.shortName || d.displayName || ""),
      position: pos,
      rosterSlotId,
      isCaptain,
      flexEligible: isShowdown ? !isCaptain : ["RB", "WR", "TE"].includes(pos),
      salary,
      flexBaseSalary: isCaptain
        ? flexSalaryByPlayerId.get(playerId) || Math.round(salary / 1.5 / 100) * 100
        : salary,
      teamAbbreviation: teamAbbr,
      opponentAbbreviation: oppAbbr,
      isHome,
      competitionId: compId,
      matchup: comp?.name || String(d.competition?.name || ""),
      startTime: comp?.startTime || String(d.competition?.startTime || ""),
      isDome: Boolean(comp?.isDome),
      fppg: Math.round(fppg * 10) / 10,
      oprk: String(oprkAttr?.value || "—"),
      oprkRank,
      oprkQuality,
      status: String(d.status || "None"),
      newsStatus: String(d.newsStatus || ""),
      playerImage: d.playerImage50 ? String(d.playerImage50) : null,
    });
  }

  return {
    draftGroupId,
    mode,
    salaryCap: 50000,
    cachedAt: Date.now(),
    ttlMs: CLIENT_DK_TTL,
    source: "draftkings-live",
    competitions: Array.from(compMap.values()),
    players,
  };
}

async function tryBackendDkJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    const ct = res.headers.get("content-type") || "";
    if (!res.ok || !ct.includes("application/json")) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function formatDkKickoffShort(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export async function fetchDkSlates(force = false): Promise<DkSlatesResponse> {
  const backend = await tryBackendDkJson<DkSlatesResponse & { error?: string }>(
    `./api/dk/slates${force ? "?force=1" : ""}`
  );
  if (backend && !backend.error && Array.isArray(backend.slates) && backend.slates.length > 0) {
    return backend;
  }

  // Direct CORS-open DraftKings fallback (works on GitHub Pages, static builds, and Shared App URL)
  type DirectDgPayload = {
    draftGroups?: Array<{
      draftGroupId?: number;
      gameTypeId?: number;
      startTimeSuffix?: string;
      minStartTime?: string;
      leagues?: Array<{ leagueAbbreviation?: string }>;
      games?: Array<unknown>;
    }>;
  };

  const dgRes = await fetch("https://api.draftkings.com/draftgroups/v1/?format=json");
  if (!dgRes.ok) {
    throw new Error("Unable to reach DraftKings live slates. You can import a DKSalaries.csv file below.");
  }
  const dgJson = (await dgRes.json()) as DirectDgPayload;
  const supportedTypes = new Set([1, 96, 108]);
  const realNflGroups = (dgJson.draftGroups || [])
    .filter(
      (g) =>
        supportedTypes.has(Number(g.gameTypeId || 0)) &&
        (g.leagues || []).some((l) => String(l.leagueAbbreviation || "").toUpperCase() === "NFL") &&
        Array.isArray(g.games) &&
        g.games.length > 0
    )
    .sort((a, b) => {
      const aTime = Date.parse(String(a.minStartTime || "")) || 0;
      const bTime = Date.parse(String(b.minStartTime || "")) || 0;
      if (Math.abs(aTime - bTime) > 12 * 3600 * 1000) return aTime - bTime;
      return (a.gameTypeId === 1 ? 0 : 1) - (b.gameTypeId === 1 ? 0 : 1);
    })
    .slice(0, 14);

  const slates: DkSlateSummary[] = await Promise.all(
    realNflGroups.map(async (g) => {
      const dgId = Number(g.draftGroupId || 0);
      const gameTypeId = Number(g.gameTypeId || 1);
      let playerCount = 0;
      let gameCount = Array.isArray(g.games) ? g.games.length : 0;
      try {
        const slate = await fetchDkSlate(dgId, force);
        playerCount = slate.players.length;
        if (slate.competitions.length > 0) gameCount = slate.competitions.length;
      } catch {
        playerCount = 0;
      }
      const suffix = String(g.startTimeSuffix || "").trim();
      const modeLabel =
        gameTypeId === 1 ? "Classic" : gameTypeId === 108 ? "In-Game Showdown" : "Showdown CPT";
      const timeStr = formatDkKickoffShort(String(g.minStartTime || ""));
      const label = `${timeStr ? `${timeStr} · ` : ""}${modeLabel}${suffix ? ` ${suffix}` : ""} (${gameCount} ${
        gameCount === 1 ? "Game" : "Games"
      })`;

      return {
        draftGroupId: dgId,
        gameTypeId,
        mode: gameTypeId === 1 ? ("classic" as const) : ("showdown" as const),
        label,
        contestTitle: label,
        startTime: String(g.minStartTime || ""),
        gameCount,
        playerCount,
        hasSalaries: playerCount > 0,
        salaryCap: 50000,
        contestCount: 0,
      };
    })
  );

  slates.sort((a, b) => {
    if (a.hasSalaries !== b.hasSalaries) return a.hasSalaries ? -1 : 1;
    if (a.mode !== b.mode) return a.mode === "classic" ? -1 : 1;
    if (b.gameCount !== a.gameCount) return b.gameCount - a.gameCount;
    return (Date.parse(a.startTime) || 0) - (Date.parse(b.startTime) || 0);
  });

  if (!slates.length) {
    throw new Error("No active DraftKings NFL slates found. You can import a DKSalaries.csv file below.");
  }

  return {
    cachedAt: Date.now(),
    ttlMs: 5 * 60 * 1000,
    defaultDraftGroupId: slates.find((s) => s.hasSalaries)?.draftGroupId ?? slates[0]?.draftGroupId ?? null,
    slates,
  };
}

export async function fetchDkSlate(draftGroupId: number, force = false): Promise<DkSlatePayload> {
  const cached = clientDkSlateCache.get(draftGroupId);
  if (!force && cached && Date.now() - cached.ts < CLIENT_DK_TTL) {
    return cached.data;
  }

  const backend = await tryBackendDkJson<DkSlatePayload & { error?: string }>(
    `./api/dk/slate/${draftGroupId}${force ? "?force=1" : ""}`
  );
  if (backend && !backend.error && Array.isArray(backend.players)) {
    clientDkSlateCache.set(draftGroupId, { ts: Date.now(), data: backend });
    return backend;
  }

  const res = await fetch(
    `https://api.draftkings.com/draftgroups/v1/draftgroups/${draftGroupId}/draftables`
  );
  if (!res.ok) {
    if (cached) return cached.data;
    throw new Error("Unable to fetch DraftKings slate salaries. Try importing DKSalaries.csv.");
  }
  const raw = (await res.json()) as RawDkApiResponse;
  const normalized = normalizeClientDkDraftables(draftGroupId, raw);
  clientDkSlateCache.set(draftGroupId, { ts: Date.now(), data: normalized });
  return normalized;
}

function parseCsvMatrix(text: string): string[][] {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const out: string[] = [];
      let cur = "";
      let inQ = false;
      for (const ch of line) {
        if (ch === '"') inQ = !inQ;
        else if (ch === "," && !inQ) {
          out.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    })
    .filter((r) => r.some((cell) => cell.length > 0));
}

function parseEntrySlotCell(slotLabel: DkSlotLabel, rawText: string): DkEntrySlotValue {
  const trimmed = (rawText || "").trim();
  const locked = /\(LOCKED\)/i.test(trimmed);
  const cleaned = trimmed.replace(/\s*\(LOCKED\)/gi, "").trim();
  const idMatch = cleaned.match(/^(.*?)\s*\((\d+)\)\s*$/);
  const playerName = idMatch ? idMatch[1].trim() : cleaned;
  const playerDkId = idMatch ? Number(idMatch[2]) : null;
  return {
    slotLabel,
    rawText: trimmed,
    playerName,
    playerDkId: playerDkId && Number.isFinite(playerDkId) ? playerDkId : null,
    locked,
  };
}

export interface DkCsvBundle {
  slate: DkSlatePayload | null;
  entries: DkEntryRow[];
}

export function parseDraftKingsCsvBundle(csvText: string, labelHint = "Imported DK CSV"): DkCsvBundle {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    throw new Error("The CSV file did not contain enough rows.");
  }

  const header = matrix[0].map((h) => h.trim());
  const dataRows = matrix.slice(1);

  const entryIdIdx = header.findIndex((h) => h.toLowerCase() === "entry id");
  const contestNameIdx = header.findIndex((h) => h.toLowerCase() === "contest name");
  const contestIdIdx = header.findIndex((h) => h.toLowerCase() === "contest id");
  const entryFeeIdx = header.findIndex((h) => h.toLowerCase() === "entry fee");

  const entries: DkEntryRow[] = [];
  if (entryIdIdx >= 0) {
    const slotCols: Array<{ idx: number; label: DkSlotLabel }> = [];
    const validSlotLabels = new Set<DkSlotLabel>(["QB", "RB", "WR", "TE", "FLEX", "DST", "CPT"]);
    for (let c = entryIdIdx + 1; c < header.length; c++) {
      const rawH = header[c].toUpperCase();
      if (!rawH || rawH === "INSTRUCTIONS") break;
      if (validSlotLabels.has(rawH as DkSlotLabel)) {
        slotCols.push({ idx: c, label: rawH as DkSlotLabel });
      }
    }
    const entryMode: DkSlateMode = slotCols.some((s) => s.label === "CPT") ? "showdown" : "classic";

    for (const row of dataRows) {
      const eid = (row[entryIdIdx] || "").trim();
      if (!eid || !/^\d+$/.test(eid)) continue;
      entries.push({
        entryId: eid,
        contestName: contestNameIdx >= 0 ? row[contestNameIdx] || "" : "",
        contestId: contestIdIdx >= 0 ? row[contestIdIdx] || "" : "",
        entryFee: entryFeeIdx >= 0 ? row[entryFeeIdx] || "" : "",
        mode: entryMode,
        slots: slotCols.map((sc) => parseEntrySlotCell(sc.label, row[sc.idx] || "")),
      });
    }
  }

  // Locate salary-pool columns (works for both DKSalaries.csv and embedded pool inside DKEntries.csv)
  const findCol = (names: string[], searchStart = 0) => {
    for (let i = searchStart; i < header.length; i++) {
      if (names.includes(header[i].toLowerCase())) return i;
    }
    return -1;
  };
  const poolStart = entryIdIdx >= 0 ? Math.max(0, findCol(["position", "pos"], entryIdIdx + 1)) : 0;
  const colPos = findCol(["position", "pos"], poolStart);
  const colName = findCol(["name", "displayname"], poolStart);
  const colId = findCol(["id", "playerid"], poolStart);
  const colRosterPos = findCol(["roster position"], poolStart);
  const colSalary = findCol(["salary"], poolStart);
  const colGameInfo = findCol(["game info"], poolStart);
  const colTeam = findCol(["teamabbrev", "team"], poolStart);
  const colFppg = findCol(["avgpointspergame", "fppg"], poolStart);

  let slate: DkSlatePayload | null = null;
  if (colPos >= 0 && colName >= 0 && colSalary >= 0) {
    const isShowdown =
      colRosterPos >= 0 &&
      dataRows.some((r) => (r[colRosterPos] || "").toUpperCase().includes("CPT"));
    const mode: DkSlateMode = isShowdown ? "showdown" : "classic";
    const compMap = new Map<string, DkCompetition>();
    const players: DkRawDraftable[] = [];
    const validPos = new Set<DkPosition>(["QB", "RB", "WR", "TE", "K", "DST"]);

    dataRows.forEach((r, idx) => {
      const posRaw = (r[colPos] || "").toUpperCase() as DkPosition;
      if (!validPos.has(posRaw)) return;
      const rosterPos = colRosterPos >= 0 ? (r[colRosterPos] || "").toUpperCase() : "";
      const isCaptain = isShowdown && rosterPos.includes("CPT");
      const name = (r[colName] || "").trim();
      const dkId = colId >= 0 ? Number(r[colId] || 900000 + idx) : 900000 + idx;
      const salary = Number(String(r[colSalary] || "0").replace(/[$,]/g, "")) || 0;
      const fppg = colFppg >= 0 ? Number(r[colFppg] || 0) || 0 : 0;
      const team = colTeam >= 0 ? (r[colTeam] || "").toUpperCase() : "";
      const gameInfo = colGameInfo >= 0 ? r[colGameInfo] || "" : "";
      const matchupMatch = gameInfo.match(/^([A-Z]{2,4}@[A-Z]{2,4})/);
      const matchup = matchupMatch ? matchupMatch[1].replace("@", " @ ") : `${team} Game`;

      const parts = matchup.split("@").map((s) => s.trim());
      const awayTeam = parts[0] || team;
      const homeTeam = parts[1] || "";
      const opp = team === awayTeam ? homeTeam : awayTeam;

      if (!compMap.has(matchup)) {
        compMap.set(matchup, {
          competitionId: 1000 + compMap.size,
          name: matchup,
          awayTeam,
          homeTeam,
          startTime: "",
          venue: labelHint,
          isDome: false,
          weatherIcon: null,
        });
      }
      const comp = compMap.get(matchup)!;
      if (!name || salary <= 0) return;

      players.push({
        draftableId: dkId * 10 + (isCaptain ? 1 : 0),
        playerId: dkId,
        playerDkId: dkId,
        displayName: name,
        shortName: name,
        position: posRaw,
        rosterSlotId: isCaptain ? 511 : isShowdown ? 512 : 66,
        isCaptain,
        flexEligible: isShowdown ? !isCaptain : ["RB", "WR", "TE"].includes(posRaw),
        salary,
        flexBaseSalary: isCaptain ? Math.round(salary / 1.5 / 100) * 100 : salary,
        teamAbbreviation: team,
        opponentAbbreviation: opp,
        isHome: team === homeTeam,
        competitionId: comp.competitionId,
        matchup,
        startTime: "",
        isDome: false,
        fppg: Math.round(fppg * 10) / 10,
        oprk: "—",
        oprkRank: null,
        oprkQuality: null,
        status: "None",
        newsStatus: "",
        playerImage: null,
      });
    });

    if (players.length > 0) {
      slate = {
        draftGroupId: Date.now(),
        mode,
        salaryCap: 50000,
        cachedAt: Date.now(),
        ttlMs: 0,
        source: "csv-import",
        competitions: Array.from(compMap.values()),
        players,
      };
    }
  }

  if (!slate && !entries.length) {
    throw new Error("No valid DraftKings salaries or DKEntries rows found in that CSV.");
  }

  return { slate, entries };
}

export function parseDraftKingsCsv(csvText: string, labelHint = "Imported DK CSV"): DkSlatePayload {
  const bundle = parseDraftKingsCsvBundle(csvText, labelHint);
  if (!bundle.slate) {
    throw new Error("The CSV file did not contain salary pool rows.");
  }
  return bundle.slate;
}

function calcSleeperDkProjection(stats: Record<string, number>, pos: Position): number {
  const passYd = Number(stats.pass_yd || 0);
  const passTd = Number(stats.pass_td || 0);
  const passInt = Number(stats.pass_int || 0);
  const rushYd = Number(stats.rush_yd || 0);
  const rushTd = Number(stats.rush_td || 0);
  const rec = Number(stats.rec || 0);
  const recYd = Number(stats.rec_yd || 0);
  const recTd = Number(stats.rec_td || 0);
  const fumLost = Number(stats.fum_lost || 0);

  let pts =
    passYd * 0.04 +
    passTd * 4 -
    passInt * 1 +
    rushYd * 0.1 +
    rushTd * 6 +
    rec * 1 +
    recYd * 0.1 +
    recTd * 6 -
    fumLost * 1;

  // DraftKings 300-yd passing & 100-yd rushing/receiving bonuses (probabilistic smooth tail)
  if (pos === "QB" && passYd >= 265) {
    pts += passYd >= 300 ? 3 : Math.min(2.2, ((passYd - 265) / 35) * 1.8);
  }
  if (rushYd >= 85) {
    pts += rushYd >= 100 ? 3 : ((rushYd - 85) / 15) * 1.6;
  }
  if (recYd >= 85) {
    pts += recYd >= 100 ? 3 : ((recYd - 85) / 15) * 1.6;
  }

  return Math.max(0, Math.round(pts * 10) / 10);
}

const TEAM_ALIAS_TO_SLEEPER: Record<string, string> = {
  JAC: "JAX",
  WSH: "WAS",
  LA: "LAR",
};

function normTeam(t: string): string {
  const up = (t || "").toUpperCase().trim();
  return TEAM_ALIAS_TO_SLEEPER[up] || up;
}

export function enrichDkPlayers(
  slate: DkSlatePayload,
  pmap: Record<string, SlimPlayer> | null,
  weeklyContext: WeeklyContextPayload | null,
  customProjections: Record<string, number>
): DkEnrichedPlayer[] {
  // Build fast lookup index from Sleeper pmap (normalized name + pos)
  const sleeperByNamePos = new Map<string, string>();
  const sleeperByName = new Map<string, string>();
  if (pmap) {
    for (const [sid, sp] of Object.entries(pmap)) {
      const n = norm(sp.full_name);
      if (!n) continue;
      sleeperByNamePos.set(`${n}|${sp.position}`, sid);
      if (!sleeperByName.has(n)) sleeperByName.set(n, sid);
    }
  }

  return slate.players.map((p) => {
    const key = `${p.playerId}|${p.isCaptain ? "CPT" : "FLEX"}`;
    const isOff = p.position === "QB" || p.position === "RB" || p.position === "WR" || p.position === "TE";
    const normN = norm(p.displayName);
    const sid = isOff
      ? sleeperByNamePos.get(`${normN}|${p.position}`) || sleeperByName.get(normN) || null
      : null;

    const projEntry = sid && weeklyContext ? weeklyContext.projections[sid] : undefined;
    const recentWeeks = sid && weeklyContext ? weeklyContext.recentStats[sid] || [] : [];
    const sleeperProjPts =
      projEntry && isOff ? calcSleeperDkProjection(projEntry.stats, p.position as Position) : null;

    const latestSnap =
      recentWeeks.find((w) => w.snapPct !== null)?.snapPct ?? null;
    const activeRecent = recentWeeks.filter((w) => w.ptsPpr > 0 || (w.offSnaps ?? 0) > 5);
    const recentAvgPts = activeRecent.length
      ? Math.round((activeRecent.reduce((s, w) => s + w.ptsPpr, 0) / activeRecent.length) * 10) / 10
      : null;

    const oppNorm = normTeam(p.opponentAbbreviation);
    const dvpRank =
      isOff && oppNorm && weeklyContext?.dvp?.[oppNorm]?.[p.position as Position]
        ? weeklyContext.dvp[oppNorm][p.position as Position].rank
        : null;

    // Base projection synthesis:
    // Combine Sleeper DK-adjusted weekly projection, DK live FPPG, and recent form
    const salaryImpliedBase =
      p.position === "DST"
        ? 4.2 + (p.flexBaseSalary - 2000) * 0.0021
        : p.position === "K"
        ? 5.8 + (p.flexBaseSalary - 3800) * 0.0016
        : Math.max(2.5, (p.flexBaseSalary / 1000) * 2.35);

    let baseProj = p.fppg > 0 ? p.fppg : salaryImpliedBase;
    if (sleeperProjPts !== null && sleeperProjPts > 0) {
      if (p.fppg > 0) {
        baseProj = sleeperProjPts * 0.52 + p.fppg * 0.33 + (recentAvgPts ?? p.fppg) * 0.15;
      } else {
        baseProj = sleeperProjPts * 0.72 + (recentAvgPts ?? sleeperProjPts) * 0.28;
      }
    } else if (recentAvgPts !== null && recentAvgPts > 0 && p.fppg > 0) {
      baseProj = p.fppg * 0.65 + recentAvgPts * 0.35;
    }

    // Matchup & environment adjustments (subtle, realistic)
    let envMult = 1.0;
    const notes: string[] = [];

    if (p.oprkQuality === "High") {
      envMult += 0.055;
      notes.push(`Soft OPRK (${p.oprk})`);
    } else if (p.oprkQuality === "Low") {
      envMult -= 0.045;
      notes.push(`Tough OPRK (${p.oprk})`);
    } else if (dvpRank !== null) {
      if (dvpRank <= 8) {
        envMult += 0.045;
        notes.push(`Top-8 DvP (#${dvpRank})`);
      } else if (dvpRank >= 25) {
        envMult -= 0.04;
        notes.push(`Tough DvP (#${dvpRank})`);
      }
    }

    if (p.isDome && p.position !== "DST") {
      envMult += 0.025;
      notes.push("Dome");
    }

    if (latestSnap !== null && latestSnap >= 75) {
      notes.push(`${Math.round(latestSnap)}% snaps`);
    }

    const st = (p.status || "None").toUpperCase();
    let statusMult = 1.0;
    if (st === "OUT" || st === "O" || st === "IR" || st === "SUSP" || st === "NA") {
      statusMult = 0;
      notes.unshift(`Status: ${st}`);
    } else if (st === "D" || st === "DOUBTFUL") {
      statusMult = 0.35;
      notes.unshift("Doubtful");
    } else if (st === "Q" || st === "QUESTIONABLE") {
      statusMult = 0.94;
      notes.unshift("Questionable");
    }

    const captainMult = p.isCaptain ? 1.5 : 1.0;
    const projPts = Math.round(Math.max(0, baseProj * envMult * statusMult * captainMult) * 10) / 10;
    const customProjPts = typeof customProjections[key] === "number" ? customProjections[key] : null;
    const effectiveProj = customProjPts !== null ? Math.max(0, Math.round(customProjPts * 10) / 10) : projPts;

    // Volatility curve by position for realistic Floor & GPP Ceiling
    const ceilMult =
      p.position === "WR"
        ? 1.52
        : p.position === "RB"
        ? 1.44
        : p.position === "TE"
        ? 1.56
        : p.position === "QB"
        ? 1.38
        : 1.48;
    const floorMult =
      p.position === "QB"
        ? 0.64
        : p.position === "RB"
        ? 0.56
        : p.position === "WR"
        ? 0.45
        : p.position === "TE"
        ? 0.42
        : 0.35;

    const ceilingPts = Math.round(effectiveProj * ceilMult * 10) / 10;
    const floorPts = Math.round(effectiveProj * floorMult * 10) / 10;
    const valuePer1k = p.salary > 0 ? Math.round((effectiveProj / (p.salary / 1000)) * 100) / 100 : 0;

    const valueTier: DkEnrichedPlayer["valueTier"] =
      valuePer1k >= 3.1
        ? "Core Value"
        : valuePer1k >= 2.55
        ? "Strong Value"
        : valuePer1k >= 2.0
        ? "Fair"
        : "Low Value";

    if (!notes.length) {
      if (valuePer1k >= 3.0) notes.push(`${valuePer1k.toFixed(1)}x salary value`);
      else if (p.fppg > 0) notes.push(`${p.fppg.toFixed(1)} FPPG baseline`);
      else notes.push("Salary-implied baseline");
    }

    return {
      ...p,
      key,
      sleeperId: sid,
      sleeperProjPts,
      recentSnapPct: latestSnap,
      recentAvgPts,
      dvpRank,
      projPts,
      customProjPts,
      effectiveProj,
      floorPts,
      ceilingPts,
      valuePer1k,
      valueTier,
      edgeNote: notes.slice(0, 3).join(" · "),
    };
  });
}

export interface OptimizeLineupOptions {
  mode: DkSlateMode;
  salaryCap: number;
  players: DkEnrichedPlayer[];
  lockedKeys: string[];
  excludedKeys: string[];
  objective: DkOptimizeObjective;
  stackStrategy: DkStackStrategy;
  minSalaryPct?: number;
}

export interface OptimizeLineupResult {
  ok: boolean;
  error?: string;
  slots: DkLineupSlot[];
  salaryUsed: number;
  projPts: number;
  ceilingPts: number;
  stackSummary: string;
}

export function optimizeDkLineup(opts: OptimizeLineupOptions): OptimizeLineupResult {
  const {
    mode,
    salaryCap,
    players,
    lockedKeys,
    excludedKeys,
    objective,
    stackStrategy,
    minSalaryPct = 0.9,
  } = opts;

  const excludedSet = new Set(excludedKeys);
  const lockedSet = new Set(lockedKeys);
  const byKey = new Map(players.map((p) => [p.key, p]));

  const lockedPlayers = lockedKeys
    .map((k) => byKey.get(k))
    .filter((p): p is DkEnrichedPlayer => Boolean(p && !excludedSet.has(p.key)));

  const scoreOf = (p: DkEnrichedPlayer) => (objective === "ceiling" ? p.ceilingPts : p.effectiveProj);

  if (mode === "showdown") {
    return optimizeShowdown({
      salaryCap,
      players,
      lockedPlayers,
      lockedSet,
      excludedSet,
      scoreOf,
      stackStrategy,
      minSalaryPct,
    });
  }

  return optimizeClassic({
    salaryCap,
    players,
    lockedPlayers,
    lockedSet,
    excludedSet,
    scoreOf,
    stackStrategy,
    minSalaryPct,
  });
}

function optimizeShowdown(params: {
  salaryCap: number;
  players: DkEnrichedPlayer[];
  lockedPlayers: DkEnrichedPlayer[];
  lockedSet: Set<string>;
  excludedSet: Set<string>;
  scoreOf: (p: DkEnrichedPlayer) => number;
  stackStrategy: DkStackStrategy;
  minSalaryPct: number;
}): OptimizeLineupResult {
  const { salaryCap, players, lockedPlayers, lockedSet, excludedSet, scoreOf, stackStrategy, minSalaryPct } = params;

  const lockedCpts = lockedPlayers.filter((p) => p.isCaptain);
  const lockedFlex = lockedPlayers.filter((p) => !p.isCaptain);
  if (lockedCpts.length > 1) {
    return {
      ok: false,
      error: "Showdown only allows 1 locked Captain (CPT).",
      slots: createEmptyLineupSlots("showdown"),
      salaryUsed: 0,
      projPts: 0,
      ceilingPts: 0,
      stackSummary: "",
    };
  }
  if (lockedFlex.length > 5) {
    return {
      ok: false,
      error: "Showdown only allows up to 5 locked FLEX players.",
      slots: createEmptyLineupSlots("showdown"),
      salaryUsed: 0,
      projPts: 0,
      ceilingPts: 0,
      stackSummary: "",
    };
  }

  const lockedSalary = lockedPlayers.reduce((s, p) => s + p.salary, 0);
  if (lockedSalary > salaryCap) {
    return {
      ok: false,
      error: `Locked players exceed the $${salaryCap.toLocaleString()} salary cap.`,
      slots: createEmptyLineupSlots("showdown"),
      salaryUsed: lockedSalary,
      projPts: 0,
      ceilingPts: 0,
      stackSummary: "",
    };
  }

  const active = players.filter(
    (p) => !excludedSet.has(p.key) && (lockedSet.has(p.key) || p.effectiveProj > 0.2)
  );
  const cptPool = (lockedCpts.length === 1 ? lockedCpts : active.filter((p) => p.isCaptain))
    .slice()
    .sort((a, b) => scoreOf(b) - scoreOf(a))
    .slice(0, 14);
  const flexPool = active
    .filter((p) => !p.isCaptain && !lockedSet.has(p.key))
    .sort((a, b) => scoreOf(b) * 0.7 + b.valuePer1k * 2.2 - (scoreOf(a) * 0.7 + a.valuePer1k * 2.2))
    .slice(0, 26);

  // Merge top high-salary studs + top cheap value flexes to guarantee cap feasibility
  const flexByValue = active
    .filter((p) => !p.isCaptain && !lockedSet.has(p.key))
    .sort((a, b) => b.valuePer1k - a.valuePer1k || a.salary - b.salary)
    .slice(0, 14);
  const mergedFlexMap = new Map<string, DkEnrichedPlayer>();
  for (const p of [...flexPool, ...flexByValue]) mergedFlexMap.set(p.key, p);
  const candidateFlex = Array.from(mergedFlexMap.values()).sort((a, b) => scoreOf(b) - scoreOf(a));

  const needFlex = 5 - lockedFlex.length;
  const minSal = salaryCap * minSalaryPct;

  let bestScore = -1;
  let bestLineup: { cpt: DkEnrichedPlayer; flex: DkEnrichedPlayer[]; sal: number } | null = null;

  for (const cpt of cptPool) {
    // Cannot share playerId with lockedFlex
    if (lockedFlex.some((f) => f.playerId === cpt.playerId)) continue;
    const availFlex = candidateFlex.filter((f) => f.playerId !== cpt.playerId);
    if (availFlex.length < needFlex) continue;

    const chosen: DkEnrichedPlayer[] = [...lockedFlex];
    const usedIds = new Set(chosen.map((c) => c.playerId));
    usedIds.add(cpt.playerId);

    const dfs = (startIdx: number, remSal: number, curScore: number) => {
      const left = 5 - chosen.length;
      if (left === 0) {
        const totalSal = salaryCap - remSal;
        if (totalSal < minSal && bestLineup) return;
        let bonus = 0;
        if (stackStrategy === "onslaught") {
          const all = [cpt, ...chosen];
          const sameTeamCount = all.filter((x) => x.teamAbbreviation === cpt.teamAbbreviation).length;
          if (sameTeamCount >= 4) bonus += 4.5;
        }
        const finalScore = curScore + bonus;
        if (finalScore > bestScore) {
          bestScore = finalScore;
          bestLineup = { cpt, flex: [...chosen], sal: totalSal };
        }
        return;
      }

      if (startIdx + left > availFlex.length) return;
      // Upper bound prune
      let optimistic = curScore;
      for (let i = 0; i < left && startIdx + i < availFlex.length; i++) {
        optimistic += scoreOf(availFlex[startIdx + i]);
      }
      if (optimistic + (stackStrategy === "onslaught" ? 4.5 : 0) <= bestScore) return;

      for (let i = startIdx; i <= availFlex.length - left; i++) {
        const p = availFlex[i];
        if (usedIds.has(p.playerId)) continue;
        if (p.salary > remSal) continue;
        chosen.push(p);
        usedIds.add(p.playerId);
        dfs(i + 1, remSal - p.salary, curScore + scoreOf(p));
        usedIds.delete(p.playerId);
        chosen.pop();
      }
    };

    const startRem = salaryCap - cpt.salary - lockedFlex.reduce((s, f) => s + f.salary, 0);
    if (startRem < 0) continue;
    const startScore = scoreOf(cpt) + lockedFlex.reduce((s, f) => s + scoreOf(f), 0);
    dfs(0, startRem, startScore);
  }

  if (!bestLineup) {
    return {
      ok: false,
      error: "No valid Showdown lineup fits under $50,000 with your current locks/exclusions.",
      slots: createEmptyLineupSlots("showdown"),
      salaryUsed: 0,
      projPts: 0,
      ceilingPts: 0,
      stackSummary: "",
    };
  }

  const chosenBest: { cpt: DkEnrichedPlayer; flex: DkEnrichedPlayer[]; sal: number } = bestLineup;
  const slots = createEmptyLineupSlots("showdown");
  slots[0].player = chosenBest.cpt;
  chosenBest.flex.forEach((p, idx) => {
    slots[idx + 1].player = p;
  });

  const allPicked = [chosenBest.cpt, ...chosenBest.flex];
  const teamCounts = new Map<string, number>();
  allPicked.forEach((p) => {
    teamCounts.set(p.teamAbbreviation, (teamCounts.get(p.teamAbbreviation) || 0) + 1);
  });
  const splitLabel = Array.from(teamCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([t, c]) => `${c} ${t}`)
    .join(" / ");

  return {
    ok: true,
    slots,
    salaryUsed: chosenBest.sal,
    projPts: Math.round(allPicked.reduce((s, p) => s + p.effectiveProj, 0) * 10) / 10,
    ceilingPts: Math.round(allPicked.reduce((s, p) => s + p.ceilingPts, 0) * 10) / 10,
    stackSummary: `CPT ${chosenBest.cpt.shortName} · Split ${splitLabel}`,
  };
}

function optimizeClassic(params: {
  salaryCap: number;
  players: DkEnrichedPlayer[];
  lockedPlayers: DkEnrichedPlayer[];
  lockedSet: Set<string>;
  excludedSet: Set<string>;
  scoreOf: (p: DkEnrichedPlayer) => number;
  stackStrategy: DkStackStrategy;
  minSalaryPct: number;
}): OptimizeLineupResult {
  const { salaryCap, players, lockedPlayers, lockedSet, excludedSet, scoreOf, stackStrategy, minSalaryPct } = params;

  const lockCounts: Record<DkPosition, number> = { QB: 0, RB: 0, WR: 0, TE: 0, K: 0, DST: 0 };
  for (const lp of lockedPlayers) lockCounts[lp.position] += 1;

  if (lockCounts.QB > 1 || lockCounts.DST > 1 || lockCounts.RB > 3 || lockCounts.WR > 4 || lockCounts.TE > 2) {
    return {
      ok: false,
      error: "Locked players exceed Classic positional slot limits (max 1 QB, 3 RB, 4 WR, 2 TE, 1 DST).",
      slots: createEmptyLineupSlots("classic"),
      salaryUsed: 0,
      projPts: 0,
      ceilingPts: 0,
      stackSummary: "",
    };
  }
  const extraFlexLocked =
    Math.max(0, lockCounts.RB - 2) + Math.max(0, lockCounts.WR - 3) + Math.max(0, lockCounts.TE - 1);
  if (extraFlexLocked > 1) {
    return {
      ok: false,
      error: "Only 1 FLEX slot is available across RB/WR/TE locks.",
      slots: createEmptyLineupSlots("classic"),
      salaryUsed: 0,
      projPts: 0,
      ceilingPts: 0,
      stackSummary: "",
    };
  }

  const lockedSalary = lockedPlayers.reduce((s, p) => s + p.salary, 0);
  if (lockedSalary > salaryCap) {
    return {
      ok: false,
      error: `Locked players exceed the $${salaryCap.toLocaleString()} salary cap.`,
      slots: createEmptyLineupSlots("classic"),
      salaryUsed: lockedSalary,
      projPts: 0,
      ceilingPts: 0,
      stackSummary: "",
    };
  }

  // Assign locked players into exact slots, then find optimal remaining slots via fast positional beam search
  const active = players.filter(
    (p) =>
      !excludedSet.has(p.key) &&
      !lockedSet.has(p.key) &&
      p.position !== "K" &&
      (p.effectiveProj > 0.2 || p.position === "DST")
  );

  const pickTopForPos = (pos: DkPosition, limit: number) => {
    const posList = active.filter((p) => p.position === pos);
    const byScore = [...posList].sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, limit);
    const byVal = [...posList].sort((a, b) => b.valuePer1k - a.valuePer1k).slice(0, Math.ceil(limit * 0.6));
    const map = new Map<string, DkEnrichedPlayer>();
    for (const p of [...byScore, ...byVal]) map.set(p.key, p);
    return Array.from(map.values()).sort((a, b) => scoreOf(b) - scoreOf(a));
  };

  const qbs = lockCounts.QB === 1 ? lockedPlayers.filter((p) => p.position === "QB") : pickTopForPos("QB", 10);
  const dsts = lockCounts.DST === 1 ? lockedPlayers.filter((p) => p.position === "DST") : pickTopForPos("DST", 10);
  const rbs = pickTopForPos("RB", 18);
  const wrs = pickTopForPos("WR", 22);
  const tes = pickTopForPos("TE", 12);

  // Determine exact open slot distribution across possible FLEX positions
  const flexChoices: Array<"RB" | "WR" | "TE"> =
    extraFlexLocked === 1
      ? lockCounts.RB > 2
        ? ["RB"]
        : lockCounts.WR > 3
        ? ["WR"]
        : ["TE"]
      : ["RB", "WR", "TE"];

  interface CandidateState {
    picks: DkEnrichedPlayer[];
    sal: number;
    score: number;
  }

  const minTotalSal = salaryCap * minSalaryPct;

  const impliedTotals = computeImpliedGameTotals(players);

  const evaluateStackBonus = (lineup: DkEnrichedPlayer[]): { valid: boolean; bonus: number } => {
    if (stackStrategy === "none") return { valid: true, bonus: 0 };
    const qb = lineup.find((p) => p.position === "QB");
    if (!qb) return { valid: false, bonus: 0 };
    const sameTeamCatchers = lineup.filter(
      (p) =>
        p.key !== qb.key &&
        p.teamAbbreviation === qb.teamAbbreviation &&
        (p.position === "WR" || p.position === "TE")
    );
    const sameTeamRb = lineup.filter(
      (p) => p.key !== qb.key && p.teamAbbreviation === qb.teamAbbreviation && p.position === "RB"
    );
    const bringBacks = lineup.filter(
      (p) =>
        p.teamAbbreviation === qb.opponentAbbreviation &&
        (p.position === "WR" || p.position === "TE" || p.position === "RB")
    );

    if (stackStrategy === "qb_stack") {
      if (sameTeamCatchers.length === 0) return { valid: false, bonus: 0 };
      return { valid: true, bonus: 2.5 + Math.min(2, sameTeamCatchers.length - 1) * 1.2 };
    }
    if (stackStrategy === "game_stack") {
      if (sameTeamCatchers.length === 0 || bringBacks.length === 0) return { valid: false, bonus: 0 };
      const gameTotal = impliedTotals.get(qb.competitionId) ?? 45.0;
      const envScale = Math.max(0, Math.min(1, (gameTotal - 39) / 14));
      const dynamicBase = 2.5 + envScale * 3.5;
      return {
        valid: true,
        bonus:
          Math.round(
            (dynamicBase + (sameTeamCatchers.length >= 2 ? 1.0 : 0) + (sameTeamRb.length > 0 ? 0.3 : 0)) *
              100
          ) / 100,
      };
    }
    return { valid: true, bonus: 0 };
  };

  const bestHolder: { result: { score: number; picks: DkEnrichedPlayer[]; sal: number } | null } = {
    result: null,
  };

  // Beam-search stage runner for Classic 9-man build
  const runSearch = (enforceStack: boolean) => {
    for (const flexPos of flexChoices) {
      const targetCounts: Record<"RB" | "WR" | "TE", number> = {
        RB: 2 + (flexPos === "RB" ? 1 : 0),
        WR: 3 + (flexPos === "WR" ? 1 : 0),
        TE: 1 + (flexPos === "TE" ? 1 : 0),
      };

      const lockedRbs = lockedPlayers.filter((p) => p.position === "RB");
      const lockedWrs = lockedPlayers.filter((p) => p.position === "WR");
      const lockedTes = lockedPlayers.filter((p) => p.position === "TE");

      const needRb = targetCounts.RB - lockedRbs.length;
      const needWr = targetCounts.WR - lockedWrs.length;
      const needTe = targetCounts.TE - lockedTes.length;
      if (needRb < 0 || needWr < 0 || needTe < 0) continue;

      const buildCombos = (
        pool: DkEnrichedPlayer[],
        count: number,
        maxSal: number
      ): CandidateState[] => {
        if (count === 0) return [{ picks: [], sal: 0, score: 0 }];
        const res: CandidateState[] = [];
        const cur: DkEnrichedPlayer[] = [];
        const walk = (idx: number, sal: number, sc: number) => {
          const left = count - cur.length;
          if (left === 0) {
            res.push({ picks: [...cur], sal, score: sc });
            return;
          }
          for (let i = idx; i <= pool.length - left; i++) {
            const p = pool[i];
            if (sal + p.salary > maxSal) continue;
            cur.push(p);
            walk(i + 1, sal + p.salary, sc + scoreOf(p));
            cur.pop();
          }
        };
        walk(0, 0, 0);
        // Keep Pareto-frontier / top per salary bucket so beam retains both cheap value & high-score combos
        res.sort((a, b) => b.score - a.score);
        const byBucket = new Map<number, CandidateState[]>();
        for (const st of res) {
          const b = Math.floor(st.sal / 800);
          const list = byBucket.get(b) || [];
          if (list.length < 10) {
            list.push(st);
            byBucket.set(b, list);
          }
        }
        return Array.from(byBucket.values()).flat();
      };

      // Minimum salaries to bound individual position combos cleanly
      const minDstSal = dsts.length ? Math.min(...dsts.map((d) => d.salary)) : 2000;
      const minQbSal = qbs.length ? Math.min(...qbs.map((q) => q.salary)) : 4000;
      const lockedCoreSal =
        lockedRbs.reduce((s, p) => s + p.salary, 0) +
        lockedWrs.reduce((s, p) => s + p.salary, 0) +
        lockedTes.reduce((s, p) => s + p.salary, 0);

      const rbCombos = buildCombos(rbs, needRb, salaryCap - lockedCoreSal - minQbSal - minDstSal);
      const wrCombos = buildCombos(wrs, needWr, salaryCap - lockedCoreSal - minQbSal - minDstSal);
      const teCombos = buildCombos(tes, needTe, salaryCap - lockedCoreSal - minQbSal - minDstSal);

      if (!rbCombos.length || !wrCombos.length || !teCombos.length) continue;

      // Combine QB + DST pairs first (usually <= 100 pairs)
      const qbDstPairs: CandidateState[] = [];
      for (const qb of qbs) {
        for (const dst of dsts) {
          // Avoid opposing your own DST unless required
          const penalty = qb.opponentAbbreviation && dst.teamAbbreviation === qb.opponentAbbreviation ? -1.5 : 0;
          qbDstPairs.push({
            picks: [qb, dst],
            sal: qb.salary + dst.salary,
            score: scoreOf(qb) + scoreOf(dst) + penalty,
          });
        }
      }
      qbDstPairs.sort((a, b) => b.score - a.score);

      // Combine RB + TE pairs, prune by salary bucket
      const rbTePairs: CandidateState[] = [];
      for (const rc of rbCombos) {
        for (const tc of teCombos) {
          const sal = rc.sal + tc.sal + lockedCoreSal;
          if (sal + minQbSal + minDstSal > salaryCap) continue;
          rbTePairs.push({
            picks: [...lockedRbs, ...rc.picks, ...lockedTes, ...tc.picks],
            sal,
            score:
              rc.score +
              tc.score +
              lockedRbs.reduce((s, p) => s + scoreOf(p), 0) +
              lockedTes.reduce((s, p) => s + scoreOf(p), 0),
          });
        }
      }

      const rbTeBuckets = new Map<number, CandidateState[]>();
      rbTePairs.sort((a, b) => b.score - a.score);
      for (const st of rbTePairs) {
        const b = Math.floor(st.sal / 700);
        const list = rbTeBuckets.get(b) || [];
        if (list.length < 18) {
          list.push(st);
          rbTeBuckets.set(b, list);
        }
      }
      const prunedRbTe = Array.from(rbTeBuckets.values()).flat();

      // Join WR + (RB+TE) -> check QB+DST pairs
      const lockedWrScore = lockedWrs.reduce((s, p) => s + scoreOf(p), 0);
      for (const wc of wrCombos) {
        for (const rbt of prunedRbTe) {
          const baseSal = wc.sal + rbt.sal;
          if (baseSal + minQbSal + minDstSal > salaryCap) continue;
          const baseScore = wc.score + lockedWrScore + rbt.score;

          for (const qd of qbDstPairs) {
            const totalSal = baseSal + qd.sal;
            if (totalSal > salaryCap) continue;
            if (totalSal < minTotalSal && bestHolder.result && bestHolder.result.sal >= minTotalSal) continue;

            const full = [...qd.picks, ...rbt.picks, ...lockedWrs, ...wc.picks];
            const stackCheck = enforceStack ? evaluateStackBonus(full) : { valid: true, bonus: 0 };
            if (!stackCheck.valid) continue;

            const capPenalty = totalSal < minTotalSal ? -35 : 0;
            const totalScore = baseScore + qd.score + stackCheck.bonus + capPenalty;
            if (!bestHolder.result || totalScore > bestHolder.result.score) {
              bestHolder.result = { score: totalScore, picks: full, sal: totalSal };
            }
          }
        }
      }
    }
  };

  runSearch(stackStrategy !== "none");
  let stackNoteSuffix = "";
  if (!bestHolder.result && stackStrategy !== "none") {
    // Graceful fallback if locked players prevented satisfying strict stack
    runSearch(false);
    stackNoteSuffix = " (stack relaxed to fit locks & cap)";
  }

  const chosen = bestHolder.result;
  if (!chosen) {
    return {
      ok: false,
      error: "No valid Classic 9-man lineup fits under $50,000 with your current locks/exclusions.",
      slots: createEmptyLineupSlots("classic"),
      salaryUsed: 0,
      projPts: 0,
      ceilingPts: 0,
      stackSummary: "",
    };
  }

  const slots = assignPlayersToClassicSlots(chosen.picks);
  const qb = chosen.picks.find((p) => p.position === "QB");
  const sameCatchers = qb
    ? chosen.picks.filter(
        (p) => p.key !== qb.key && p.teamAbbreviation === qb.teamAbbreviation && (p.position === "WR" || p.position === "TE")
      )
    : [];
  const bringBacks = qb
    ? chosen.picks.filter((p) => p.teamAbbreviation === qb.opponentAbbreviation && p.position !== "DST")
    : [];

  const stackSummary = qb
    ? sameCatchers.length
      ? `${qb.shortName} + ${sameCatchers.map((c) => c.shortName).join(", ")}${
          bringBacks.length ? ` ↔ ${bringBacks.map((b) => b.shortName).join(", ")}` : ""
        }${stackNoteSuffix}`
      : `Unstacked (${qb.shortName})${stackNoteSuffix}`
    : "";

  return {
    ok: true,
    slots,
    salaryUsed: chosen.sal,
    projPts: Math.round(chosen.picks.reduce((s, p) => s + p.effectiveProj, 0) * 10) / 10,
    ceilingPts: Math.round(chosen.picks.reduce((s, p) => s + p.ceilingPts, 0) * 10) / 10,
    stackSummary,
  };
}

function assignPlayersToClassicSlots(picks: DkEnrichedPlayer[]): DkLineupSlot[] {
  const slots = createEmptyLineupSlots("classic");
  const remaining = [...picks];

  const fillPos = (slotIdx: number, pos: DkPosition) => {
    const idx = remaining.findIndex((p) => p.position === pos);
    if (idx >= 0) {
      slots[slotIdx].player = remaining.splice(idx, 1)[0];
    }
  };

  fillPos(0, "QB");
  fillPos(1, "RB");
  fillPos(2, "RB");
  fillPos(3, "WR");
  fillPos(4, "WR");
  fillPos(5, "WR");
  fillPos(6, "TE");
  fillPos(8, "DST");
  if (remaining.length > 0 && ["RB", "WR", "TE"].includes(remaining[0].position)) {
    slots[7].player = remaining[0];
  }
  return slots;
}

export function computeImpliedGameTotals(players: DkEnrichedPlayer[]): Map<number, number> {
  const byCompTeam = new Map<number, Map<string, DkEnrichedPlayer[]>>();
  for (const p of players) {
    if (p.isCaptain || !p.competitionId || !p.teamAbbreviation) continue;
    let tMap = byCompTeam.get(p.competitionId);
    if (!tMap) {
      tMap = new Map();
      byCompTeam.set(p.competitionId, tMap);
    }
    const arr = tMap.get(p.teamAbbreviation) || [];
    arr.push(p);
    tMap.set(p.teamAbbreviation, arr);
  }

  const out = new Map<number, number>();
  for (const [compId, tMap] of byCompTeam.entries()) {
    let total = 0;
    for (const roster of tMap.values()) {
      const topQb = roster
        .filter((x) => x.position === "QB")
        .sort((a, b) => b.effectiveProj - a.effectiveProj)[0]?.effectiveProj ?? 16.5;
      const topSkill = roster
        .filter((x) => x.position === "RB" || x.position === "WR" || x.position === "TE")
        .sort((a, b) => b.effectiveProj - a.effectiveProj)
        .slice(0, 3)
        .reduce((s, x) => s + x.effectiveProj, 0);
      total += 6.5 + topQb * 0.4 + topSkill * 0.22;
    }
    if (tMap.size === 1) total *= 2;
    out.set(compId, Math.round(total * 10) / 10);
  }
  return out;
}

export function exportLineupsToDkCsv(lineups: DkSavedLineup[]): string {
  if (!lineups.length) return "";
  const isShowdown = lineups[0].mode === "showdown";
  const header = isShowdown
    ? ["CPT", "FLEX", "FLEX", "FLEX", "FLEX", "FLEX"]
    : ["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "DST"];

  const rows = lineups.map((lu) =>
    lu.slots
      .map((s) => {
        const cell = s.playerDkId ? `${s.displayName} (${s.playerDkId})` : s.displayName;
        return `"${cell.replace(/"/g, '""')}"`;
      })
      .join(",")
  );
  return [header.join(","), ...rows].join("\n");
}

export function exportEntriesToDkCsv(
  entries: Array<{
    entryId: string;
    contestName: string;
    contestId: string;
    entryFee: string;
    slots: DkLineupSlot[];
  }>
): string {
  if (!entries.length) return "";
  const slotLabels = entries[0].slots.map((s) => s.slotLabel);
  const header = ["Entry ID", "Contest Name", "Contest ID", "Entry Fee", ...slotLabels];
  const esc = (v: string) => `"${String(v || "").replace(/"/g, '""')}"`;
  const rows = entries.map((e) => {
    const slotCells = e.slots.map((s) => {
      if (!s.player) return "";
      const cell = s.player.playerDkId
        ? `${s.player.displayName} (${s.player.playerDkId})`
        : s.player.displayName;
      return esc(cell);
    });
    return [
      esc(e.entryId),
      esc(e.contestName),
      esc(e.contestId),
      esc(e.entryFee),
      ...slotCells,
    ].join(",");
  });
  return [header.join(","), ...rows].join("\n");
}

