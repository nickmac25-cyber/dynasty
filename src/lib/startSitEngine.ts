import { POS, SLOT_ELIG } from "./dynastyEngine";
import type {
  DvpTeamEntry,
  PlayerRecentWeek,
  Position,
  SleeperLeague,
  TeamAsset,
  TeamData,
  WeeklyContextPayload,
  WeeklyProjectionEntry,
} from "../types/dynasty";

export type LineupStrategy = "balanced" | "ceiling" | "floor";

export interface EvaluatedPlayer {
  asset: TeamAsset;
  pos: Position;
  projPts: number; // Expert Expected Points (used for lineup decisions)
  sleeperProj: number; // Sleeper/RotoWire projection (reference contrast only)
  expertVsSleeper: number;
  floorPts: number;
  ceilingPts: number;
  expertScore: number;
  recentAvg: number | null;
  lastWeekPts: number | null;
  snapPctLatest: number | null;
  snapDelta: number | null;
  targetsPerG: number;
  touchesPerG: number;
  airYardsPerG: number;
  rzLooks3w: number;
  passAttPerG: number;
  teamAvgSnaps: number | null;
  opponent: string | null;
  dvp: DvpTeamEntry | null;
  matchupLabel: "Smash" | "Favorable" | "Neutral" | "Tough" | "Bye / N/A";
  injuryStatus: string | null;
  injuryBodyPart: string | null;
  isInactive: boolean;
  confidence: "Must-Start Lock" | "Strong Start" | "Flex Call" | "Risky / Fade" | "Sit / Inactive";
  reasons: string[];
  whySummary: string;
  recentGames: Array<PlayerRecentWeek & { leaguePts: number }>;
  currentlyStarted: boolean;
  xfpAvg: number | null;
  xfpDelta: number | null;
}

export interface StartSitSwap {
  slot: string;
  start: EvaluatedPlayer;
  sit: EvaluatedPlayer | null;
  evEdge: number;
  projEdge: number;
  why: string;
}

export interface StartSitBattle {
  slot: string;
  recommended: EvaluatedPlayer;
  alternative: EvaluatedPlayer;
  evDiff: number;
  why: string;
}

export interface StartSitAnalysis {
  strategy: LineupStrategy;
  recommendedStrategy: LineupStrategy;
  matchupSpread: number | null; // positive = favored, negative = underdog
  myOptimalProj: number;
  myCurrentProj: number;
  oppName: string | null;
  oppProj: number | null;
  chosen: Array<{ slot: string; player: EvaluatedPlayer | null }>;
  bench: EvaluatedPlayer[];
  allEvaluated: EvaluatedPlayer[];
  recommendedSwaps: StartSitSwap[];
  closeBattles: StartSitBattle[];
}

export function scoreLeagueStats(
  stats: Record<string, number> | undefined,
  league: SleeperLeague | null,
  pos?: Position
): number {
  if (!stats) return 0;
  const sc = league?.scoring_settings || {};
  const ppr = sc.rec ?? 1;
  const hasGranular =
    (stats.pass_yd || 0) !== 0 ||
    (stats.pass_td || 0) !== 0 ||
    (stats.rush_yd || 0) !== 0 ||
    (stats.rush_att || 0) !== 0 ||
    (stats.rec || 0) !== 0 ||
    (stats.rec_yd || 0) !== 0 ||
    (stats.rec_tgt || 0) !== 0;

  if (!hasGranular) {
    const base =
      ppr >= 1
        ? stats.pts_ppr ?? stats.pts_half_ppr ?? stats.pts_std ?? 0
        : ppr >= 0.5
        ? stats.pts_half_ppr ?? stats.pts_ppr ?? stats.pts_std ?? 0
        : stats.pts_std ?? stats.pts_half_ppr ?? stats.pts_ppr ?? 0;
    const tepBonus = pos === "TE" ? (stats.rec || 0) * (sc.bonus_rec_te || 0) : 0;
    return Math.round((base + tepBonus) * 10) / 10;
  }

  let pts = 0;
  pts += (stats.pass_yd || 0) * (sc.pass_yd ?? 0.04);
  pts += (stats.pass_td || 0) * (sc.pass_td ?? 4);
  pts += (stats.pass_int || 0) * (sc.pass_int ?? -2);
  pts += (stats.pass_2pt || 0) * (sc.pass_2pt ?? 2);
  pts += (stats.pass_cmp || 0) * (sc.pass_cmp || 0);
  pts += (stats.pass_fd || 0) * (sc.pass_fd || 0);

  pts += (stats.rush_yd || 0) * (sc.rush_yd ?? 0.1);
  pts += (stats.rush_td || 0) * (sc.rush_td ?? 6);
  pts += (stats.rush_att || 0) * (sc.rush_att || 0);
  pts += (stats.rush_2pt || 0) * (sc.rush_2pt ?? 2);
  pts += (stats.rush_fd || 0) * (sc.rush_fd || 0);

  pts += (stats.rec || 0) * ppr;
  pts += (stats.rec_yd || 0) * (sc.rec_yd ?? 0.1);
  pts += (stats.rec_td || 0) * (sc.rec_td ?? 6);
  pts += (stats.rec_2pt || 0) * (sc.rec_2pt ?? 2);
  pts += (stats.rec_fd || 0) * (sc.rec_fd || 0);

  if (pos === "TE") pts += (stats.rec || 0) * (sc.bonus_rec_te || 0);
  if (pos === "RB") pts += (stats.rec || 0) * (sc.bonus_rec_rb || 0);
  if (pos === "WR") pts += (stats.rec || 0) * (sc.bonus_rec_wr || 0);

  pts += (stats.fum_lost || 0) * (sc.fum_lost ?? -2);
  pts += (stats.fum || 0) * (sc.fum || 0);

  if ((stats.rush_yd || 0) >= 100) pts += sc.bonus_rush_yd_100 || 0;
  if ((stats.rec_yd || 0) >= 100) pts += sc.bonus_rec_yd_100 || 0;
  if ((stats.pass_yd || 0) >= 300) pts += sc.bonus_pass_yd_300 || 0;

  return Math.round(Math.max(0, pts) * 10) / 10;
}

const INACTIVE_STATUSES = new Set(["OUT", "IR", "PUP", "SUS", "SUSPENDED", "NFI", "COV", "NA"]);
const RECENCY_WEIGHTS = [0.42, 0.28, 0.18, 0.12];

interface TeamEnv {
  avgSnaps: number;
}

function buildTeamEnvMap(weekly: WeeklyContextPayload | null): Map<string, TeamEnv> {
  const snapsByTeamWeek = new Map<string, number>();
  if (!weekly?.recentStats) return new Map();
  for (const list of Object.values(weekly.recentStats)) {
    for (const g of list) {
      if (g.team && g.tmOffSnaps > 0) {
        const k = `${g.team}|${g.week}`;
        snapsByTeamWeek.set(k, Math.max(snapsByTeamWeek.get(k) || 0, g.tmOffSnaps));
      }
    }
  }
  const listByTeam = new Map<string, number[]>();
  for (const [k, snp] of snapsByTeamWeek.entries()) {
    const team = k.split("|")[0];
    const arr = listByTeam.get(team) || [];
    arr.push(snp);
    listByTeam.set(team, arr);
  }
  const out = new Map<string, TeamEnv>();
  for (const [team, arr] of listByTeam.entries()) {
    out.set(team, {
      avgSnaps: Math.round((arr.reduce((s, x) => s + x, 0) / arr.length) * 10) / 10,
    });
  }
  return out;
}

function talentPriorPts(asset: TeamAsset, pos: Position, league: SleeperLeague | null): number {
  const v = Math.max(0, Math.min(10000, asset.v || 0));
  const sc = league?.scoring_settings || {};
  const ppr = sc.rec ?? 1;
  const tep = sc.bonus_rec_te || 0;
  const passTd = sc.pass_td ?? 4;
  if (pos === "QB") {
    const base = 10.5 + Math.pow(v / 10000, 0.65) * 11.5;
    return Math.round((base + (passTd >= 6 ? 1.4 : 0)) * 10) / 10;
  }
  if (pos === "RB") {
    const base = 5.0 + Math.pow(v / 10000, 0.62) * 14.0;
    return Math.round((base + ppr * 1.1) * 10) / 10;
  }
  if (pos === "WR") {
    const base = 4.8 + Math.pow(v / 10000, 0.62) * 13.8;
    return Math.round((base + ppr * 1.6) * 10) / 10;
  }
  const base = 3.8 + Math.pow(v / 10000, 0.62) * 9.8;
  return Math.round((base + ppr * 1.2 + tep * 1.8) * 10) / 10;
}

function expectedGamePtsFromUsage(
  g: PlayerRecentWeek & { leaguePts: number },
  pos: Position,
  league: SleeperLeague | null
): number {
  const sc = league?.scoring_settings || {};
  const ppr = sc.rec ?? 1;
  const tep = sc.bonus_rec_te || 0;
  const passTd = sc.pass_td ?? 4;
  const rushTd = sc.rush_td ?? 6;
  const recTd = sc.rec_td ?? 6;

  // Strip volatile actual TDs from leaguePts and replace with expected TDs from RZ looks + volume
  const actualTdPts = g.passTds * passTd + g.rushTds * rushTd + g.recTds * recTd;
  const baseNonTd = Math.max(0, g.leaguePts - actualTdPts);

  if (pos === "QB") {
    const expPassTd = g.passAtt * 0.044;
    const expRushTd = g.rzRushAtt * 0.16 + g.rushAtt * 0.015;
    const expTdPts = expPassTd * passTd + expRushTd * rushTd;
    return baseNonTd + expTdPts;
  }
  if (pos === "RB") {
    const expTd = g.rzRushAtt * 0.2 + g.rzTargets * 0.16 + g.rushAtt * 0.018 + g.targets * 0.018;
    const expRecBoost = Math.max(0, (g.targets * 0.76 - g.receptions) * (ppr + (sc.bonus_rec_rb || 0) + 0.6));
    return baseNonTd + expTd * 6 + expRecBoost;
  }
  const catchRate = pos === "TE" ? 0.72 : 0.65;
  const airExpPts = g.airYards * 0.045;
  const tgtBaseline = g.targets * (catchRate * (ppr + (pos === "TE" ? tep : 0)) + 0.55);
  const expRecTd = g.rzTargets * 0.19 + g.targets * 0.032 + g.airYards * 0.0022;
  const repeatable = 0.55 * baseNonTd + 0.45 * (tgtBaseline + airExpPts);
  return repeatable + expRecTd * recTd;
}

export function evaluateSinglePlayer(
  asset: TeamAsset,
  league: SleeperLeague | null,
  weekly: WeeklyContextPayload | null,
  strategy: LineupStrategy,
  currentlyStarted: boolean,
  schemeMatchups?: Record<string, unknown> | null,
  teamEnvMap?: Map<string, TeamEnv>
): EvaluatedPlayer {
  const pos = (POS.includes(asset.pos as Position) ? asset.pos : "WR") as Position;
  const projEntry: WeeklyProjectionEntry | undefined = weekly?.projections?.[asset.id];
  const rawRecent: PlayerRecentWeek[] = [...(weekly?.recentStats?.[asset.id] || [])].sort(
    (a, b) => b.week - a.week
  );

  const recentGames = rawRecent.map((g) => ({
    ...g,
    leaguePts:
      Object.keys(g.rawStats || {}).length > 0
        ? scoreLeagueStats(g.rawStats, league, pos)
        : Math.round(g.ptsPpr * 10) / 10,
  }));

  const injRaw = String(projEntry?.injuryStatus || asset.injury || "").trim();
  const injUpper = injRaw.toUpperCase();
  const teamCode = projEntry?.team || asset.team || "";
  const opponent = projEntry?.opponent || null;
  const hasProjEntry = Boolean(projEntry);

  const isByeOrFa =
    !teamCode ||
    teamCode === "FA" ||
    (hasProjEntry && !opponent) ||
    (weekly && Object.keys(weekly.projections).length > 50 && !projEntry && (asset.v || 0) > 100);

  const isInactive =
    Boolean(asset.onIR) || INACTIVE_STATUSES.has(injUpper) || (!opponent && hasProjEntry);

  const sleeperProj =
    isInactive || isByeOrFa
      ? 0
      : projEntry
      ? scoreLeagueStats(projEntry.stats, league, pos)
      : 0;

  const activeGames = recentGames.filter(
    (g) => g.leaguePts > 0 || (g.offSnaps || 0) > 0 || g.targets > 0 || g.rushAtt > 0 || g.passAtt > 0
  );

  const recentAvg = activeGames.length
    ? Math.round((activeGames.reduce((s, g) => s + g.leaguePts, 0) / activeGames.length) * 10) / 10
    : null;
  const lastWeekPts = activeGames[0]?.leaguePts ?? null;

  const snapGames = activeGames.filter((g) => g.snapPct !== null);
  const snapPctLatest = snapGames[0]?.snapPct ?? null;
  const priorSnapAvg =
    snapGames.length >= 2
      ? snapGames.slice(1).reduce((s, g) => s + (g.snapPct || 0), 0) / (snapGames.length - 1)
      : null;
  const snapDelta =
    snapPctLatest !== null && priorSnapAvg !== null
      ? Math.round((snapPctLatest - priorSnapAvg) * 10) / 10
      : null;

  const gCount = Math.max(1, activeGames.length);
  const targetsPerG = activeGames.length
    ? Math.round((activeGames.reduce((s, g) => s + g.targets, 0) / gCount) * 10) / 10
    : 0;
  const touchesPerG = activeGames.length
    ? Math.round(
        (activeGames.reduce((s, g) => s + g.rushAtt + g.receptions, 0) / gCount) * 10
      ) / 10
    : 0;
  const airYardsPerG = activeGames.length
    ? Math.round((activeGames.reduce((s, g) => s + g.airYards, 0) / gCount) * 10) / 10
    : 0;
  const rzLooks3w = activeGames.reduce((s, g) => s + g.rzTargets + g.rzRushAtt, 0);
  const passAttPerG = activeGames.length
    ? Math.round((activeGames.reduce((s, g) => s + g.passAtt, 0) / gCount) * 10) / 10
    : 0;

  const envMap = teamEnvMap || buildTeamEnvMap(weekly);
  const teamAvgSnaps = teamCode ? envMap.get(teamCode)?.avgSnaps ?? null : null;

  // Compute Recency-Weighted Actual & Expected Usage Points (no Sleeper projection dependency!)
  let weightedActual = 0;
  let weightedExpectedUsage = 0;
  let wSum = 0;
  activeGames.slice(0, 4).forEach((g, idx) => {
    const w = RECENCY_WEIGHTS[idx] ?? 0.1;
    weightedActual += g.leaguePts * w;
    weightedExpectedUsage += expectedGamePtsFromUsage(g, pos, league) * w;
    wSum += w;
  });
  if (wSum > 0) {
    weightedActual /= wSum;
    weightedExpectedUsage /= wSum;
  }

  // Snap-trend momentum adjustment (captures emerging vs shrinking roles ahead of Sleeper projections)
  const snapRoleAdj =
    snapDelta !== null
      ? Math.max(-1.6, Math.min(2.0, snapDelta * 0.06))
      : 0;
  const highSnapBonus =
    snapPctLatest !== null
      ? snapPctLatest >= 80
        ? 0.6
        : snapPctLatest < 35
        ? -0.7
        : 0
      : 0;

  // Team offensive pace nudge
  const paceAdj =
    teamAvgSnaps !== null
      ? teamAvgSnaps >= 66
        ? 0.55
        : teamAvgSnaps <= 57
        ? -0.45
        : 0
      : 0;

  const talentAnchor = talentPriorPts(asset, pos, league);

  // DvP Matchup Adjustment (smooth continuous curve from real opponent fantasy points allowed over last 4 wks)
  const dvp = opponent && weekly?.dvp?.[opponent]?.[pos] ? weekly.dvp[opponent][pos] : null;
  let matchupLabel: EvaluatedPlayer["matchupLabel"] = "Neutral";
  let matchupAdj = 0;

  if (!opponent || isByeOrFa) {
    matchupLabel = "Bye / N/A";
  } else if (dvp && dvp.games >= 1) {
    matchupAdj = Math.max(-2.0, Math.min(2.0, Math.round((16.5 - dvp.rank) * 0.13 * 100) / 100));
    if (dvp.rank <= 6) {
      matchupLabel = "Smash";
    } else if (dvp.rank <= 12) {
      matchupLabel = "Favorable";
    } else if (dvp.rank >= 27) {
      matchupLabel = "Tough";
    } else {
      matchupLabel = "Neutral";
    }
  }

  // Optional user-loaded matchups.json scheme adjustment
  if (schemeMatchups && opponent) {
    const teamRow =
      (schemeMatchups[teamCode] as Record<string, unknown> | undefined) ||
      (schemeMatchups[opponent] as Record<string, unknown> | undefined);
    const grade = Number(teamRow?.edge || teamRow?.boost || 0);
    if (Number.isFinite(grade) && grade !== 0) {
      matchupAdj += Math.max(-1.2, Math.min(1.2, grade * 0.45));
    }
  }

  let expertBase = 0;
  if (isInactive || isByeOrFa) {
    expertBase = 0;
  } else if (activeGames.length >= 2) {
    // True Expert Model: 54% repeatable opportunity/usage + 31% recency-weighted production + 15% talent anchor
    expertBase =
      0.54 * weightedExpectedUsage +
      0.31 * weightedActual +
      0.15 * talentAnchor +
      snapRoleAdj +
      highSnapBonus;
  } else if (activeGames.length === 1) {
    expertBase =
      0.38 * weightedExpectedUsage +
      0.27 * weightedActual +
      0.35 * talentAnchor +
      snapRoleAdj;
  } else {
    // Zero recent logs (Week 1 or IR return): anchor on talent curve + optional Sleeper prior
    expertBase = sleeperProj > 0 ? 0.65 * talentAnchor + 0.35 * sleeperProj : talentAnchor;
  }

  let expertExpected =
    isInactive || isByeOrFa ? 0 : Math.max(0, expertBase + matchupAdj + paceAdj);
  if (injUpper === "DOUBTFUL") {
    expertExpected *= 0.25;
  }
  const expertProjRounded = Math.round(expertExpected * 10) / 10;

  // Empirical Floor & Ceiling
  const recentVals = activeGames.map((g) => g.leaguePts);
  const meanRecent = recentVals.length
    ? recentVals.reduce((s, x) => s + x, 0) / recentVals.length
    : expertProjRounded;
  const empiricalStd =
    recentVals.length >= 2
      ? Math.sqrt(recentVals.reduce((s, x) => s + Math.pow(x - meanRecent, 2), 0) / recentVals.length)
      : pos === "QB"
      ? expertProjRounded * 0.24
      : pos === "RB"
      ? expertProjRounded * 0.34
      : pos === "TE"
      ? expertProjRounded * 0.43
      : expertProjRounded * 0.38;

  const clampedSpread = Math.max(
    expertProjRounded * 0.18,
    Math.min(expertProjRounded * 0.62, empiricalStd)
  );
  const injFloorPenalty = injUpper === "QUESTIONABLE" ? 0.76 : injUpper === "DOUBTFUL" ? 0.25 : 1.0;
  const floorPts =
    expertProjRounded <= 0
      ? 0
      : Math.round(Math.max(0, (expertProjRounded - clampedSpread * 0.78) * injFloorPenalty) * 10) / 10;
  const ceilingPts =
    expertProjRounded <= 0
      ? 0
      : Math.round(
          (expertProjRounded + clampedSpread * 1.15 + Math.max(0, matchupAdj) * 0.8 + (airYardsPerG >= 75 ? 1.1 : 0)) *
            10
        ) / 10;

  const qPenalty = injUpper === "QUESTIONABLE" ? -1.0 : injUpper === "DOUBTFUL" ? -3.0 : 0;

  let expertScore = 0;
  if (expertProjRounded > 0) {
    if (strategy === "ceiling") {
      expertScore = expertProjRounded * 0.52 + ceilingPts * 0.42 + Math.max(0, matchupAdj) * 0.5 + qPenalty * 0.6;
    } else if (strategy === "floor") {
      expertScore = expertProjRounded * 0.52 + floorPts * 0.42 + highSnapBonus * 1.3 + qPenalty * 1.4;
    } else {
      expertScore = expertProjRounded + qPenalty;
    }
    expertScore = Math.round(Math.max(0, expertScore) * 10) / 10;
  }

  let confidence: EvaluatedPlayer["confidence"] = "Flex Call";
  if (isInactive || isByeOrFa || expertProjRounded <= 0) confidence = "Sit / Inactive";
  else if (injUpper === "DOUBTFUL") confidence = "Risky / Fade";
  else if (
    (pos === "QB" && expertScore >= 18) ||
    ((pos === "RB" || pos === "WR") && expertScore >= 14.5) ||
    (pos === "TE" && expertScore >= 11.5)
  ) {
    confidence = "Must-Start Lock";
  } else if (
    (pos === "QB" && expertScore >= 14.5) ||
    ((pos === "RB" || pos === "WR") && expertScore >= 10.5) ||
    (pos === "TE" && expertScore >= 8)
  ) {
    confidence = "Strong Start";
  } else if (expertScore < 6.5) {
    confidence = "Risky / Fade";
  }

  const expertVsSleeper = Math.round((expertProjRounded - sleeperProj) * 10) / 10;
  const xfpAvg = activeGames.length > 0 && wSum > 0 ? Math.round(weightedExpectedUsage * 10) / 10 : null;
  const xfpDelta =
    activeGames.length > 0 && wSum > 0
      ? Math.round((weightedExpectedUsage - weightedActual) * 10) / 10
      : null;

  const reasons: string[] = [];
  if (isByeOrFa) {
    reasons.push(teamCode && teamCode !== "FA" ? "On Bye / no scheduled Week matchup" : "Free Agent / inactive");
  } else if (isInactive) {
    reasons.push(
      `Inactive (${injRaw || (asset.onIR ? "IR" : "OUT")}${projEntry?.injuryBodyPart ? ` · ${projEntry.injuryBodyPart}` : ""})`
    );
  } else {
    if (injRaw) {
      reasons.push(
        `Injury tag: ${injRaw}${projEntry?.injuryBodyPart ? ` (${projEntry.injuryBodyPart})` : ""} adds downside variance`
      );
    }
    if (snapPctLatest !== null) {
      const trendStr =
        snapDelta !== null && Math.abs(snapDelta) >= 5
          ? ` (${snapDelta > 0 ? "+" : ""}${snapDelta}% vs prior avg)`
          : "";
      reasons.push(`${snapPctLatest}% snap share last week${trendStr}`);
    }
    if (pos === "QB" && passAttPerG > 0) {
      reasons.push(
        `${passAttPerG} pass att/g${touchesPerG > 1 ? ` + ${touchesPerG} rush/g` : ""}`
      );
    } else if (pos === "RB" && touchesPerG > 0) {
      reasons.push(
        `${touchesPerG} touches/g${targetsPerG >= 2 ? ` (${targetsPerG} tgt/g)` : ""}${rzLooks3w > 0 ? ` · ${rzLooks3w} RZ looks` : ""}`
      );
    } else if ((pos === "WR" || pos === "TE") && targetsPerG > 0) {
      reasons.push(
        `${targetsPerG} tgt/g${airYardsPerG >= 45 ? ` · ${airYardsPerG} air yds/g` : ""}${rzLooks3w > 0 ? ` · ${rzLooks3w} RZ` : ""}`
      );
    }
    if (recentAvg !== null) {
      reasons.push(`L${activeGames.length}W avg ${recentAvg} pts`);
    }
    if (dvp && opponent) {
      reasons.push(
        `vs ${opponent}: #${dvp.rank} DvP (${dvp.deltaVsLeague >= 0 ? "+" : ""}${dvp.deltaVsLeague} pts/g vs avg)`
      );
    } else if (opponent) {
      reasons.push(`vs ${opponent}`);
    }
    if (teamAvgSnaps !== null && teamAvgSnaps >= 66) {
      reasons.push(`high-pace ${teamAvgSnaps} snaps/g offense`);
    }
    if (sleeperProj > 0 && Math.abs(expertVsSleeper) >= 2.0) {
      reasons.push(
        `Expert ${expertVsSleeper > 0 ? "+" : ""}${expertVsSleeper.toFixed(1)} vs Sleeper (${sleeperProj.toFixed(1)})`
      );
    }
  }

  return {
    asset,
    pos,
    projPts: expertProjRounded,
    sleeperProj,
    expertVsSleeper,
    floorPts,
    ceilingPts,
    expertScore,
    recentAvg,
    lastWeekPts,
    snapPctLatest,
    snapDelta,
    targetsPerG,
    touchesPerG,
    airYardsPerG,
    rzLooks3w,
    passAttPerG,
    teamAvgSnaps,
    opponent,
    dvp,
    matchupLabel,
    injuryStatus: injRaw || null,
    injuryBodyPart: projEntry?.injuryBodyPart || null,
    isInactive,
    confidence,
    reasons,
    whySummary: reasons.join(" · "),
    recentGames,
    currentlyStarted,
    xfpAvg,
    xfpDelta,
  };
}

export function evaluateStartSit(params: {
  me: TeamData;
  teams: TeamData[];
  league: SleeperLeague;
  weekly: WeeklyContextPayload | null;
  matchups: Array<{ roster_id: number; matchup_id: number | null; points?: number; starters?: string[] }>;
  strategy: LineupStrategy | "auto";
  schemeMatchups?: Record<string, unknown> | null;
}): StartSitAnalysis {
  const { me, teams, league, weekly, matchups, strategy, schemeMatchups } = params;
  const teamEnvMap = buildTeamEnvMap(weekly);

  const curStarterSet = new Set(me.raw.starters || []);
  const slots = (league.roster_positions || []).filter((s) => Boolean(SLOT_ELIG[s]));
  const displaySlots = slots.length
    ? slots
    : ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "FLEX", "SUPER_FLEX"];

  let oppName: string | null = null;
  let oppProj: number | null = null;
  const myMatchRow = matchups.find((m) => m.roster_id === me.rid);
  if (myMatchRow && myMatchRow.matchup_id != null) {
    const oppMatchRow = matchups.find(
      (m) => m.matchup_id === myMatchRow.matchup_id && m.roster_id !== me.rid
    );
    if (oppMatchRow) {
      const oppTeam = teams.find((t) => t.rid === oppMatchRow.roster_id);
      if (oppTeam) {
        oppName = oppTeam.name;
        const oppStarterIds = oppMatchRow.starters?.length
          ? oppMatchRow.starters
          : oppTeam.raw.starters || [];
        const oppStartAssets = oppTeam.playersOnly.filter((p) => oppStarterIds.includes(p.id));
        const evaluatedOpp = (
          oppStartAssets.length ? oppStartAssets : oppTeam.playersOnly.slice(0, displaySlots.length)
        ).map((p) => evaluateSinglePlayer(p, league, weekly, "balanced", true, schemeMatchups, teamEnvMap));
        oppProj = Math.round(evaluatedOpp.reduce((s, e) => s + e.projPts, 0) * 10) / 10;
      }
    }
  }

  const basePool = me.playersOnly
    .filter((p) => !p.onTaxi && !p.onIR)
    .map((p) =>
      evaluateSinglePlayer(p, league, weekly, "balanced", curStarterSet.has(p.id), schemeMatchups, teamEnvMap)
    );

  const solveLineup = (pool: EvaluatedPlayer[]) => {
    const indexedSlots = displaySlots.map((slot, idx) => ({
      slot,
      idx,
      eligCount: (SLOT_ELIG[slot] || [slot]).length,
    }));
    const solveOrder = [...indexedSlots].sort((a, b) => a.eligCount - b.eligCount || a.idx - b.idx);
    const sortedPool = [...pool].sort((a, b) => b.expertScore - a.expertScore || b.projPts - a.projPts);
    const used = new Set<string>();
    const resultByIdx = new Array<{ slot: string; player: EvaluatedPlayer | null }>(displaySlots.length);

    for (const s of solveOrder) {
      const allowed = SLOT_ELIG[s.slot] || [s.slot as Position];
      const pick =
        sortedPool.find((p) => !used.has(p.asset.id) && !p.isInactive && allowed.includes(p.pos)) ||
        sortedPool.find((p) => !used.has(p.asset.id) && allowed.includes(p.pos)) ||
        null;
      if (pick) used.add(pick.asset.id);
      resultByIdx[s.idx] = { slot: s.slot, player: pick };
    }
    return { chosen: resultByIdx, used };
  };

  const baseSolved = solveLineup(basePool);
  const baseOptimalProj =
    Math.round(baseSolved.chosen.reduce((s, c) => s + (c.player?.projPts || 0), 0) * 10) / 10;
  const matchupSpread = oppProj !== null ? Math.round((baseOptimalProj - oppProj) * 10) / 10 : null;
  const recommendedStrategy: LineupStrategy =
    matchupSpread === null
      ? "balanced"
      : matchupSpread >= 10
      ? "floor"
      : matchupSpread <= -10
      ? "ceiling"
      : "balanced";

  const activeStrategy: LineupStrategy = strategy === "auto" ? recommendedStrategy : strategy;

  const evalPool =
    activeStrategy === "balanced"
      ? basePool
      : me.playersOnly
          .filter((p) => !p.onTaxi && !p.onIR)
          .map((p) =>
            evaluateSinglePlayer(
              p,
              league,
              weekly,
              activeStrategy,
              curStarterSet.has(p.id),
              schemeMatchups,
              teamEnvMap
            )
          );

  const solved = solveLineup(evalPool);
  const myOptimalProj =
    Math.round(solved.chosen.reduce((s, c) => s + (c.player?.projPts || 0), 0) * 10) / 10;

  const curEvaluated = evalPool.filter((p) => curStarterSet.has(p.asset.id));
  const myCurrentProj = Math.round(curEvaluated.reduce((s, p) => s + p.projPts, 0) * 10) / 10;

  const bench = evalPool
    .filter((p) => !solved.used.has(p.asset.id))
    .sort((a, b) => b.expertScore - a.expertScore || b.projPts - a.projPts);

  const recommendedSwaps: StartSitSwap[] = [];
  const currentlyBenchedOptStarters = solved.chosen.filter(
    (c) => c.player && !curStarterSet.has(c.player.asset.id)
  );
  const currentlyStartedBench = curEvaluated
    .filter((p) => !solved.used.has(p.asset.id))
    .sort((a, b) => a.expertScore - b.expertScore);

  const usedSitIds = new Set<string>();
  for (const c of currentlyBenchedOptStarters) {
    if (!c.player) continue;
    const allowed = SLOT_ELIG[c.slot] || [c.slot as Position];
    const sitCand =
      currentlyStartedBench.find((b) => !usedSitIds.has(b.asset.id) && allowed.includes(b.pos)) ||
      currentlyStartedBench.find((b) => !usedSitIds.has(b.asset.id)) ||
      null;
    if (sitCand) usedSitIds.add(sitCand.asset.id);
    const evEdge = Math.round((c.player.expertScore - (sitCand?.expertScore || 0)) * 10) / 10;
    const projEdge = Math.round((c.player.projPts - (sitCand?.projPts || 0)) * 10) / 10;
    const why = sitCand
      ? sitCand.isInactive
        ? `${sitCand.asset.name} is ${sitCand.injuryStatus || "inactive/bye"}; ${c.player.asset.name} earns ${c.player.projPts} expert EV (${c.player.whySummary}).`
        : `${c.player.asset.name} (${c.player.projPts} expert EV) beats ${sitCand.asset.name} (${sitCand.projPts} expert EV): ${c.player.reasons.slice(0, 3).join(", ")}.`
      : `Fill open ${c.slot} with ${c.player.asset.name} (${c.player.projPts} expert EV).`;

    recommendedSwaps.push({
      slot: c.slot,
      start: c.player,
      sit: sitCand,
      evEdge,
      projEdge,
      why,
    });
  }

  const closeBattles: StartSitBattle[] = [];
  const seenBattleKeys = new Set<string>();
  for (const b of bench.slice(0, 6)) {
    if (b.isInactive || b.projPts < 4) continue;
    const eligibleStarters = solved.chosen
      .filter((c) => c.player && (SLOT_ELIG[c.slot] || [c.slot as Position]).includes(b.pos))
      .sort((x, y) => (x.player?.expertScore || 99) - (y.player?.expertScore || 99));
    const closest = eligibleStarters[0];
    if (!closest?.player) continue;
    const diff = Math.round((closest.player.expertScore - b.expertScore) * 10) / 10;
    const bk = `${closest.player.asset.id}|${b.asset.id}`;
    if (diff <= 3.8 && !seenBattleKeys.has(bk)) {
      seenBattleKeys.add(bk);
      const edgeReasons: string[] = [];
      if ((closest.player.targetsPerG || 0) > (b.targetsPerG || 0) + 1.2) {
        edgeReasons.push(`more targets (${closest.player.targetsPerG} vs ${b.targetsPerG}/g)`);
      } else if ((closest.player.touchesPerG || 0) > (b.touchesPerG || 0) + 2.5) {
        edgeReasons.push(`heavier touch volume (${closest.player.touchesPerG} vs ${b.touchesPerG}/g)`);
      }
      if ((closest.player.snapPctLatest || 0) > (b.snapPctLatest || 0) + 10) {
        edgeReasons.push(`higher snap share (${closest.player.snapPctLatest}% vs ${b.snapPctLatest ?? "?"}%)`);
      }
      if (closest.player.dvp && (!b.dvp || closest.player.dvp.rank < b.dvp.rank)) {
        edgeReasons.push(`softer DvP (#${closest.player.dvp.rank} vs ${closest.player.opponent})`);
      }
      if ((closest.player.recentAvg || 0) > (b.recentAvg || 0) + 1) {
        edgeReasons.push(`stronger recent form (${closest.player.recentAvg} vs ${b.recentAvg ?? "—"} PPG)`);
      }
      closeBattles.push({
        slot: closest.slot,
        recommended: closest.player,
        alternative: b,
        evDiff: diff,
        why:
          edgeReasons.length > 0
            ? `Expert edge goes to ${closest.player.asset.name} (${diff.toFixed(1)} EV margin): ${edgeReasons.join(", ")}.`
            : `${closest.player.asset.name} holds a narrow ${diff.toFixed(1)}-pt EV edge over ${b.asset.name} under ${activeStrategy} strategy.`,
      });
    }
  }

  return {
    strategy: activeStrategy,
    recommendedStrategy,
    matchupSpread,
    myOptimalProj,
    myCurrentProj,
    oppName,
    oppProj,
    chosen: solved.chosen,
    bench,
    allEvaluated: [...evalPool].sort((a, b) => b.expertScore - a.expertScore),
    recommendedSwaps,
    closeBattles,
  };
}
