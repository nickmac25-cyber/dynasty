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
  projPts: number;
  floorPts: number;
  ceilingPts: number;
  expertScore: number;
  recentAvg: number | null;
  lastWeekPts: number | null;
  snapPctLatest: number | null;
  snapDelta: number | null;
  targetsPerG: number;
  touchesPerG: number;
  rzLooks3w: number;
  passAttPerG: number;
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

export function evaluateSinglePlayer(
  asset: TeamAsset,
  league: SleeperLeague | null,
  weekly: WeeklyContextPayload | null,
  strategy: LineupStrategy,
  currentlyStarted: boolean,
  schemeMatchups?: Record<string, unknown> | null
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

  let rawProj = projEntry ? scoreLeagueStats(projEntry.stats, league, pos) : 0;
  if (!projEntry && !isByeOrFa && !isInactive) {
    // Only if Sleeper has no projection array yet (e.g. deep offseason), estimate lightly from recent/value
    rawProj =
      recentGames.length > 0
        ? Math.round((recentGames.reduce((s, g) => s + g.leaguePts, 0) / recentGames.length) * 10) / 10
        : Math.round((asset.v / 620) * 10) / 10;
  }

  if (isInactive || isByeOrFa) {
    rawProj = 0;
  } else if (injUpper === "DOUBTFUL") {
    rawProj = Math.round(rawProj * 0.25 * 10) / 10;
  }

  const activeGames = recentGames.filter((g) => g.leaguePts > 0 || (g.offSnaps || 0) > 0);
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
  const rzLooks3w = activeGames.reduce((s, g) => s + g.rzTargets + g.rzRushAtt, 0);
  const passAttPerG = activeGames.length
    ? Math.round((activeGames.reduce((s, g) => s + g.passAtt, 0) / gCount) * 10) / 10
    : 0;

  const dvp = opponent && weekly?.dvp?.[opponent]?.[pos] ? weekly.dvp[opponent][pos] : null;
  let matchupLabel: EvaluatedPlayer["matchupLabel"] = "Neutral";
  let matchupAdj = 0;

  if (!opponent || isByeOrFa) {
    matchupLabel = "Bye / N/A";
  } else if (dvp && dvp.games >= 1) {
    if (dvp.rank <= 7) {
      matchupLabel = "Smash";
      matchupAdj = 1.1;
    } else if (dvp.rank <= 13) {
      matchupLabel = "Favorable";
      matchupAdj = 0.55;
    } else if (dvp.rank >= 26) {
      matchupLabel = "Tough";
      matchupAdj = -0.95;
    } else if (dvp.rank >= 20) {
      matchupLabel = "Neutral";
      matchupAdj = -0.35;
    }
  }

  // Optional user-loaded matchups.json scheme adjustment if keyed by team or player name
  if (schemeMatchups && opponent) {
    const teamRow =
      (schemeMatchups[teamCode] as Record<string, unknown> | undefined) ||
      (schemeMatchups[opponent] as Record<string, unknown> | undefined);
    const grade = Number(teamRow?.edge || teamRow?.boost || 0);
    if (Number.isFinite(grade) && grade !== 0) {
      matchupAdj += Math.max(-1, Math.min(1, grade * 0.4));
    }
  }

  // Volatility / Floor & Ceiling bands
  const recentVals = activeGames.map((g) => g.leaguePts);
  const meanRecent = recentVals.length
    ? recentVals.reduce((s, x) => s + x, 0) / recentVals.length
    : rawProj;
  const empiricalStd =
    recentVals.length >= 2
      ? Math.sqrt(recentVals.reduce((s, x) => s + Math.pow(x - meanRecent, 2), 0) / recentVals.length)
      : pos === "QB"
      ? rawProj * 0.24
      : pos === "RB"
      ? rawProj * 0.34
      : pos === "TE"
      ? rawProj * 0.44
      : rawProj * 0.38;

  const clampedSpread = Math.max(rawProj * 0.18, Math.min(rawProj * 0.62, empiricalStd));
  const injFloorPenalty = injUpper === "QUESTIONABLE" ? 0.78 : injUpper === "DOUBTFUL" ? 0.25 : 1.0;
  const floorPts =
    rawProj <= 0 ? 0 : Math.round(Math.max(0, (rawProj - clampedSpread * 0.78) * injFloorPenalty) * 10) / 10;
  const ceilingPts =
    rawProj <= 0 ? 0 : Math.round((rawProj + clampedSpread * 1.15 + Math.max(0, matchupAdj) * 1.2) * 10) / 10;

  // Recent form & role momentum blend
  const formDelta = recentAvg !== null && rawProj > 0 ? Math.max(-2.2, Math.min(2.2, (recentAvg - rawProj) * 0.24)) : 0;
  const roleStabilityBonus =
    snapPctLatest !== null
      ? snapPctLatest >= 75
        ? 0.45
        : snapPctLatest >= 55
        ? 0.15
        : snapPctLatest < 35
        ? -0.45
        : 0
      : 0;
  const rzBonus = rzLooks3w >= 5 ? 0.45 : rzLooks3w >= 2 ? 0.2 : 0;
  const qPenalty = injUpper === "QUESTIONABLE" ? -0.8 : injUpper === "DOUBTFUL" ? -3.0 : 0;

  let expertScore = 0;
  if (rawProj > 0) {
    if (strategy === "ceiling") {
      expertScore =
        rawProj * 0.52 +
        ceilingPts * 0.36 +
        matchupAdj * 1.25 +
        formDelta * 0.8 +
        rzBonus +
        qPenalty * 0.6;
    } else if (strategy === "floor") {
      expertScore =
        rawProj * 0.54 +
        floorPts * 0.38 +
        roleStabilityBonus * 1.6 +
        matchupAdj * 0.7 +
        formDelta * 0.6 +
        qPenalty * 1.4;
    } else {
      expertScore =
        rawProj * 0.78 +
        (recentAvg !== null ? recentAvg * 0.14 : rawProj * 0.14) +
        matchupAdj +
        formDelta * 0.4 +
        roleStabilityBonus +
        rzBonus +
        qPenalty;
    }
    expertScore = Math.round(Math.max(0, expertScore) * 10) / 10;
  }

  let confidence: EvaluatedPlayer["confidence"] = "Flex Call";
  if (isInactive || isByeOrFa || rawProj <= 0) confidence = "Sit / Inactive";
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
        `Injury tag: ${injRaw}${projEntry?.injuryBodyPart ? ` (${projEntry.injuryBodyPart})` : ""} widens downside risk`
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
        `${passAttPerG} pass att/g${touchesPerG > 1 ? ` + ${Math.round(touchesPerG * 10) / 10} rush/g` : ""}`
      );
    } else if (pos === "RB" && touchesPerG > 0) {
      reasons.push(
        `${touchesPerG} touches/g${targetsPerG >= 2 ? ` (${targetsPerG} tgt/g)` : ""}${rzLooks3w > 0 ? ` · ${rzLooks3w} RZ looks` : ""}`
      );
    } else if ((pos === "WR" || pos === "TE") && targetsPerG > 0) {
      reasons.push(
        `${targetsPerG} targets/g${rzLooks3w > 0 ? ` · ${rzLooks3w} RZ targets` : ""}`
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
    if (pos === "TE" && (league?.scoring_settings?.bonus_rec_te || 0) > 0) {
      reasons.push(`+${league?.scoring_settings?.bonus_rec_te} TEP reception boost`);
    }
    if (pos === "QB" && (league?.scoring_settings?.pass_td || 4) >= 6) {
      reasons.push("6-pt pass TD scoring boost");
    }
  }

  return {
    asset,
    pos,
    projPts: rawProj,
    floorPts,
    ceilingPts,
    expertScore,
    recentAvg,
    lastWeekPts,
    snapPctLatest,
    snapDelta,
    targetsPerG,
    touchesPerG,
    rzLooks3w,
    passAttPerG,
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

  const curStarterSet = new Set(me.raw.starters || []);
  const slots = (league.roster_positions || []).filter((s) => Boolean(SLOT_ELIG[s]));
  const displaySlots = slots.length
    ? slots
    : ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "FLEX", "SUPER_FLEX"];

  // Compute opponent projection from current Sleeper matchup week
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
        const evaluatedOpp = (oppStartAssets.length ? oppStartAssets : oppTeam.playersOnly.slice(0, displaySlots.length)).map(
          (p) => evaluateSinglePlayer(p, league, weekly, "balanced", true, schemeMatchups)
        );
        oppProj = Math.round(evaluatedOpp.reduce((s, e) => s + e.projPts, 0) * 10) / 10;
      }
    }
  }

  // First pass in balanced mode to gauge optimal projection vs opponent for auto strategy
  const basePool = me.playersOnly
    .filter((p) => !p.onTaxi && !p.onIR)
    .map((p) => evaluateSinglePlayer(p, league, weekly, "balanced", curStarterSet.has(p.id), schemeMatchups));

  const solveLineup = (pool: EvaluatedPlayer[]) => {
    const indexedSlots = displaySlots.map((slot, idx) => ({
      slot,
      idx,
      eligCount: (SLOT_ELIG[slot] || [slot]).length,
    }));
    // Tightest-constraint-first (QB/RB/WR/TE before REC_FLEX/WRRB_FLEX before FLEX before SUPER_FLEX)
    const solveOrder = [...indexedSlots].sort((a, b) => a.eligCount - b.eligCount || a.idx - b.idx);
    const sortedPool = [...pool].sort((a, b) => b.expertScore - a.expertScore || b.projPts - a.projPts);
    const used = new Set<string>();
    const resultByIdx = new Array<{ slot: string; player: EvaluatedPlayer | null }>(displaySlots.length);

    for (const s of solveOrder) {
      const allowed = SLOT_ELIG[s.slot] || [s.slot as Position];
      const pick =
        sortedPool.find(
          (p) => !used.has(p.asset.id) && !p.isInactive && allowed.includes(p.pos)
        ) ||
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
            evaluateSinglePlayer(p, league, weekly, activeStrategy, curStarterSet.has(p.id), schemeMatchups)
          );

  const solved = solveLineup(evalPool);
  const myOptimalProj =
    Math.round(solved.chosen.reduce((s, c) => s + (c.player?.projPts || 0), 0) * 10) / 10;

  const curEvaluated = evalPool.filter((p) => curStarterSet.has(p.asset.id));
  const myCurrentProj =
    Math.round(curEvaluated.reduce((s, p) => s + p.projPts, 0) * 10) / 10;

  const bench = evalPool
    .filter((p) => !solved.used.has(p.asset.id))
    .sort((a, b) => b.expertScore - a.expertScore || b.projPts - a.projPts);

  // Identify recommended swaps vs user's current Sleeper starters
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
        ? `${sitCand.asset.name} is ${sitCand.injuryStatus || "inactive/bye"}; ${c.player.asset.name} projects for ${c.player.projPts} pts (${c.player.whySummary}).`
        : `${c.player.asset.name} (${c.player.projPts} proj, ${c.player.expertScore} EV) outscores ${sitCand.asset.name} (${sitCand.projPts} proj, ${sitCand.expertScore} EV): ${c.player.reasons.slice(0, 3).join(", ")}.`
      : `Fill open ${c.slot} with ${c.player.asset.name} (${c.player.projPts} proj pts).`;

    recommendedSwaps.push({
      slot: c.slot,
      start: c.player,
      sit: sitCand,
      evEdge,
      projEdge,
      why,
    });
  }

  // Close Start/Sit battles (top bench challengers within 3.5 EV pts of an active starter)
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
      if (closest.player.projPts > b.projPts + 0.5) {
        edgeReasons.push(`+${(closest.player.projPts - b.projPts).toFixed(1)} proj pts`);
      }
      if ((closest.player.snapPctLatest || 0) > (b.snapPctLatest || 0) + 10) {
        edgeReasons.push(`higher snap share (${closest.player.snapPctLatest}% vs ${b.snapPctLatest ?? "?"}%)`);
      }
      if (closest.player.dvp && (!b.dvp || closest.player.dvp.rank < b.dvp.rank)) {
        edgeReasons.push(`softer DvP (#${closest.player.dvp.rank} vs ${closest.player.opponent})`);
      }
      if ((closest.player.recentAvg || 0) > (b.recentAvg || 0) + 1) {
        edgeReasons.push(`better recent form (${closest.player.recentAvg} vs ${b.recentAvg ?? "—"} PPG)`);
      }
      closeBattles.push({
        slot: closest.slot,
        recommended: closest.player,
        alternative: b,
        evDiff: diff,
        why:
          edgeReasons.length > 0
            ? `Edge goes to ${closest.player.asset.name} (${diff.toFixed(1)} EV margin): ${edgeReasons.join(", ")}.`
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
