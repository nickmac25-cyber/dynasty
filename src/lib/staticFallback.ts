import type { RawMarketPayload } from "./dynastyEngine";
import { norm, SL } from "./dynastyEngine";
import type {
  DvpTeamEntry,
  NewsPayload,
  NewsPulseItem,
  PlayerRecentWeek,
  Position,
  SleeperNflState,
  SlimPlayer,
  WeeklyContextPayload,
  WeeklyProjectionEntry,
} from "../types/dynasty";

const FC = "https://api.fantasycalc.com/values/current";
const SGF = "https://api.statsguyfantasy.com/api/v1";
const SC = "https://api.statchasers.com/api/v1/dynasty";
const DD_API = "https://www.dynastydealer.com/api/player-values";
const DP_VAL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/values.csv";
const DP_PICKS = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/values-picks.csv";

async function tryBackendJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    const ct = res.headers.get("content-type") || "";
    if (!res.ok || !ct.includes("application/json")) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function safeBrowserJson<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(url);
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

async function safeBrowserText(url: string): Promise<string> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.text() : "";
  } catch {
    return "";
  }
}

function parseCsv(t: string): Array<Record<string, string>> {
  const rows = t
    .trim()
    .split(/\r?\n/)
    .map((l) => {
      const o: string[] = [];
      let c = "";
      let q = false;
      for (const ch of l) {
        if (ch === '"') q = !q;
        else if (ch === "," && !q) {
          o.push(c);
          c = "";
        } else c += ch;
      }
      o.push(c);
      return o;
    });
  const h = rows.shift() || [];
  return rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
}

let memPlayers: { ts: number; players: Record<string, SlimPlayer> } | null = null;

export async function fetchPlayersWithFallback(
  force = false
): Promise<{ ts: number; players: Record<string, SlimPlayer> }> {
  const backend = await tryBackendJson<{ ts: number; players: Record<string, SlimPlayer> }>(
    `/api/players${force ? "?force=1" : ""}`
  );
  if (backend?.players) return backend;

  const CACHE_KEY = "dd_sleeper_players_v5";
  const TTL = 24 * 60 * 60 * 1000;
  if (!force && memPlayers && Date.now() - memPlayers.ts < TTL) return memPlayers;

  if (!force) {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { ts: number; players: Record<string, SlimPlayer> };
        if (parsed?.players && Date.now() - parsed.ts < TTL) {
          memPlayers = parsed;
          return parsed;
        }
      }
    } catch {
      // ignore storage error
    }
  }

  const res = await fetch(`${SL}/players/nfl`);
  if (!res.ok) throw new Error(`Failed to load Sleeper player database (${res.status}).`);
  const full = (await res.json()) as Record<string, Record<string, unknown>>;
  const slim: Record<string, SlimPlayer> = {};
  for (const [id, p] of Object.entries(full)) {
    if (!p || !p.position) continue;
    const pos = String(p.position);
    if (!["QB", "RB", "WR", "TE"].includes(pos)) continue;
    const fn = String(p.first_name || "");
    const ln = String(p.last_name || "");
    slim[id] = {
      first_name: fn,
      last_name: ln,
      full_name: String(p.full_name || `${fn} ${ln}`.trim()),
      position: pos,
      team: String(p.team || ""),
      college: String(p.college || ""),
      age: typeof p.age === "number" ? p.age : null,
      injury_status: p.injury_status ? String(p.injury_status) : null,
      depth_chart_order: typeof p.depth_chart_order === "number" ? p.depth_chart_order : null,
      years_exp: typeof p.years_exp === "number" ? p.years_exp : null,
      news_updated: typeof p.news_updated === "number" ? p.news_updated : null,
    };
  }
  memPlayers = { ts: Date.now(), players: slim };
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(memPlayers));
  } catch {
    // ignore quota error
  }
  return memPlayers;
}

export async function fetchMarketWithFallback(
  numQbs: 1 | 2,
  teams: number,
  ppr: number,
  tep: number,
  force = false
): Promise<RawMarketPayload> {
  const backend = await tryBackendJson<RawMarketPayload>(
    `/api/market?numQbs=${numQbs}&teams=${teams}&ppr=${ppr}&tep=${tep}${force ? "&force=1" : ""}`
  );
  if (backend?.fc) return backend;

  const isSF = numQbs === 2;
  const sgfTep = tep >= 0.75 ? "bigtep" : tep > 0 ? "tep" : "std";
  const scScoring = ppr >= 1 ? "ppr" : ppr >= 0.5 ? "half" : "std";
  const scTep = [0, 0.25, 0.5, 0.75, 1].reduce((prev, curr) =>
    Math.abs(curr - tep) < Math.abs(prev - tep) ? curr : prev
  );

  const [fcRaw, sgfRaw, scRaw, ddRaw, snapshot] = await Promise.all([
    safeBrowserJson<RawMarketPayload["fc"]>(
      `${FC}?isDynasty=true&numQbs=${numQbs}&numTeams=${teams}&ppr=${ppr}`,
      []
    ),
    safeBrowserJson<unknown>(`${SGF}/players?tep=${sgfTep}`, []),
    safeBrowserJson<unknown>(
      `${SC}/values?teams=${Math.min(32, Math.max(8, teams))}&qb=${isSF ? "sf" : "1qb"}&scoring=${scScoring}&tep=${scTep}&bench=20`,
      null
    ),
    safeBrowserJson<unknown>(DD_API, null),
    safeBrowserJson<Record<string, unknown> | null>(
      `./market-data.json?t=${Math.floor(Date.now() / 3600000)}`,
      null
    ),
  ]);

  let dpConsensus = (snapshot?.consensus as RawMarketPayload["dpConsensus"]) || null;
  let dpPicks = (snapshot?.picks as RawMarketPayload["dpPicks"]) || null;

  if (!dpConsensus || !dpPicks) {
    const [txtVal, txtPicks] = await Promise.all([
      dpConsensus ? Promise.resolve("") : safeBrowserText(DP_VAL),
      dpPicks ? Promise.resolve("") : safeBrowserText(DP_PICKS),
    ]);
    if (!dpConsensus && txtVal) {
      dpConsensus = {};
      for (const r of parseCsv(txtVal)) {
        if (!r.player || !r.pos) continue;
        dpConsensus[`${norm(r.player)}|${r.pos}`] = {
          v1qb: Number(r.value_1qb) || 0,
          vsf: Number(r.value_2qb) || 0,
          ecr_1qb: Number(r.ecr_1qb) || null,
          ecr_sf: Number(r.ecr_2qb) || null,
          draft_year: Number(r.draft_year) || null,
        };
      }
    }
    if (!dpPicks && txtPicks) {
      dpPicks = parseCsv(txtPicks)
        .map((r) => ({
          label: (r.player || "").trim(),
          v1qb: Number(r.value_1qb) || 0,
          vsf: Number(r.value_2qb) || 0,
        }))
        .filter((x) => Boolean(x.label));
    }
  }

  return {
    cachedAt: Date.now(),
    sources: {
      fcCount: fcRaw.length,
      sgfOk: Boolean(sgfRaw && (!Array.isArray(sgfRaw) || sgfRaw.length > 0)),
      scOk: Boolean(scRaw),
      ddOk: Boolean(ddRaw),
      dpOk: Boolean(dpConsensus),
    },
    fc: fcRaw,
    sgfRaw,
    scRaw,
    ddRaw,
    dpConsensus: dpConsensus || {},
    dpPicks: dpPicks || [],
    rookies: (snapshot?.rookies as RawMarketPayload["rookies"]) || [],
    volatility: (snapshot?.volatility as RawMarketPayload["volatility"]) || {},
    trending: (snapshot?.trending as RawMarketPayload["trending"]) || { adds: {}, drops: {} },
    snapshotUpdatedAt: (snapshot?.updated_at as string) || null,
  };
}

export async function fetchNewsWithFallback(
  players: Record<string, SlimPlayer>,
  force = false
): Promise<NewsPayload | null> {
  const backend = await tryBackendJson<NewsPayload>(`/api/news${force ? "?force=1" : ""}`);
  if (backend?.adds) return backend;

  const [addsRaw, dropsRaw] = await Promise.all([
    safeBrowserJson<Array<{ player_id: string; count: number }>>(
      `${SL}/players/nfl/trending/add?lookback_hours=24&limit=40`,
      []
    ),
    safeBrowserJson<Array<{ player_id: string; count: number }>>(
      `${SL}/players/nfl/trending/drop?lookback_hours=24&limit=40`,
      []
    ),
  ]);

  const enrich = (arr: Array<{ player_id: string; count: number }>): NewsPulseItem[] =>
    arr.reduce<NewsPulseItem[]>((acc, item) => {
      const sp = players[String(item.player_id)];
      if (!sp) return acc;
      acc.push({
        id: String(item.player_id),
        count: item.count,
        name: sp.full_name,
        pos: sp.position,
        team: sp.team || "FA",
        age: sp.age,
        injury: sp.injury_status,
        newsUpdated: sp.news_updated,
      });
      return acc;
    }, []);

  const recentUpdates: NewsPulseItem[] = Object.entries(players)
    .filter(([, p]) => p.news_updated && (p.injury_status || p.depth_chart_order === 1))
    .sort((a, b) => (b[1].news_updated || 0) - (a[1].news_updated || 0))
    .slice(0, 40)
    .map(([id, p]) => ({
      id,
      name: p.full_name,
      pos: p.position,
      team: p.team || "FA",
      age: p.age,
      injury: p.injury_status,
      depthOrder: p.depth_chart_order,
      newsUpdated: p.news_updated,
    }));

  return {
    ts: Date.now(),
    adds: enrich(addsRaw),
    drops: enrich(dropsRaw),
    recentUpdates,
  };
}

let browserNflStateCache: { ts: number; data: SleeperNflState } | null = null;
const browserWeeklyCache = new Map<string, { ts: number; data: WeeklyContextPayload }>();

export async function fetchNflStateWithFallback(force = false): Promise<SleeperNflState> {
  const TTL = 15 * 60 * 1000;
  if (!force && browserNflStateCache && Date.now() - browserNflStateCache.ts < TTL) {
    return browserNflStateCache.data;
  }
  const backend = await tryBackendJson<SleeperNflState>(`/api/nfl-state${force ? "?force=1" : ""}`);
  if (backend?.season) {
    browserNflStateCache = { ts: Date.now(), data: backend };
    return backend;
  }
  const raw = await safeBrowserJson<Partial<SleeperNflState>>(`${SL}/state/nfl`, {});
  const data: SleeperNflState = {
    week: Number(raw.display_week || raw.week || 1),
    leg: Number(raw.leg || raw.week || 1),
    season: String(raw.season || new Date().getFullYear()),
    season_type: String(raw.season_type || "regular"),
    display_week: Number(raw.display_week || raw.week || 1),
  };
  browserNflStateCache = { ts: Date.now(), data };
  return data;
}

export async function fetchWeeklyContextWithFallback(
  season: string,
  week: number,
  force = false
): Promise<WeeklyContextPayload> {
  const cleanWeek = Math.min(18, Math.max(1, Math.round(week || 1)));
  const cacheKey = `${season}|${cleanWeek}`;
  const TTL = 15 * 60 * 1000;
  const cached = browserWeeklyCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.ts < TTL) {
    return cached.data;
  }

  const backend = await tryBackendJson<WeeklyContextPayload>(
    `/api/weekly-context?season=${encodeURIComponent(season)}&week=${cleanWeek}${force ? "&force=1" : ""}`
  );
  if (backend?.projections) {
    browserWeeklyCache.set(cacheKey, { ts: Date.now(), data: backend });
    return backend;
  }

  const nflState = await fetchNflStateWithFallback(false);
  const statWeeks: number[] = [];
  const maxCompleted =
    season === nflState.season && nflState.season_type === "regular"
      ? Math.min(cleanWeek - 1, Math.max(0, nflState.week - 1))
      : cleanWeek - 1;
  for (let w = maxCompleted; w >= Math.max(1, maxCompleted - 3); w--) {
    if (w >= 1) statWeeks.push(w);
  }

  type RawItem = {
    player_id?: string;
    team?: string;
    opponent?: string | null;
    stats?: Record<string, number>;
    player?: {
      position?: string;
      fantasy_positions?: string[];
      injury_status?: string | null;
      injury_body_part?: string | null;
      injury_notes?: string | null;
    };
  };

  const [projRaw, ...statResults] = await Promise.all([
    safeBrowserJson<RawItem[]>(
      `https://api.sleeper.com/projections/nfl/${encodeURIComponent(season)}/${cleanWeek}?season_type=regular`,
      []
    ),
    ...statWeeks.map((w) =>
      safeBrowserJson<RawItem[]>(
        `https://api.sleeper.com/stats/nfl/${encodeURIComponent(season)}/${w}?season_type=regular`,
        []
      ).then((arr) => ({ week: w, arr: Array.isArray(arr) ? arr : [] }))
    ),
  ]);

  const offPos = new Set<Position>(["QB", "RB", "WR", "TE"]);
  const pickPos = (item: RawItem): Position | null => {
    const direct = String(item.player?.position || "").toUpperCase();
    if (offPos.has(direct as Position)) return direct as Position;
    const fp = (item.player?.fantasy_positions || []).find((p) => offPos.has(String(p).toUpperCase() as Position));
    return fp ? (String(fp).toUpperCase() as Position) : null;
  };

  const projections: Record<string, WeeklyProjectionEntry> = {};
  if (Array.isArray(projRaw)) {
    for (const item of projRaw) {
      const pid = String(item.player_id || "");
      const pos = pickPos(item);
      if (!pid || !pos) continue;
      const st = item.stats || {};
      const trimmed: Record<string, number> = {};
      for (const [k, v] of Object.entries(st)) {
        if (typeof v === "number" && Number.isFinite(v) && v !== 0 && !k.startsWith("idp_")) {
          trimmed[k] = v;
        }
      }
      projections[pid] = {
        playerId: pid,
        pos,
        team: String(item.team || ""),
        opponent: item.opponent ? String(item.opponent) : null,
        injuryStatus: item.player?.injury_status || null,
        injuryBodyPart: item.player?.injury_body_part || null,
        injuryNotes: item.player?.injury_notes || null,
        adpPpr: typeof st.adp_dd_ppr === "number" ? st.adp_dd_ppr : null,
        stats: trimmed,
      };
    }
  }

  const recentStats: Record<string, PlayerRecentWeek[]> = {};
  const defWeekPos = new Map<string, number>();

  for (const { week: sw, arr } of statResults) {
    for (const item of arr) {
      const pid = String(item.player_id || "");
      const pos = pickPos(item);
      if (!pid || !pos) continue;
      const st = item.stats || {};
      const offSnaps = Number(st.off_snp || 0);
      const tmOffSnaps = Number(st.tm_off_snp || 0);
      const snapPct = tmOffSnaps > 0 ? Math.round((offSnaps / tmOffSnaps) * 1000) / 10 : null;
      const ptsPpr = Number(st.pts_ppr ?? st.pts_half_ppr ?? st.pts_std ?? 0);
      const ptsHalf = Number(st.pts_half_ppr ?? ptsPpr);
      const ptsStd = Number(st.pts_std ?? ptsPpr);
      const trimmedRaw: Record<string, number> = {};
      for (const [k, v] of Object.entries(st)) {
        if (typeof v === "number" && Number.isFinite(v) && v !== 0 && !k.startsWith("idp_")) {
          trimmedRaw[k] = v;
        }
      }
      if (!recentStats[pid]) recentStats[pid] = [];
      recentStats[pid].push({
        week: sw,
        team: String(item.team || ""),
        opponent: item.opponent ? String(item.opponent) : null,
        ptsPpr,
        ptsHalf,
        ptsStd,
        offSnaps,
        tmOffSnaps,
        snapPct,
        targets: Number(st.rec_tgt || 0),
        receptions: Number(st.rec || 0),
        recYds: Number(st.rec_yd || 0),
        recTds: Number(st.rec_td || 0),
        rzTargets: Number(st.rec_rz_tgt || 0),
        airYards: Number(st.rec_air_yd || 0),
        rushAtt: Number(st.rush_att || 0),
        rushYds: Number(st.rush_yd || 0),
        rushTds: Number(st.rush_td || 0),
        rzRushAtt: Number(st.rush_rz_att || 0),
        passAtt: Number(st.pass_att || 0),
        passYds: Number(st.pass_yd || 0),
        passTds: Number(st.pass_td || 0),
        passInt: Number(st.pass_int || 0),
        rawStats: trimmedRaw,
      });

      if (item.opponent && ptsPpr > 0) {
        const dk = `${item.opponent}|${sw}|${pos}`;
        defWeekPos.set(dk, (defWeekPos.get(dk) || 0) + ptsPpr);
      }
    }
  }

  const byTeamPos = new Map<string, number[]>();
  for (const [dk, totalPts] of defWeekPos.entries()) {
    const [opp, , pos] = dk.split("|");
    const tp = `${opp}|${pos}`;
    const list = byTeamPos.get(tp) || [];
    list.push(totalPts);
    byTeamPos.set(tp, list);
  }

  const dvp: Record<string, Record<Position, DvpTeamEntry>> = {};
  for (const pos of ["QB", "RB", "WR", "TE"] as Position[]) {
    const entries: Array<{ opp: string; avg: number; games: number }> = [];
    for (const [tp, list] of byTeamPos.entries()) {
      const [opp, p] = tp.split("|");
      if (p !== pos) continue;
      const avg = list.reduce((s, x) => s + x, 0) / list.length;
      entries.push({ opp, avg, games: list.length });
    }
    const leagueAvg = entries.length ? entries.reduce((s, e) => s + e.avg, 0) / entries.length : 0;
    entries.sort((a, b) => b.avg - a.avg);
    entries.forEach((e, idx) => {
      if (!dvp[e.opp]) {
        dvp[e.opp] = {
          QB: { avgAllowed: 0, deltaVsLeague: 0, rank: 16, games: 0 },
          RB: { avgAllowed: 0, deltaVsLeague: 0, rank: 16, games: 0 },
          WR: { avgAllowed: 0, deltaVsLeague: 0, rank: 16, games: 0 },
          TE: { avgAllowed: 0, deltaVsLeague: 0, rank: 16, games: 0 },
        };
      }
      dvp[e.opp][pos] = {
        avgAllowed: Math.round(e.avg * 10) / 10,
        deltaVsLeague: Math.round((e.avg - leagueAvg) * 10) / 10,
        rank: idx + 1,
        games: e.games,
      };
    });
  }

  const payload: WeeklyContextPayload = {
    cachedAt: Date.now(),
    season,
    week: cleanWeek,
    nflState,
    projections,
    recentStats,
    dvp,
  };
  browserWeeklyCache.set(cacheKey, { ts: Date.now(), data: payload });
  return payload;
}
