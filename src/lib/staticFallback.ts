import type { RawMarketPayload } from "./dynastyEngine";
import { norm, SL } from "./dynastyEngine";
import type { NewsPayload, NewsPulseItem, SlimPlayer } from "../types/dynasty";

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
