import type {
  AssetPos,
  LeagueFormat,
  MarketEngineResult,
  MarketItem,
  PlayoffOddsRow,
  Position,
  SleeperLeague,
  SleeperRoster,
  SleeperLeagueUser,
  SlimPlayer,
  TeamAsset,
  TeamData,
  TradedPick,
} from "../types/dynasty";

export const SL = "https://api.sleeper.app/v1";
export const POS: Position[] = ["QB", "RB", "WR", "TE"];
export const CLIFF: Record<Position, number> = { QB: 34, RB: 26, WR: 29, TE: 30 };

export const SLOT_ELIG: Record<string, Position[]> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  FLEX: ["RB", "WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
  REC_FLEX: ["WR", "TE"],
  WRRB_FLEX: ["RB", "WR"],
};

function interpolateAgeCurve(age: number, knots: Array<[number, number]>): number {
  if (age <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [a0, v0] = knots[i - 1];
    const [a1, v1] = knots[i];
    if (age <= a1) {
      const t = (age - a0) / Math.max(0.0001, a1 - a0);
      return v0 + t * (v1 - v0);
    }
  }
  return knots[knots.length - 1][1];
}

const AGE_CURVE_KNOTS: Record<Position, Array<[number, number]>> = {
  QB: [
    [22, 1.01],
    [32.5, 1.0],
    [34.5, 0.94],
    [36.5, 0.85],
    [39, 0.72],
  ],
  RB: [
    [21.5, 1.04],
    [23.5, 1.02],
    [25, 0.99],
    [26, 0.91],
    [27, 0.81],
    [28.5, 0.72],
    [30, 0.65],
  ],
  WR: [
    [22, 1.03],
    [24.5, 1.01],
    [28, 0.985],
    [29, 0.91],
    [30, 0.82],
    [31.5, 0.74],
    [33, 0.68],
  ],
  TE: [
    [23, 1.03],
    [25.5, 1.01],
    [29.5, 0.99],
    [31, 0.9],
    [32.5, 0.79],
    [34, 0.72],
  ],
};

export const AGE_F: Record<Position, (age: number) => number> = {
  QB: (a) => interpolateAgeCurve(a, AGE_CURVE_KNOTS.QB),
  RB: (a) => interpolateAgeCurve(a, AGE_CURVE_KNOTS.RB),
  WR: (a) => interpolateAgeCurve(a, AGE_CURVE_KNOTS.WR),
  TE: (a) => interpolateAgeCurve(a, AGE_CURVE_KNOTS.TE),
};

export interface ProspectSeed {
  name: string;
  pos: Position;
  school: string;
  v1qb: number;
  vsf: number;
}

export const PROSPECT_CLASSES: Record<string, ProspectSeed[]> = {
  "2027": [
    { name: "Jeremiah Smith", pos: "WR", school: "Ohio State", v1qb: 9400, vsf: 9200 },
    { name: "Charlie Becker", pos: "WR", school: "Indiana", v1qb: 7900, vsf: 7700 },
    { name: "Drew Mestemaker", pos: "QB", school: "Oklahoma State", v1qb: 5900, vsf: 8800 },
    { name: "Jadan Baugh", pos: "RB", school: "Florida", v1qb: 7600, vsf: 7400 },
    { name: "Darian Mensah", pos: "QB", school: "Miami (FL)", v1qb: 5600, vsf: 8400 },
    { name: "Nick Marsh", pos: "WR", school: "Indiana", v1qb: 7300, vsf: 7100 },
    { name: "KJ Duff", pos: "WR", school: "Rutgers", v1qb: 7000, vsf: 6800 },
    { name: "Nate Frazier", pos: "RB", school: "Georgia", v1qb: 6900, vsf: 6700 },
    { name: "Ryan Williams", pos: "WR", school: "Alabama", v1qb: 6800, vsf: 6600 },
    { name: "Cam Coleman", pos: "WR", school: "Texas", v1qb: 6700, vsf: 6500 },
    { name: "Dante Moore", pos: "QB", school: "Oregon", v1qb: 5100, vsf: 8100 },
    { name: "CJ Carr", pos: "QB", school: "Notre Dame", v1qb: 5000, vsf: 7900 },
    { name: "Kewan Lacy", pos: "RB", school: "Ole Miss", v1qb: 6400, vsf: 6200 },
    { name: "Trey'Dez Green", pos: "TE", school: "LSU", v1qb: 6200, vsf: 6100 },
    { name: "Jamari Johnson", pos: "TE", school: "Oregon", v1qb: 6000, vsf: 5900 },
    { name: "Trinidad Chambliss", pos: "QB", school: "Ole Miss", v1qb: 4700, vsf: 7500 },
    { name: "Arch Manning", pos: "QB", school: "Texas", v1qb: 4600, vsf: 7400 },
    { name: "Ahmad Hardy", pos: "RB", school: "Missouri", v1qb: 5800, vsf: 5600 },
    { name: "Isaac Brown", pos: "RB", school: "Louisville", v1qb: 5600, vsf: 5400 },
    { name: "Julian Sayin", pos: "QB", school: "Ohio State", v1qb: 4400, vsf: 7100 },
    { name: "Wyatt Young", pos: "WR", school: "Oklahoma State", v1qb: 5400, vsf: 5200 },
    { name: "Reed Harris", pos: "WR", school: "Arizona State", v1qb: 5200, vsf: 5000 },
    { name: "Deuce Alexander", pos: "WR", school: "Ole Miss", v1qb: 5000, vsf: 4800 },
    { name: "Dylan Riley", pos: "RB", school: "Boise State", v1qb: 4900, vsf: 4700 },
    { name: "Bryant Wesco Jr.", pos: "WR", school: "Clemson", v1qb: 4800, vsf: 4600 },
    { name: "Ryan Wingo", pos: "WR", school: "Texas", v1qb: 4700, vsf: 4500 },
    { name: "Sam Leavitt", pos: "QB", school: "LSU", v1qb: 3900, vsf: 6400 },
    { name: "Luke Reynolds", pos: "TE", school: "Virginia Tech", v1qb: 4500, vsf: 4400 },
    { name: "Mario Craver", pos: "WR", school: "Texas A&M", v1qb: 4400, vsf: 4200 },
    { name: "Jackson Harris", pos: "WR", school: "LSU", v1qb: 4300, vsf: 4100 },
    { name: "Amare Thomas", pos: "WR", school: "Houston", v1qb: 4200, vsf: 4000 },
    { name: "Wayshawn Parker", pos: "RB", school: "Utah", v1qb: 4100, vsf: 3900 },
    { name: "LaNorris Sellers", pos: "QB", school: "South Carolina", v1qb: 3600, vsf: 5900 },
    { name: "Jayden Maiava", pos: "QB", school: "USC", v1qb: 3500, vsf: 5700 },
    { name: "Mark Fletcher Jr.", pos: "RB", school: "Miami (FL)", v1qb: 3950, vsf: 3800 },
    { name: "Jamal Roberts", pos: "RB", school: "Missouri", v1qb: 3850, vsf: 3700 },
    { name: "Antwan Raymond", pos: "RB", school: "Rutgers", v1qb: 3750, vsf: 3600 },
    { name: "LJ Martin", pos: "RB", school: "BYU", v1qb: 3650, vsf: 3500 },
    { name: "Fluff Bothwell", pos: "RB", school: "Mississippi State", v1qb: 3550, vsf: 3400 },
    { name: "Hollywood Smothers", pos: "RB", school: "Texas", v1qb: 3450, vsf: 3300 },
    { name: "Junior Sherrill", pos: "WR", school: "Vanderbilt", v1qb: 3400, vsf: 3250 },
    { name: "TJ Moore", pos: "WR", school: "Clemson", v1qb: 3300, vsf: 3150 },
    { name: "Brendan Sorsby", pos: "QB", school: "Texas Tech", v1qb: 3000, vsf: 4900 },
    { name: "Austin Simmons", pos: "QB", school: "Missouri", v1qb: 2900, vsf: 4700 },
    { name: "Justice Haynes", pos: "RB", school: "Georgia Tech", v1qb: 3150, vsf: 3000 },
    { name: "Jahiem White", pos: "RB", school: "North Texas", v1qb: 3050, vsf: 2900 },
    { name: "J'Koby Williams", pos: "RB", school: "Texas Tech", v1qb: 2950, vsf: 2800 },
    { name: "DeSean Bishop", pos: "RB", school: "Tennessee", v1qb: 2850, vsf: 2700 },
    { name: "Terrance Carter Jr.", pos: "TE", school: "Texas Tech", v1qb: 2800, vsf: 2700 },
    { name: "Griffin Wilde", pos: "WR", school: "Northwestern", v1qb: 2700, vsf: 2550 },
    { name: "Collin Dixon", pos: "WR", school: "Illinois", v1qb: 2600, vsf: 2450 },
    { name: "Braylon Staley", pos: "WR", school: "Tennessee", v1qb: 2500, vsf: 2350 },
    { name: "Duce Robinson", pos: "WR", school: "Florida State", v1qb: 2400, vsf: 2250 },
    { name: "Cam Cook", pos: "RB", school: "West Virginia", v1qb: 2300, vsf: 2200 },
    { name: "Quintrevion Wisner", pos: "RB", school: "Florida State", v1qb: 2200, vsf: 2100 },
    { name: "Conner Weigman", pos: "QB", school: "Houston", v1qb: 2000, vsf: 3400 },
    { name: "DJ Lagway", pos: "QB", school: "Florida", v1qb: 1950, vsf: 3300 },
    { name: "Nico Iamaleava", pos: "QB", school: "UCLA", v1qb: 1900, vsf: 3200 },
    { name: "Dylan Raiola", pos: "QB", school: "Nebraska", v1qb: 1850, vsf: 3100 },
    { name: "Omarion Miller", pos: "WR", school: "Colorado", v1qb: 1800, vsf: 1700 },
  ],
  "2028": [
    { name: "Bryce Underwood", pos: "QB", school: "Michigan", v1qb: 6200, vsf: 9300 },
    { name: "Dakorien Moore", pos: "WR", school: "Oregon", v1qb: 8600, vsf: 8400 },
    { name: "Malachi Toney", pos: "WR", school: "Miami (FL)", v1qb: 8100, vsf: 7900 },
    { name: "Harlem Berry", pos: "RB", school: "LSU", v1qb: 7500, vsf: 7300 },
    { name: "Kaliq Lockett", pos: "WR", school: "Texas", v1qb: 7200, vsf: 7000 },
    { name: "Keelon Russell", pos: "QB", school: "Alabama", v1qb: 5400, vsf: 8300 },
    { name: "Jaime Ffrench", pos: "WR", school: "Texas", v1qb: 6900, vsf: 6700 },
    { name: "Bo Jackson", pos: "RB", school: "Ohio State", v1qb: 6700, vsf: 6500 },
    { name: "Tavien St. Clair", pos: "QB", school: "Ohio State", v1qb: 5000, vsf: 7800 },
    { name: "Caleb Cunningham", pos: "WR", school: "Ole Miss", v1qb: 6500, vsf: 6300 },
    { name: "Quincy Porter", pos: "WR", school: "Ohio State", v1qb: 6300, vsf: 6100 },
    { name: "Gideon Davidson", pos: "RB", school: "Clemson", v1qb: 6100, vsf: 5900 },
    { name: "Linkon Cure", pos: "TE", school: "Kansas State", v1qb: 5900, vsf: 5800 },
    { name: "Elyiss Williams", pos: "TE", school: "Georgia", v1qb: 5700, vsf: 5600 },
    { name: "Husan Longstreet", pos: "QB", school: "USC", v1qb: 4600, vsf: 7200 },
    { name: "Ousmane Kromah", pos: "RB", school: "Florida State", v1qb: 5500, vsf: 5300 },
    { name: "Vernell Brown III", pos: "WR", school: "Florida", v1qb: 5400, vsf: 5200 },
    { name: "Dallas Wilson", pos: "WR", school: "Florida", v1qb: 5300, vsf: 5100 },
    { name: "Jordon Davison", pos: "RB", school: "Oregon", v1qb: 5200, vsf: 5000 },
    { name: "Julian Lewis", pos: "QB", school: "Colorado", v1qb: 4300, vsf: 6800 },
    { name: "Talyn Taylor", pos: "WR", school: "Georgia", v1qb: 5000, vsf: 4800 },
    { name: "Jerome Myles", pos: "WR", school: "Texas A&M", v1qb: 4900, vsf: 4700 },
    { name: "Marquise Davis", pos: "RB", school: "Missouri", v1qb: 4800, vsf: 4600 },
    { name: "Deuce Knight", pos: "QB", school: "Auburn", v1qb: 4000, vsf: 6400 },
  ],
};

export const norm = (n: string): string =>
  (n || "")
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, "")
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    let msg = `${res.status} from ${url}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) msg = body.error;
    } catch {
      // ignore json parse error
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export function detectFormat(lg: SleeperLeague): LeagueFormat {
  const rosterPos = lg.roster_positions || [];
  const sf = rosterPos.filter((p) => p === "SUPER_FLEX").length;
  const qb = rosterPos.filter((p) => p === "QB").length;
  const starterSlots = rosterPos.filter((p) => Boolean(SLOT_ELIG[p]));
  const bench = Math.max(4, rosterPos.length - starterSlots.length);
  const tep = lg.scoring_settings?.bonus_rec_te || 0;
  return {
    numQbs: sf > 0 || qb > 1 ? 2 : 1,
    ppr: lg.scoring_settings?.rec ?? 1,
    teams: lg.total_rosters || 12,
    tep,
    bench,
    starterSlots: starterSlots.length
      ? starterSlots
      : ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "FLEX", "SUPER_FLEX"],
  };
}

export function calcOptimalStarters<T extends { id: string; pos: AssetPos; pick?: boolean; v: number }>(
  players: T[],
  rosterPositions?: string[]
): { total: number; starters: Array<{ slot: string; player: T }>; starterIds: Set<string> } {
  const slots = (rosterPositions || []).filter((s) => Boolean(SLOT_ELIG[s]));
  const activeSlots = slots.length
    ? slots
    : ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "FLEX", "SUPER_FLEX"];
  const orderedSlots = [...activeSlots].sort(
    (a, b) => (SLOT_ELIG[a]?.length || 9) - (SLOT_ELIG[b]?.length || 9)
  );
  const pool = [...players]
    .filter((p) => !p.pick && POS.includes(p.pos as Position))
    .sort((a, b) => (b.v || 0) - (a.v || 0));

  const used = new Set<string>();
  const starters: Array<{ slot: string; player: T }> = [];
  for (const sl of orderedSlots) {
    const allowed = SLOT_ELIG[sl] || [sl];
    const pick = pool.find((p) => !used.has(p.id) && allowed.includes(p.pos as Position));
    if (pick) {
      used.add(pick.id);
      starters.push({ slot: sl, player: pick });
    }
  }
  const total = starters.reduce((s, x) => s + (x.player.v || 0), 0);
  return { total, starters, starterIds: used };
}

export function blendValues(
  item: Pick<MarketItem, "pick" | "fc" | "sgf" | "sc" | "dd" | "dp" | "ecr" | "v">,
  weights: [number, number, number, number, number, number]
): number {
  if (item.pick) return item.fc ?? item.v ?? 0;
  const vals = [item.fc, item.sgf, item.sc, item.dd, item.dp, item.ecr];
  let sum = 0;
  let tot = 0;
  vals.forEach((v, i) => {
    if (v != null && v > 0 && weights[i] > 0) {
      sum += v * weights[i];
      tot += weights[i];
    }
  });
  return Math.round(
    tot ? sum / tot : (item.fc ?? item.sgf ?? item.sc ?? item.dd ?? item.dp ?? item.ecr ?? 0)
  );
}

export function projV(
  asset: { pos: AssetPos; age: number | null; v: number; pick?: boolean },
  yearsOut: number,
  weekProgress = 0
): number {
  if (asset.pick) return asset.v;
  let v = asset.v || 0;
  const effectiveFraction = Math.max(0, Math.min(1, weekProgress));
  const baseAge = (asset.age ?? 26) + effectiveFraction;
  const fn = AGE_F[asset.pos as Position] || (() => 1);
  for (let i = 0; i < yearsOut; i++) {
    v *= fn(baseAge + i + 0.5);
  }
  return Math.round(v);
}

export function ageFlag(asset: {
  pick?: boolean;
  age: number | null;
  pos: AssetPos;
  v: number;
  trend: number;
  ecrSd?: number | null;
}): ["sell" | "buy" | "vol" | "hold", string] {
  if (asset.pick || !asset.age) return ["hold", "—"];
  const c = CLIFF[asset.pos as Position] || 30;
  if (asset.age >= c && asset.v > 2500) return ["sell", "Past Age Cliff"];
  if (asset.age >= c - 2 && asset.v > 4000) return ["sell", "Sell Window"];
  if (asset.age <= 23 && asset.trend > 150) return ["buy", "Rising Youth"];
  if (asset.trend < -400 && asset.age < c - 2) return ["buy", "Buy Dip"];
  if (asset.ecrSd && asset.ecrSd >= 16) return ["vol", `Polarizing (SD ${asset.ecrSd})`];
  return ["hold", "Hold"];
}

export const studAdj = (list: Array<{ v: number }>): number =>
  list.reduce((s, p) => s + Math.pow((p.v || 0) / 100, 1.8), 0);

export const cornerstoneIndex = (list: Array<{ v: number }>): number => {
  const raw = studAdj(list);
  const eliteAnchor = Math.pow(100, 1.8);
  return Math.round(Math.min(10000, (raw / eliteAnchor) * 10000));
};

export interface RawMarketPayload {
  cachedAt: number;
  sources: { fcCount: number; sgfOk: boolean; scOk: boolean; ddOk: boolean; dpOk: boolean };
  fc: Array<{
    player: {
      sleeperId?: string | number;
      name: string;
      position: string;
      maybeAge?: number;
      maybeTeam?: string;
    };
    value: number;
    trend30Day?: number;
    overallRank?: number;
  }>;
  sgfRaw: unknown;
  scRaw: unknown;
  ddRaw: unknown;
  dpConsensus: Record<
    string,
    { v1qb: number; vsf: number; ecr_1qb: number | null; ecr_sf: number | null; draft_year: number | null }
  >;
  dpPicks: Array<{ label: string; v1qb: number; vsf: number }>;
  rookies: Array<{ name: string; pos: string; team?: string; draft_year?: number; v1qb: number; vsf: number }>;
  volatility: Record<string, { ecr_sd?: number; ecr_best?: number; ecr_worst?: number }>;
  trending: { adds: Record<string, number>; drops: Record<string, number> };
  snapshotUpdatedAt: string | null;
}

export function buildMarketEngine(
  raw: RawMarketPayload,
  pmap: Record<string, SlimPlayer>,
  playersTs: number,
  lg: SleeperLeague,
  weights: [number, number, number, number, number, number]
): MarketEngineResult {
  const fmt = detectFormat(lg);
  const isSF = fmt.numQbs === 2;
  const sgfFormat = isSF ? "sf_dynasty" : "1qb_dynasty";

  const sgfList = Array.isArray(raw.sgfRaw)
    ? raw.sgfRaw
    : ((raw.sgfRaw as Record<string, unknown>)?.players as unknown[]) ||
      ((raw.sgfRaw as Record<string, unknown>)?.data as unknown[]) ||
      [];
  const sgfBySid = new Map<string, number>();
  for (const item of sgfList as Array<Record<string, unknown>>) {
    const id = String(item.id || item.sleeper_id || "");
    const valuesObj = item.values as Record<string, unknown> | undefined;
    const nested = valuesObj?.[sgfFormat] as Record<string, unknown> | number | undefined;
    const rawVal =
      typeof nested === "object" && nested !== null
        ? nested.value
        : nested ?? item[sgfFormat] ?? item.value ?? 0;
    const val = Number(rawVal);
    if (id && val > 0) sgfBySid.set(id, Math.round(val));
  }

  const scList = Array.isArray(raw.scRaw)
    ? raw.scRaw
    : ((raw.scRaw as Record<string, unknown>)?.values as unknown[]) ||
      ((raw.scRaw as Record<string, unknown>)?.players as unknown[]) ||
      ((raw.scRaw as Record<string, unknown>)?.data as unknown[]) ||
      [];
  const scBySid = new Map<string, number>();
  for (const item of scList as Array<Record<string, unknown>>) {
    const id = String(item.sleeper_id || item.player_id || item.id || "");
    const val = Number(item.value ?? item.dynasty_value ?? 0);
    if (id && val > 0) scBySid.set(id, Math.round(val));
  }

  const ddList = Array.isArray(raw.ddRaw)
    ? raw.ddRaw
    : ((raw.ddRaw as Record<string, unknown>)?.players as unknown[]) ||
      ((raw.ddRaw as Record<string, unknown>)?.data as unknown[]) ||
      [];
  const ddByKey = new Map<string, number>();
  for (const item of ddList as Array<Record<string, unknown>>) {
    const pos = String(item.position || item.pos || "").toUpperCase();
    const name = String(item.name || item.player_name || "");
    let val = Number(item.value || item.dynasty_value || 0);
    if (isSF && pos === "QB" && val > 0) val = Math.round(Math.min(10000, val * 1.45));
    if (name && pos && val > 0) ddByKey.set(`${norm(name)}|${pos}`, Math.round(val));
  }

  const curve = raw.fc.map((e) => e.value).sort((a, b) => b - a);
  const all: MarketItem[] = raw.fc.map((e) => {
    const p = e.player;
    const isPick = p.position === "PICK";
    const sid = String(p.sleeperId || "");
    const key = `${norm(p.name)}|${p.position}`;
    const dpEntry = isPick ? null : raw.dpConsensus?.[key];
    const dpVal = dpEntry ? (isSF ? dpEntry.vsf : dpEntry.v1qb) : null;
    const er = dpEntry ? (isSF ? dpEntry.ecr_sf : dpEntry.ecr_1qb) : null;
    const ecrVal = er ? (curve[Math.round(er) - 1] ?? 0) : null;
    const sgfVal = !isPick && sid ? (sgfBySid.get(sid) ?? null) : null;
    const scVal = !isPick && sid ? (scBySid.get(sid) ?? null) : null;
    const ddVal = !isPick ? (ddByKey.get(key) ?? null) : null;
    const vol = !isPick ? (raw.volatility?.[key] ?? null) : null;

    const item: MarketItem = {
      sid,
      name: p.name,
      pos: (isPick ? "PICK" : p.position) as AssetPos,
      age: p.maybeAge ?? null,
      team: p.maybeTeam || "",
      fc: e.value,
      sgf: sgfVal,
      sc: scVal,
      dd: ddVal,
      dp: dpVal || null,
      ecr: ecrVal || null,
      ecrSd: vol?.ecr_sd ?? null,
      adds48h: sid ? raw.trending?.adds?.[sid] || 0 : 0,
      drops48h: sid ? raw.trending?.drops?.[sid] || 0 : 0,
      pick: isPick,
      trend: e.trend30Day || 0,
      rank: e.overallRank || 999,
      v: 0,
    };
    item.v = blendValues(item, weights);
    return item;
  });

  // Ensure players in DP consensus even if FC failed or missed deep players
  if (all.length === 0 && raw.dpConsensus) {
    Object.values(raw.dpConsensus).forEach((entry: unknown, idx) => {
      const e = entry as {
        name?: string;
        pos?: string;
        team?: string;
        age?: number;
        v1qb?: number;
        vsf?: number;
      };
      if (!e.name || !e.pos || !POS.includes(e.pos as Position)) return;
      const val = isSF ? e.vsf || 0 : e.v1qb || 0;
      if (val <= 0) return;
      all.push({
        sid: "",
        name: e.name,
        pos: e.pos as Position,
        age: e.age ?? null,
        team: e.team || "",
        fc: val,
        sgf: null,
        sc: null,
        dd: null,
        dp: val,
        ecr: null,
        ecrSd: null,
        adds48h: 0,
        drops48h: 0,
        pick: false,
        trend: 0,
        rank: idx + 1,
        v: val,
      });
    });
  }

  const bySid = new Map<string, MarketItem>();
  const byKey = new Map<string, MarketItem>();
  all.forEach((item) => {
    if (!item.pick) {
      if (item.sid) bySid.set(item.sid, item);
      byKey.set(`${norm(item.name)}|${item.pos}`, item);
    }
  });

  // Match any Sleeper player lacking sid in FC via normalized name|pos
  Object.entries(pmap).forEach(([sid, sp]) => {
    if (!bySid.has(sid) && POS.includes(sp.position as Position)) {
      const hit = byKey.get(`${norm(sp.full_name)}|${sp.position}`);
      if (hit) bySid.set(sid, hit);
    }
  });

  const pickRe = (k: number) => new RegExp(`\\b${k}(?:st|nd|rd|th)\\b|Pick ${k}\\.|Round ${k}\\b`, "i");
  function pickValue(year: number | string, round: number, tier: "Early" | "Mid" | "Late" | null = null): number {
    const yStr = String(year);
    const re = pickRe(round);
    const samples: number[] = [];

    let fcHits = all.filter((p) => p.pick && p.name.includes(yStr) && re.test(p.name));
    if (tier) {
      const tiered = fcHits.filter((p) => new RegExp(tier, "i").test(p.name));
      if (tiered.length) fcHits = tiered;
    }
    if (fcHits.length) samples.push(fcHits.reduce((s, p) => s + p.v, 0) / fcHits.length);

    if (raw.dpPicks && raw.dpPicks.length) {
      let dpHits = raw.dpPicks.filter((p) => p.label.includes(yStr) && re.test(p.label));
      if (tier) {
        const tiered = dpHits.filter((p) => new RegExp(tier, "i").test(p.label));
        if (tiered.length) dpHits = tiered;
      }
      if (dpHits.length) {
        samples.push(dpHits.reduce((s, p) => s + (isSF ? p.vsf : p.v1qb), 0) / dpHits.length);
      }
    }

    if (samples.length) return Math.round(samples.reduce((s, x) => s + x, 0) / samples.length);

    const baseYear = Number(lg.season || new Date().getFullYear());
    const nearest1st = all.filter((p) => p.pick && pickRe(1).test(p.name));
    const anchor1st = nearest1st.length
      ? nearest1st.reduce((s, p) => s + p.v, 0) / nearest1st.length
      : curve[18] || 4200;
    const yrDiff = Math.max(0, Number(year) - baseYear);
    const roundDecay = Math.pow(0.52, Math.max(0, round - 1));
    const tierMult = tier === "Early" ? 1.32 : tier === "Late" ? 0.78 : 1.0;
    return Math.round(anchor1st * roundDecay * tierMult * Math.pow(0.88, yrDiff));
  }

  function getRookieBoard() {
    const targetYear = Number(lg.season || new Date().getFullYear()) + 1;
    const seen = new Set<string>();
    const board: Array<{ sid?: string; name: string; pos: Position; college: string; v: number }> = [];

    for (const [sid, sp] of Object.entries(pmap)) {
      if (sp.years_exp === 0 && POS.includes(sp.position as Position)) {
        const m = bySid.get(sid);
        if (m && m.v >= 500) {
          seen.add(norm(m.name));
          board.push({
            sid,
            name: m.name,
            pos: m.pos as Position,
            college: sp.college || sp.team || "Rookie",
            v: m.v,
          });
        }
      }
    }

    if (Array.isArray(raw.rookies)) {
      raw.rookies.forEach((r) => {
        const k = norm(r.name);
        if (!seen.has(k) && POS.includes(r.pos as Position)) {
          seen.add(k);
          board.push({
            name: r.name,
            pos: r.pos as Position,
            college: r.team && r.team !== "FA" ? r.team : `${r.draft_year || targetYear} Class`,
            v: isSF ? r.vsf || r.v1qb : r.v1qb || r.vsf,
          });
        }
      });
    }

    if (board.length < 36) {
      PROSPECT_CLASSES["2027"].forEach((r) => {
        const k = norm(r.name);
        if (!seen.has(k)) {
          seen.add(k);
          board.push({
            name: r.name,
            pos: r.pos,
            college: `${r.school} · ${targetYear}`,
            v: isSF ? r.vsf : r.v1qb,
          });
        }
      });
    }

    return board.sort((a, b) => b.v - a.v).slice(0, 50);
  }

  return {
    fmt,
    pmap,
    cacheTs: playersTs,
    snapshotUpdatedAt: raw.snapshotUpdatedAt,
    sources: raw.sources,
    all,
    bySid,
    pickValue,
    getRookieBoard,
  };
}

export function buildTeamsFromSleeper(
  lg: SleeperLeague,
  rosters: SleeperRoster[],
  users: SleeperLeagueUser[],
  traded: TradedPick[],
  market: MarketEngineResult,
  weekProgress = 0
): TeamData[] {
  const tname = (rid: number) => {
    const r = rosters.find((x) => x.roster_id === rid);
    const u = users.find((x) => x.user_id === r?.owner_id);
    return u?.metadata?.team_name || u?.display_name || `Team ${rid}`;
  };

  const tavatar = (rid: number): string | null => {
    const r = rosters.find((x) => x.roster_id === rid);
    const u = users.find((x) => x.user_id === r?.owner_id);
    if (u?.metadata?.avatar) return u.metadata.avatar;
    if (u?.avatar) return `https://sleepercdn.com/avatars/thumbs/${u.avatar}`;
    return null;
  };

  const ordered = [...rosters].sort(
    (a, b) =>
      (a.settings?.wins || 0) - (b.settings?.wins || 0) ||
      (a.settings?.fpts || 0) - (b.settings?.fpts || 0)
  );

  const tierForRid = (rid: number): "Early" | "Mid" | "Late" => {
    const idx = ordered.findIndex((r) => r.roster_id === rid);
    const pct = idx / Math.max(1, ordered.length - 1);
    return pct <= 0.33 ? "Early" : pct <= 0.67 ? "Mid" : "Late";
  };

  const baseYr = Number(lg.season);
  const years = [baseYr + 1, baseYr + 2, baseYr + 3];
  const rounds = lg.settings?.draft_rounds || 4;

  return rosters.map((r) => {
    const assets: TeamAsset[] = [];
    const taxiSet = new Set(r.taxi || []);
    const irSet = new Set(r.reserve || []);

    (r.players || []).forEach((id) => {
      const m = market.bySid.get(id);
      const sp = market.pmap[id];
      const pos = (m?.pos || sp?.position) as AssetPos;
      if (!POS.includes(pos as Position)) return;
      assets.push({
        id,
        name: m?.name || sp?.full_name || id,
        pos,
        age: m?.age || sp?.age || null,
        team: m?.team || sp?.team || "",
        fc: m?.fc || 0,
        sgf: m?.sgf ?? null,
        sc: m?.sc ?? null,
        dd: m?.dd ?? null,
        dp: m?.dp ?? null,
        ecr: m?.ecr ?? null,
        ecrSd: m?.ecrSd ?? null,
        v: m?.v || 0,
        trend: m?.trend || 0,
        pick: false,
        onTaxi: taxiSet.has(id),
        onIR: irSet.has(id),
        yearsExp: sp?.years_exp ?? 99,
        injury: sp?.injury_status || null,
        newsUpdated: sp?.news_updated || null,
      });
    });

    years.forEach((yr) => {
      for (let rd = 1; rd <= Math.min(5, rounds); rd++) {
        rosters.forEach((orig) => {
          const tr = traded.find(
            (t) => String(t.season) === String(yr) && t.round === rd && t.roster_id === orig.roster_id
          );
          const ownerRid = tr ? tr.owner_id : orig.roster_id;
          if (ownerRid === r.roster_id) {
            const tier = tierForRid(orig.roster_id);
            const pv = market.pickValue(yr, rd, tier);
            const via = orig.roster_id !== r.roster_id ? ` (via ${tname(orig.roster_id)})` : "";
            const suffix = rd === 1 ? "st" : rd === 2 ? "nd" : rd === 3 ? "rd" : "th";
            assets.push({
              id: `PICK_${yr}_${rd}_${orig.roster_id}`,
              name: `${yr} ${tier} ${rd}${suffix}${via}`,
              pos: "PICK",
              age: null,
              team: "",
              fc: pv,
              sgf: null,
              sc: null,
              dd: null,
              dp: null,
              ecr: null,
              ecrSd: null,
              v: pv,
              trend: 0,
              pick: true,
              year: yr,
              round: rd,
              tier,
              viaName: orig.roster_id !== r.roster_id ? tname(orig.roster_id) : undefined,
            });
          }
        });
      }
    });

    assets.sort((a, b) => b.v - a.v);
    const playersOnly = assets.filter((a) => !a.pick);
    const picksOnly = assets.filter((a) => a.pick);
    const totalV = assets.reduce((s, a) => s + a.v, 0);
    const picksV = picksOnly.reduce((s, a) => s + a.v, 0);
    const starterV = calcOptimalStarters(playersOnly, lg.roster_positions).total;

    const weighted = playersOnly
      .filter((p) => p.age)
      .map((p) => ({ age: p.age as number, w: Math.max(500, p.v) }));
    const wAge = weighted.length
      ? weighted.reduce((s, x) => s + x.age * x.w, 0) / weighted.reduce((s, x) => s + x.w, 0)
      : 26;
    const cliffCount = playersOnly.filter(
      (p) => p.v >= 2000 && p.age && p.age >= (CLIFF[p.pos as Position] || 30)
    ).length;

    const y1 = playersOnly.reduce((s, p) => s + projV(p, 1, weekProgress), 0) + picksV;
    const y2 = playersOnly.reduce((s, p) => s + projV(p, 2, weekProgress), 0) + picksV;
    const y3 = playersOnly.reduce((s, p) => s + projV(p, 3, weekProgress), 0) + picksV;

    const byPos: Record<Position, TeamAsset[]> = {
      QB: playersOnly.filter((p) => p.pos === "QB"),
      RB: playersOnly.filter((p) => p.pos === "RB"),
      WR: playersOnly.filter((p) => p.pos === "WR"),
      TE: playersOnly.filter((p) => p.pos === "TE"),
    };

    const fpts = (r.settings?.fpts || 0) + (r.settings?.fpts_decimal || 0) / 100;
    const maxPf = (r.settings?.ppts || 0) + (r.settings?.ppts_decimal || 0) / 100;

    return {
      rid: r.roster_id,
      ownerId: r.owner_id,
      name: tname(r.roster_id),
      avatar: tavatar(r.roster_id),
      wins: r.settings?.wins || 0,
      losses: r.settings?.losses || 0,
      fpts,
      maxPf,
      raw: r,
      assets,
      playersOnly,
      picksOnly,
      totalV,
      starterV,
      picksV,
      wAge,
      cliffCount,
      y1,
      y2,
      y3,
      byPos,
    };
  });
}

function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

export interface SleeperMatchupEntry {
  roster_id: number;
  matchup_id: number | null;
  points: number;
  starters?: string[];
}

export function runMonteCarloOdds(
  teams: TeamData[],
  allWeeks: SleeperMatchupEntry[][],
  lg: SleeperLeague,
  iterations = 2500,
  baselineStarterVByRid?: Map<number, number>
): PlayoffOddsRow[] {
  const playoffStart = lg.settings?.playoff_week_start || 15;
  const regWeeksTotal = Math.max(1, playoffStart - 1);
  const playoffTeams = lg.settings?.playoff_teams || Math.min(6, Math.floor(teams.length / 2));
  const byeSpots = playoffTeams >= 6 ? 2 : playoffTeams >= 4 ? 0 : 0;

  const ap: Record<number, { w: number; l: number; weeks: number; ptsList: number[] }> = {};
  teams.forEach((t) => {
    ap[t.rid] = { w: 0, l: 0, weeks: 0, ptsList: [] };
  });

  const completedWeekIdx: number[] = [];
  allWeeks.forEach((wk, idx) => {
    if (idx + 1 > regWeeksTotal) return;
    const valid = wk.filter((m) => (m.points || 0) > 0);
    if (valid.length < 2) return;
    completedWeekIdx.push(idx);
    valid.forEach((m) => {
      const wins = valid.filter((o) => o.roster_id !== m.roster_id && m.points > o.points).length;
      const losses = valid.filter((o) => o.roster_id !== m.roster_id && m.points < o.points).length;
      if (ap[m.roster_id]) {
        ap[m.roster_id].w += wins;
        ap[m.roster_id].l += losses;
        ap[m.roster_id].weeks++;
        ap[m.roster_id].ptsList.push(m.points);
      }
    });
  });

  // Fallback baseline score mean derived from starter strength if offseason / Week 0
  const maxStart = Math.max(...teams.map((t) => t.starterV), 1);
  const statsByRid = new Map<number, { mean: number; std: number }>();
  teams.forEach((t) => {
    const list = ap[t.rid].ptsList;
    if (list.length >= 2) {
      const baseMean = list.reduce((s, x) => s + x, 0) / list.length;
      const variance = list.reduce((s, x) => s + Math.pow(x - baseMean, 2), 0) / list.length;
      const baseStarterV = baselineStarterVByRid?.get(t.rid);
      const starterShiftPts =
        baseStarterV !== undefined && baseStarterV !== t.starterV
          ? ((t.starterV - baseStarterV) / maxStart) * 26
          : 0;
      statsByRid.set(t.rid, {
        mean: Math.max(45, baseMean + starterShiftPts),
        std: Math.max(12, Math.sqrt(variance)),
      });
    } else {
      const baseline = 95 + (t.starterV / maxStart) * 45;
      statsByRid.set(t.rid, { mean: baseline, std: 19 });
    }
  });

  const remainingSchedule: Array<Array<[number, number]>> = [];
  for (let w = 0; w < regWeeksTotal; w++) {
    if (completedWeekIdx.includes(w)) continue;
    const wkData = allWeeks[w] || [];
    const pairs: Array<[number, number]> = [];
    const byMatchup = new Map<number, number[]>();
    wkData.forEach((m) => {
      if (m.matchup_id != null) {
        const cur = byMatchup.get(m.matchup_id) || [];
        cur.push(m.roster_id);
        byMatchup.set(m.matchup_id, cur);
      }
    });
    byMatchup.forEach((rids) => {
      if (rids.length === 2) pairs.push([rids[0], rids[1]]);
    });
    if (pairs.length < Math.floor(teams.length / 2)) {
      // Synthetic balanced round-robin pairing when future schedule isn't published yet
      const shuffled = [...teams].map((t) => t.rid);
      for (let i = 0; i + 1 < shuffled.length; i += 2) {
        pairs.push([shuffled[(i + w) % shuffled.length], shuffled[(i + 1 + w) % shuffled.length]]);
      }
    }
    remainingSchedule.push(pairs);
  }

  const counts: Record<
    number,
    { playoffs: number; bye: number; champs: number; seedSum: number; topPick: number }
  > = {};
  teams.forEach((t) => {
    counts[t.rid] = { playoffs: 0, bye: 0, champs: 0, seedSum: 0, topPick: 0 };
  });

  const simScore = (rid: number) => {
    const st = statsByRid.get(rid)!;
    return Math.max(40, st.mean + gaussianRandom() * st.std);
  };

  for (let iter = 0; iter < iterations; iter++) {
    const simW: Record<number, number> = {};
    const simPts: Record<number, number> = {};
    teams.forEach((t) => {
      simW[t.rid] = completedWeekIdx.length > 0 ? t.wins : 0;
      simPts[t.rid] = completedWeekIdx.length > 0 ? t.fpts : 0;
    });

    remainingSchedule.forEach((pairs) => {
      pairs.forEach(([a, b]) => {
        const pa = simScore(a);
        const pb = simScore(b);
        simPts[a] += pa;
        simPts[b] += pb;
        if (pa >= pb) simW[a] += 1;
        else simW[b] += 1;
      });
    });

    const standings = [...teams]
      .map((t) => ({ rid: t.rid, w: simW[t.rid], pts: simPts[t.rid] }))
      .sort((a, b) => b.w - a.w || b.pts - a.pts);

    standings.forEach((row, idx) => {
      const seed = idx + 1;
      counts[row.rid].seedSum += seed;
      if (seed <= playoffTeams) counts[row.rid].playoffs++;
      if (seed <= byeSpots) counts[row.rid].bye++;
      if (seed === standings.length) counts[row.rid].topPick++;
    });

    // Simulate single-elimination playoffs among top playoffTeams seeds
    const bracket = standings.slice(0, playoffTeams).map((s) => s.rid);
    if (bracket.length >= 2) {
      let roundTeams = bracket;
      if (byeSpots === 2 && roundTeams.length >= 6) {
        const sf1 = simScore(roundTeams[2]) >= simScore(roundTeams[5]) ? roundTeams[2] : roundTeams[5];
        const sf2 = simScore(roundTeams[3]) >= simScore(roundTeams[4]) ? roundTeams[3] : roundTeams[4];
        const f1 = simScore(roundTeams[0]) >= simScore(sf2) ? roundTeams[0] : sf2;
        const f2 = simScore(roundTeams[1]) >= simScore(sf1) ? roundTeams[1] : sf1;
        const champ = simScore(f1) >= simScore(f2) ? f1 : f2;
        counts[champ].champs++;
      } else {
        while (roundTeams.length > 1) {
          const nextRound: number[] = [];
          for (let i = 0; i < roundTeams.length; i += 2) {
            if (i + 1 >= roundTeams.length) {
              nextRound.push(roundTeams[i]);
            } else {
              const w =
                simScore(roundTeams[i]) >= simScore(roundTeams[i + 1])
                  ? roundTeams[i]
                  : roundTeams[i + 1];
              nextRound.push(w);
            }
          }
          roundTeams = nextRound;
        }
        if (roundTeams[0]) counts[roundTeams[0]].champs++;
      }
    }
  }

  return teams.map((t) => {
    const rec = ap[t.rid];
    const totGames = rec.w + rec.l;
    const expectedWins = totGames ? (rec.w / totGames) * rec.weeks : t.wins;
    const luck = t.wins - expectedWins;
    const st = statsByRid.get(t.rid)!;
    const c = counts[t.rid];
    return {
      rid: t.rid,
      name: t.name,
      actualWins: t.wins,
      actualLosses: t.losses,
      fpts: t.fpts,
      allPlayW: rec.w,
      allPlayL: rec.l,
      expectedWins,
      scheduleLuck: luck,
      avgWeeklyPts: st.mean,
      stdWeeklyPts: st.std,
      playoffPct: Math.round((c.playoffs / iterations) * 1000) / 10,
      byePct: Math.round((c.bye / iterations) * 1000) / 10,
      champPct: Math.round((c.champs / iterations) * 1000) / 10,
      projSeedAvg: Math.round((c.seedSum / iterations) * 10) / 10,
      topPickPct: Math.round((c.topPick / iterations) * 1000) / 10,
    };
  });
}
