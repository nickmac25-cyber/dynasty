import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = "0.0.0.0";
const SL = "https://api.sleeper.app/v1";
const FC = "https://api.fantasycalc.com/values/current";
const SGF = "https://api.statsguyfantasy.com/api/v1";
const SC = "https://api.statchasers.com/api/v1/dynasty";
const DD_API = "https://www.dynastydealer.com/api/player-values";
const DP_VAL = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/values.csv";
const DP_PICKS = "https://raw.githubusercontent.com/dynastyprocess/data/master/files/values-picks.csv";

interface SlimPlayer {
  first_name: string;
  last_name: string;
  full_name: string;
  position: string;
  team: string;
  college: string;
  age: number | null;
  injury_status: string | null;
  depth_chart_order: number | null;
  years_exp: number | null;
  news_updated: number | null;
}

interface CacheEntry<T> {
  ts: number;
  data: T;
}

let playersCache: CacheEntry<Record<string, SlimPlayer>> | null = null;
const marketCache = new Map<string, CacheEntry<unknown>>();
let newsCache: CacheEntry<unknown> | null = null;
let dpCsvCache: CacheEntry<{ consensus: Record<string, unknown>; picks: Array<{ label: string; v1qb: number; vsf: number }> }> | null = null;
let nflStateCache: CacheEntry<{ week: number; leg: number; season: string; season_type: string; display_week: number }> | null = null;
const weeklyContextCache = new Map<string, CacheEntry<unknown>>();
let dkSlatesCache: CacheEntry<unknown> | null = null;
const dkSlateCache = new Map<number, CacheEntry<unknown>>();
const DK_SLATES_TTL = 5 * 60 * 1000;
const DK_SLATE_TTL = 2 * 60 * 1000;

const norm = (n: string): string =>
  (n || "")
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, "")
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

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

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 10000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "DynastyDeskPro/3.0" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(url: string, timeoutMs = 10000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "DynastyDeskPro/3.0" },
    });
    if (!res.ok) return "";
    return await res.text();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function readLocalMarketSnapshot(): Record<string, unknown> | null {
  try {
    const filePath = path.join(__dirname, "market-data.json");
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf-8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function getPlayersDb(force = false): Promise<CacheEntry<Record<string, SlimPlayer>>> {
  const TTL = 24 * 60 * 60 * 1000;
  if (!force && playersCache && Date.now() - playersCache.ts < TTL) {
    return playersCache;
  }
  const full = await fetchJsonWithTimeout<Record<string, Record<string, unknown>>>(`${SL}/players/nfl`, 20000);
  if (!full) {
    if (playersCache) return playersCache;
    throw new Error("Failed to fetch Sleeper NFL player database.");
  }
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
  playersCache = { ts: Date.now(), data: slim };
  return playersCache;
}

async function getDpCsvData() {
  const TTL = 6 * 60 * 60 * 1000;
  if (dpCsvCache && Date.now() - dpCsvCache.ts < TTL) {
    return dpCsvCache.data;
  }
  const [txtVal, txtPicks] = await Promise.all([fetchTextWithTimeout(DP_VAL), fetchTextWithTimeout(DP_PICKS)]);
  const consensus: Record<string, unknown> = {};
  let picks: Array<{ label: string; v1qb: number; vsf: number }> = [];

  if (txtVal) {
    for (const r of parseCsv(txtVal)) {
      if (!r.player || !r.pos) continue;
      consensus[`${norm(r.player)}|${r.pos}`] = {
        v1qb: Number(r.value_1qb) || 0,
        vsf: Number(r.value_2qb) || 0,
        ecr_1qb: Number(r.ecr_1qb) || null,
        ecr_sf: Number(r.ecr_2qb) || null,
        draft_year: Number(r.draft_year) || null,
      };
    }
  }
  if (txtPicks) {
    picks = parseCsv(txtPicks)
      .map((r) => ({
        label: (r.player || "").trim(),
        v1qb: Number(r.value_1qb) || 0,
        vsf: Number(r.value_2qb) || 0,
      }))
      .filter((x) => Boolean(x.label));
  }
  if (Object.keys(consensus).length > 0) {
    dpCsvCache = { ts: Date.now(), data: { consensus, picks } };
    return dpCsvCache.data;
  }
  return null;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in environment secrets.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  // Serve cached Sleeper NFL player database (24h TTL)
  app.get("/api/players", async (req, res) => {
    try {
      const force = req.query.force === "1" || req.query.force === "true";
      const entry = await getPlayersDb(force);
      res.json({ ts: entry.ts, players: entry.data });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load Sleeper player database.";
      res.status(502).json({ error: msg });
    }
  });

  // Serve cached 6-source blended market payload (15m TTL)
  app.get("/api/market", async (req, res) => {
    try {
      const numQbs = Number(req.query.numQbs) === 2 ? 2 : 1;
      const teams = Math.min(32, Math.max(6, Number(req.query.teams) || 12));
      const ppr = Number(req.query.ppr ?? 1);
      const tep = Number(req.query.tep ?? 0);
      const force = req.query.force === "1";

      const cacheKey = `${numQbs}|${teams}|${ppr}|${tep}`;
      const TTL = 15 * 60 * 1000;
      const cached = marketCache.get(cacheKey);
      if (!force && cached && Date.now() - cached.ts < TTL) {
        return res.json(cached.data);
      }

      const isSF = numQbs === 2;
      const sgfTep = tep >= 0.75 ? "bigtep" : tep > 0 ? "tep" : "std";
      const scScoring = ppr >= 1 ? "ppr" : ppr >= 0.5 ? "half" : "std";
      const scTep = [0, 0.25, 0.5, 0.75, 1].reduce((prev, curr) =>
        Math.abs(curr - tep) < Math.abs(prev - tep) ? curr : prev
      );

      const snapshot = readLocalMarketSnapshot();
      const [fcRaw, sgfRaw, scRaw, ddRaw, dpLive] = await Promise.all([
        fetchJsonWithTimeout<unknown[]>(`${FC}?isDynasty=true&numQbs=${numQbs}&numTeams=${teams}&ppr=${ppr}`),
        fetchJsonWithTimeout<unknown>(`${SGF}/players?tep=${sgfTep}`),
        fetchJsonWithTimeout<unknown>(
          `${SC}/values?teams=${Math.min(32, Math.max(8, teams))}&qb=${isSF ? "sf" : "1qb"}&scoring=${scScoring}&tep=${scTep}&bench=20`
        ),
        fetchJsonWithTimeout<unknown>(DD_API),
        getDpCsvData(),
      ]);

      const fc = Array.isArray(fcRaw) ? fcRaw : [];
      const payload = {
        cachedAt: Date.now(),
        sources: {
          fcCount: fc.length,
          sgfOk: Boolean(sgfRaw),
          scOk: Boolean(scRaw),
          ddOk: Boolean(ddRaw),
          dpOk: Boolean(dpLive || snapshot?.consensus),
        },
        fc,
        sgfRaw: sgfRaw ?? [],
        scRaw: scRaw ?? null,
        ddRaw: ddRaw ?? null,
        dpConsensus: dpLive?.consensus ?? snapshot?.consensus ?? {},
        dpPicks: dpLive?.picks?.length ? dpLive.picks : (snapshot?.picks ?? []),
        rookies: snapshot?.rookies ?? [],
        volatility: snapshot?.volatility ?? {},
        trending: snapshot?.trending ?? { adds: {}, drops: {} },
        snapshotUpdatedAt: snapshot?.updated_at ?? null,
      };

      marketCache.set(cacheKey, { ts: Date.now(), data: payload });
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load market feeds.";
      res.status(502).json({ error: msg });
    }
  });

  // Serve live Sleeper trending adds/drops + recent NFL player injury/news updates (10m TTL)
  app.get("/api/news", async (req, res) => {
    try {
      const force = req.query.force === "1";
      const TTL = 10 * 60 * 1000;
      if (!force && newsCache && Date.now() - newsCache.ts < TTL) {
        return res.json(newsCache.data);
      }

      const [playersEntry, addsRaw, dropsRaw] = await Promise.all([
        getPlayersDb(false),
        fetchJsonWithTimeout<Array<{ player_id: string; count: number }>>(
          `${SL}/players/nfl/trending/add?lookback_hours=24&limit=40`
        ),
        fetchJsonWithTimeout<Array<{ player_id: string; count: number }>>(
          `${SL}/players/nfl/trending/drop?lookback_hours=24&limit=40`
        ),
      ]);

      const players = playersEntry.data;
      const enrich = (arr: Array<{ player_id: string; count: number }> | null) =>
        (arr || [])
          .map((item) => {
            const sp = players[String(item.player_id)];
            if (!sp) return null;
            return {
              id: String(item.player_id),
              count: item.count,
              name: sp.full_name,
              pos: sp.position,
              team: sp.team || "FA",
              age: sp.age,
              injury: sp.injury_status,
              newsUpdated: sp.news_updated,
            };
          })
          .filter(Boolean);

      const recentUpdates = Object.entries(players)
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

      const data = {
        ts: Date.now(),
        adds: enrich(addsRaw),
        drops: enrich(dropsRaw),
        recentUpdates,
      };
      newsCache = { ts: Date.now(), data };
      res.json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch live player news.";
      res.status(502).json({ error: msg });
    }
  });

  // Live NFL state (current season & week)
  async function getNflState(force = false) {
    const TTL = 15 * 60 * 1000;
    if (!force && nflStateCache && Date.now() - nflStateCache.ts < TTL) {
      return nflStateCache.data;
    }
    const raw = await fetchJsonWithTimeout<{
      week?: number;
      leg?: number;
      season?: string;
      season_type?: string;
      display_week?: number;
    }>(`${SL}/state/nfl`, 10000);
    const data = {
      week: Number(raw?.display_week || raw?.week || 1),
      leg: Number(raw?.leg || raw?.week || 1),
      season: String(raw?.season || new Date().getFullYear()),
      season_type: String(raw?.season_type || "regular"),
      display_week: Number(raw?.display_week || raw?.week || 1),
    };
    nflStateCache = { ts: Date.now(), data };
    return data;
  }

  app.get("/api/nfl-state", async (req, res) => {
    try {
      const data = await getNflState(req.query.force === "1");
      res.json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch NFL state.";
      res.status(502).json({ error: msg });
    }
  });

  // Weekly NFL projections + last 4 weeks stats + Defense vs Position (DvP) (15m TTL)
  app.get("/api/weekly-context", async (req, res) => {
    try {
      const nflState = await getNflState(false);
      const season = String(req.query.season || nflState.season);
      const reqWeek = Number(req.query.week || nflState.display_week || 1);
      const week = Math.min(18, Math.max(1, Number.isFinite(reqWeek) ? reqWeek : 1));
      const force = req.query.force === "1";

      const cacheKey = `${season}|${week}`;
      const TTL = 15 * 60 * 1000;
      const cached = weeklyContextCache.get(cacheKey);
      if (!force && cached && Date.now() - cached.ts < TTL) {
        return res.json(cached.data);
      }

      const statWeeks: number[] = [];
      const maxCompleted =
        season === nflState.season && nflState.season_type === "regular"
          ? Math.min(week - 1, Math.max(0, nflState.week - 1))
          : week - 1;
      for (let w = maxCompleted; w >= Math.max(1, maxCompleted - 3); w--) {
        if (w >= 1) statWeeks.push(w);
      }

      type SleeperRawWeekItem = {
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
        fetchJsonWithTimeout<SleeperRawWeekItem[]>(
          `https://api.sleeper.com/projections/nfl/${season}/${week}?season_type=regular`,
          15000
        ),
        ...statWeeks.map((w) =>
          fetchJsonWithTimeout<SleeperRawWeekItem[]>(
            `https://api.sleeper.com/stats/nfl/${season}/${w}?season_type=regular`,
            15000
          ).then((arr) => ({ week: w, arr: Array.isArray(arr) ? arr : [] }))
        ),
      ]);

      const offPos = new Set(["QB", "RB", "WR", "TE"]);
      const pickPos = (item: SleeperRawWeekItem): "QB" | "RB" | "WR" | "TE" | null => {
        const direct = String(item.player?.position || "").toUpperCase();
        if (offPos.has(direct)) return direct as "QB" | "RB" | "WR" | "TE";
        const fp = (item.player?.fantasy_positions || []).find((p) => offPos.has(String(p).toUpperCase()));
        return fp ? (String(fp).toUpperCase() as "QB" | "RB" | "WR" | "TE") : null;
      };

      const projections: Record<string, unknown> = {};
      if (Array.isArray(projRaw)) {
        for (const item of projRaw) {
          const pid = String(item.player_id || "");
          const pos = pickPos(item);
          if (!pid || !pos) continue;
          const st = item.stats || {};
          const trimmedStats: Record<string, number> = {};
          for (const [k, v] of Object.entries(st)) {
            if (typeof v === "number" && Number.isFinite(v) && v !== 0 && !k.startsWith("idp_")) {
              trimmedStats[k] = v;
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
            stats: trimmedStats,
          };
        }
      }

      const recentStats: Record<string, Array<Record<string, unknown>>> = {};
      // Aggregate defense allowed per opponent+week+pos to compute DvP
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

      // Compute DvP averages & ranks per position (1 = softest defense, 32 = hardest)
      const byTeamPos = new Map<string, number[]>();
      for (const [dk, totalPts] of defWeekPos.entries()) {
        const [opp, , pos] = dk.split("|");
        const tp = `${opp}|${pos}`;
        const list = byTeamPos.get(tp) || [];
        list.push(totalPts);
        byTeamPos.set(tp, list);
      }

      const dvp: Record<string, Record<string, { avgAllowed: number; deltaVsLeague: number; rank: number; games: number }>> = {};
      for (const pos of ["QB", "RB", "WR", "TE"]) {
        const entries: Array<{ opp: string; avg: number; games: number }> = [];
        for (const [tp, list] of byTeamPos.entries()) {
          const [opp, p] = tp.split("|");
          if (p !== pos) continue;
          const avg = list.reduce((s, x) => s + x, 0) / list.length;
          entries.push({ opp, avg, games: list.length });
        }
        const leagueAvg = entries.length
          ? entries.reduce((s, e) => s + e.avg, 0) / entries.length
          : 0;
        entries.sort((a, b) => b.avg - a.avg); // highest allowed = rank 1 (softest)
        entries.forEach((e, idx) => {
          if (!dvp[e.opp]) dvp[e.opp] = {};
          dvp[e.opp][pos] = {
            avgAllowed: Math.round(e.avg * 10) / 10,
            deltaVsLeague: Math.round((e.avg - leagueAvg) * 10) / 10,
            rank: idx + 1,
            games: e.games,
          };
        });
      }

      const payload = {
        cachedAt: Date.now(),
        season,
        week,
        nflState,
        projections,
        recentStats,
        dvp,
      };
      weeklyContextCache.set(cacheKey, { ts: Date.now(), data: payload });
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load weekly NFL projections & stats.";
      res.status(502).json({ error: msg });
    }
  });

  // Helper to fetch & normalize a single DraftKings DraftGroup's draftables (2m TTL)
  async function loadNormalizedDkSlate(draftGroupId: number, force = false) {
    const cached = dkSlateCache.get(draftGroupId);
    if (!force && cached && Date.now() - cached.ts < DK_SLATE_TTL) {
      return cached.data as {
        draftGroupId: number;
        mode: "classic" | "showdown";
        salaryCap: number;
        cachedAt: number;
        ttlMs: number;
        source: "draftkings-live";
        competitions: Array<Record<string, unknown>>;
        players: Array<Record<string, unknown>>;
      };
    }

    type DkApiResponse = {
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
    };

    const raw = await fetchJsonWithTimeout<DkApiResponse>(
      `https://api.draftkings.com/draftgroups/v1/draftgroups/${draftGroupId}/draftables`,
      12000
    );
    if (!raw) {
      if (cached) {
        return cached.data as {
          draftGroupId: number;
          mode: "classic" | "showdown";
          salaryCap: number;
          cachedAt: number;
          ttlMs: number;
          source: "draftkings-live";
          competitions: Array<Record<string, unknown>>;
          players: Array<Record<string, unknown>>;
        };
      }
      throw new Error(`Failed to fetch DraftKings slate ${draftGroupId}.`);
    }

    const rawCompetitions = Array.isArray(raw.competitions) ? raw.competitions : [];
    const compMap = new Map<
      number,
      {
        competitionId: number;
        name: string;
        awayTeam: string;
        homeTeam: string;
        startTime: string;
        venue: string;
        isDome: boolean;
        weatherIcon: string | null;
      }
    >();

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
    const mode: "classic" | "showdown" = isShowdown ? "showdown" : "classic";

    const validPos = new Set(["QB", "RB", "WR", "TE", "K", "DST"]);
    const flexSalaryByPlayerId = new Map<number, number>();
    if (isShowdown) {
      for (const d of rawDraftables) {
        if (d.rosterSlotId === 512 && d.playerId && typeof d.salary === "number") {
          flexSalaryByPlayerId.set(d.playerId, d.salary);
        }
      }
    }

    const seenClassicPlayerIds = new Set<number>();
    const players: Array<Record<string, unknown>> = [];

    // Process Classic primary slots before FLEX slot (70) so primary rosterSlotId wins
    const ordered = isShowdown
      ? rawDraftables
      : [...rawDraftables].sort((a, b) => (a.rosterSlotId === 70 ? 1 : 0) - (b.rosterSlotId === 70 ? 1 : 0));

    for (const d of ordered) {
      if (d.isDisabled) continue;
      const pos = String(d.position || "").toUpperCase();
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

    const payload = {
      draftGroupId,
      mode,
      salaryCap: 50000,
      cachedAt: Date.now(),
      ttlMs: DK_SLATE_TTL,
      source: "draftkings-live" as const,
      competitions: Array.from(compMap.values()),
      players,
    };

    dkSlateCache.set(draftGroupId, { ts: Date.now(), data: payload });
    return payload;
  }

  // Live DraftKings NFL slates discovery + salary availability probe (5m TTL)
  app.get("/api/dk/slates", async (req, res) => {
    try {
      const force = req.query.force === "1" || req.query.force === "true";
      if (!force && dkSlatesCache && Date.now() - dkSlatesCache.ts < DK_SLATES_TTL) {
        return res.json(dkSlatesCache.data);
      }

      type DkLobbyResponse = {
        DraftGroups?: Array<{
          DraftGroupId?: number;
          GameTypeId?: number;
          StartDate?: string;
          StartDateEst?: string;
          GameCount?: number;
          ContestStartTimeSuffix?: string;
          SortOrder?: number;
        }>;
        Contests?: Array<{
          dg?: number;
          n?: string;
          sdstring?: string;
          po?: number;
        }>;
      };

      const lobby = await fetchJsonWithTimeout<DkLobbyResponse>(
        "https://www.draftkings.com/lobby/getcontests?sport=NFL",
        12000
      );

      // Classic (1) and Showdown Captain (96, 108) salary cap slates only (exclude Madden sims, Snake, Tiered)
      const supportedTypes = new Set([1, 96, 108]);
      const contestByDg = new Map<number, { count: number; topName: string; topPrize: number; sdstring: string }>();
      let candidateGroups: Array<{
        DraftGroupId: number;
        GameTypeId: number;
        StartDate: string;
        GameCount: number;
        ContestStartTimeSuffix: string;
      }> = [];

      if (lobby && Array.isArray(lobby.DraftGroups) && lobby.DraftGroups.length > 0) {
        for (const c of lobby.Contests || []) {
          const dg = Number(c.dg || 0);
          if (!dg) continue;
          const prev = contestByDg.get(dg);
          const prize = Number(c.po || 0);
          if (!prev) {
            contestByDg.set(dg, {
              count: 1,
              topName: String(c.n || ""),
              topPrize: prize,
              sdstring: String(c.sdstring || ""),
            });
          } else {
            prev.count += 1;
            if (prize > prev.topPrize) {
              prev.topPrize = prize;
              prev.topName = String(c.n || prev.topName);
            }
          }
        }

        candidateGroups = lobby.DraftGroups
          .filter((g) => supportedTypes.has(Number(g.GameTypeId || 0)) && Number(g.GameCount || 0) > 0)
          .map((g) => ({
            DraftGroupId: Number(g.DraftGroupId || 0),
            GameTypeId: Number(g.GameTypeId || 1),
            StartDate: String(g.StartDate || ""),
            GameCount: Number(g.GameCount || 0),
            ContestStartTimeSuffix: String(g.ContestStartTimeSuffix || ""),
          }));
      } else {
        type DkDirectDgResponse = {
          draftGroups?: Array<{
            draftGroupId?: number;
            gameTypeId?: number;
            startTimeSuffix?: string;
            minStartTime?: string;
            leagues?: Array<{ leagueAbbreviation?: string }>;
            games?: Array<unknown>;
          }>;
        };
        const dgFallback = await fetchJsonWithTimeout<DkDirectDgResponse>(
          "https://api.draftkings.com/draftgroups/v1/?format=json",
          12000
        );
        if (!dgFallback?.draftGroups?.length) {
          if (dkSlatesCache) return res.json(dkSlatesCache.data);
          return res.status(502).json({ error: "Failed to fetch DraftKings NFL lobby contests." });
        }
        candidateGroups = dgFallback.draftGroups
          .filter(
            (g) =>
              supportedTypes.has(Number(g.gameTypeId || 0)) &&
              (g.leagues || []).some((l) => String(l.leagueAbbreviation || "").toUpperCase() === "NFL") &&
              Array.isArray(g.games) &&
              g.games.length > 0
          )
          .map((g) => ({
            DraftGroupId: Number(g.draftGroupId || 0),
            GameTypeId: Number(g.gameTypeId || 1),
            StartDate: String(g.minStartTime || ""),
            GameCount: Array.isArray(g.games) ? g.games.length : 0,
            ContestStartTimeSuffix: String(g.startTimeSuffix || ""),
          }));
      }

      const rawGroups = candidateGroups
        .sort((a, b) => {
          const aTime = Date.parse(a.StartDate) || 0;
          const bTime = Date.parse(b.StartDate) || 0;
          if (Math.abs(aTime - bTime) > 12 * 3600 * 1000) return aTime - bTime;
          const aClassic = a.GameTypeId === 1 ? 0 : 1;
          const bClassic = b.GameTypeId === 1 ? 0 : 1;
          if (aClassic !== bClassic) return aClassic - bClassic;
          return b.GameCount - a.GameCount;
        })
        .slice(0, 14);

      const probed = await Promise.all(
        rawGroups.map(async (g) => {
          const dgId = Number(g.DraftGroupId || 0);
          const gameTypeId = Number(g.GameTypeId || 1);
          const cMeta = contestByDg.get(dgId);
          let playerCount = 0;
          let compCount = Number(g.GameCount || 0);
          try {
            const slate = await loadNormalizedDkSlate(dgId, force);
            playerCount = slate.players.length;
            if (slate.competitions.length > 0) compCount = slate.competitions.length;
          } catch {
            playerCount = 0;
          }
          const suffix = String(g.ContestStartTimeSuffix || "").trim();
          const modeLabel = gameTypeId === 1 ? "Classic" : gameTypeId === 108 ? "In-Game Showdown" : "Showdown CPT";
          const timePart = cMeta?.sdstring ? `${cMeta.sdstring} · ` : "";
          const label = `${timePart}${modeLabel}${suffix ? ` ${suffix}` : ""} (${compCount} ${
            compCount === 1 ? "Game" : "Games"
          })`;

          return {
            draftGroupId: dgId,
            gameTypeId,
            mode: gameTypeId === 1 ? ("classic" as const) : ("showdown" as const),
            label,
            contestTitle: cMeta?.topName || label,
            startTime: String(g.StartDate || ""),
            gameCount: compCount,
            playerCount,
            hasSalaries: playerCount > 0,
            salaryCap: 50000,
            contestCount: cMeta?.count || 0,
          };
        })
      );

      // Prefer priced slates first, Classic multi-game first among priced slates
      probed.sort((a, b) => {
        if (a.hasSalaries !== b.hasSalaries) return a.hasSalaries ? -1 : 1;
        if (a.mode !== b.mode) return a.mode === "classic" ? -1 : 1;
        if (b.gameCount !== a.gameCount) return b.gameCount - a.gameCount;
        return (Date.parse(a.startTime) || 0) - (Date.parse(b.startTime) || 0);
      });

      const defaultDraftGroupId = probed.find((s) => s.hasSalaries)?.draftGroupId ?? probed[0]?.draftGroupId ?? null;
      const payload = {
        cachedAt: Date.now(),
        ttlMs: DK_SLATES_TTL,
        defaultDraftGroupId,
        slates: probed,
      };
      dkSlatesCache = { ts: Date.now(), data: payload };
      res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load DraftKings slates.";
      res.status(502).json({ error: msg });
    }
  });

  // Live DraftKings Slate Draftables & Salaries (2m TTL)
  app.get("/api/dk/slate/:draftGroupId", async (req, res) => {
    try {
      const draftGroupId = Number(req.params.draftGroupId);
      if (!Number.isFinite(draftGroupId) || draftGroupId <= 0) {
        return res.status(400).json({ error: "Invalid DraftKings draftGroupId." });
      }
      const force = req.query.force === "1" || req.query.force === "true";
      const data = await loadNormalizedDkSlate(draftGroupId, force);
      res.json(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch DraftKings slate salaries.";
      res.status(502).json({ error: msg });
    }
  });

  // Live AI Dynasty GM Multi-Turn Chat
  app.post("/api/ai/gm", async (req, res) => {
    try {
      const { messages, leagueContext } = req.body as {
        messages?: Array<{ role: "user" | "assistant"; content: string }>;
        leagueContext?: string;
      };
      if (!Array.isArray(messages) || !messages.length) {
        return res.status(400).json({ error: "Messages array is required." });
      }

      const ai = getGeminiClient();
      const systemInstruction = [
        "You are an elite Dynasty Fantasy Football General Manager and market analyst inside Dynasty Desk Pro.",
        "Always ground every recommendation in the user's exact synced Sleeper league context provided below: scoring format (Superflex vs 1QB, PPR, TEP), roster construction, player ages, 3-year projections, trade block tags, playoff odds, and draft capital.",
        "Be concise, decisive, and concrete: name specific players, picks, positional holes, and realistic trade targets from the league.",
        "Never invent players or picks that are not in the provided league context.",
        leagueContext ? `\n--- LIVE LEAGUE CONTEXT ---\n${leagueContext}` : "",
      ].join("\n");

      const history = messages.slice(0, -1).map((m) => ({
        role: m.role === "assistant" ? ("model" as const) : ("user" as const),
        parts: [{ text: m.content }],
      }));
      const latest = messages[messages.length - 1];

      const chat = ai.chats.create({
        model: "gemini-4-hydrogen",
        history,
        config: { systemInstruction },
      });

      const response = await chat.sendMessage({ message: latest.content });
      const text = response.text?.trim();
      if (!text) {
        return res.status(502).json({ error: "Empty response received from Gemini." });
      }
      res.json({ reply: text });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AI Dynasty GM request failed.";
      res.status(500).json({ error: msg });
    }
  });

  // 1-Click AI Trade Pitch Writer
  app.post("/api/ai/pitch", async (req, res) => {
    try {
      const { myTeam, partnerTeam, giveAssets, getAssets, leagueFormat, rawDiff, studEdge, partnerNeeds } = req.body as {
        myTeam?: string;
        partnerTeam?: string;
        giveAssets?: string[];
        getAssets?: string[];
        leagueFormat?: string;
        rawDiff?: number;
        studEdge?: number;
        partnerNeeds?: string;
      };

      if (!giveAssets?.length || !getAssets?.length) {
        return res.status(400).json({ error: "Select assets on both sides before generating a trade pitch." });
      }

      const ai = getGeminiClient();
      const prompt = [
        `Write a short, persuasive, friendly Sleeper DM trade pitch from ${myTeam || "me"} to ${partnerTeam || "my league mate"}.`,
        `League Format: ${leagueFormat || "Dynasty"}`,
        `I Send: ${giveAssets.join(", ")}`,
        `I Receive: ${getAssets.join(", ")}`,
        `Value Context: Raw market diff ${rawDiff ?? 0}, stud-adjusted edge ${studEdge ?? 0}.`,
        partnerNeeds ? `Partner Context: ${partnerNeeds}` : "",
        "Keep it to 3-4 crisp sentences tailored to how this deal helps THEIR roster timeline or positional needs. Ready to paste directly into Sleeper chat—no placeholders or brackets.",
      ]
        .filter(Boolean)
        .join("\n");

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
      });

      const pitch = response.text?.trim();
      if (!pitch) {
        return res.status(502).json({ error: "Empty trade pitch returned by Gemini." });
      }
      res.json({ pitch });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to generate AI trade pitch.";
      res.status(500).json({ error: msg });
    }
  });

  // Serve market-data.json directly if requested
  app.get("/market-data.json", (_req, res) => {
    res.sendFile(path.join(__dirname, "market-data.json"));
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Dynasty Desk Pro listening on http://${HOST}:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error("Server failed to start:", err);
  process.exit(1);
});
