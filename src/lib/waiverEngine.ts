import { calcOptimalStarters, CLIFF, POS, projV } from "./dynastyEngine";
import { scoreLeagueStats } from "./startSitEngine";
import type {
  DvpTeamEntry,
  MarketEngineResult,
  NewsPayload,
  PlayerRecentWeek,
  PlayoffOddsRow,
  Position,
  SleeperLeague,
  SleeperRoster,
  TeamAsset,
  TeamData,
  WeeklyContextPayload,
} from "../types/dynasty";

export type WaiverMode = "auto" | "win-now" | "retool" | "rebuild";
export type WaiverAngle = "ALL" | "starter" | "breakout" | "handcuff" | "youth" | "injury";

export interface PositionNeedSummary {
  pos: Position;
  starterGrade: "Strong" | "Average" | "Thin";
  starterCount: number;
  depthCount: number;
  injuryOrByeCount: number;
  needScore: number; // 0..100
  note: string;
}

export interface DropCandidate {
  asset: TeamAsset;
  dropScore: number; // higher = easier drop
  projPts: number;
  recentAvg: number | null;
  snapPctLatest: number | null;
  whyDrop: string;
}

export interface WaiverCandidate {
  sid: string;
  name: string;
  pos: Position;
  team: string;
  age: number | null;
  yearsExp: number;
  injuryStatus: string | null;
  dynastyVal: number;
  yr3Val: number;
  trend30d: number;
  adds24h: number;
  projPts: number;
  recentAvg: number | null;
  lastWeekPts: number | null;
  snapPctLatest: number | null;
  snapDelta: number | null;
  targetsPerG: number;
  touchesPerG: number;
  rzLooks3w: number;
  opponent: string | null;
  dvp: DvpTeamEntry | null;
  roomRostered: number;
  handcuffToMyRb: boolean;
  waiverScore: number;
  faabPct: number;
  tierLabel: "Priority Add" | "Strong Target" | "Upside Stash" | "Streamer";
  angles: Exclude<WaiverAngle, "ALL">[];
  tags: string[];
  whySummary: string;
  recentGames: Array<PlayerRecentWeek & { leaguePts: number }>;
}

export interface WaiverMoveSuggestion {
  priority: "Free Roster Move" | "Priority Claim" | "Strong Upgrade" | "Dynasty Stash";
  moveType: string;
  addPlayer: WaiverCandidate | null;
  dropPlayer: DropCandidate | null;
  irTarget?: TeamAsset | null;
  taxiTarget?: TeamAsset | null;
  faabPct: number;
  netProjGain: number;
  netDynastyGain: number;
  headline: string;
  whySummary: string;
}

export interface WaiverLabAnalysis {
  detectedMode: Exclude<WaiverMode, "auto">;
  activeMode: Exclude<WaiverMode, "auto">;
  modeReason: string;
  needSummaries: PositionNeedSummary[];
  freeSlotAlerts: WaiverMoveSuggestion[];
  topMoves: WaiverMoveSuggestion[];
  dropCandidates: DropCandidate[];
  candidates: WaiverCandidate[];
}

const INJ_ACTIVE_FLAGS = new Set(["IR", "PUP", "OUT", "DOUBTFUL", "QUESTIONABLE"]);

export function analyzeWaivers(params: {
  me: TeamData;
  teams: TeamData[];
  rosters: SleeperRoster[];
  league: SleeperLeague;
  market: MarketEngineResult;
  weekly: WeeklyContextPayload | null;
  news: NewsPayload | null;
  playoffOdds: PlayoffOddsRow[];
  modeOverride: WaiverMode;
}): WaiverLabAnalysis {
  const { me, teams, rosters, league, market, weekly, news, playoffOdds, modeOverride } = params;

  // 1. Competitive Posture Detection
  const myOdds = playoffOdds.find((o) => o.rid === me.rid);
  const rankStart =
    [...teams].sort((a, b) => b.starterV - a.starterV).findIndex((t) => t.rid === me.rid) + 1;
  const rankY3 = [...teams].sort((a, b) => b.y3 - a.y3).findIndex((t) => t.rid === me.rid) + 1;
  const playoffPct = myOdds?.playoffPct ?? (rankStart <= Math.ceil(teams.length / 2) ? 62 : 28);
  const firstRdPicks = me.picksOnly.filter((p) => p.round === 1).length;

  let detectedMode: Exclude<WaiverMode, "auto"> = "retool";
  let modeReason = `Middle-pack roster (#${rankStart} starter strength, ${playoffPct.toFixed(0)}% playoff odds) — balance weekly ceiling with young upside.`;
  if (playoffPct >= 62 || (rankStart <= Math.max(2, Math.ceil(teams.length * 0.34)) && me.wins >= me.losses)) {
    detectedMode = "win-now";
    modeReason = `Contender profile (#${rankStart} starters, ${playoffPct.toFixed(0)}% playoff odds) — prioritize immediate points, handcuffs, and injury/bye plug-ins.`;
  } else if (
    (playoffPct <= 38 && rankStart > Math.ceil(teams.length * 0.5)) ||
    (me.wins + 2 < me.losses && rankStart > Math.ceil(teams.length * 0.5)) ||
    (firstRdPicks >= 2 && rankStart > Math.ceil(teams.length * 0.5))
  ) {
    detectedMode = "rebuild";
    modeReason = `Rebuilding posture (#${rankStart} starters, #${rankY3} 3-yr outlook, ${playoffPct.toFixed(0)}% playoff odds) — strictly prioritize <=24yo target/touch breakouts, IR stashes, and dynasty value over short-term streamers.`;
  }

  const activeMode: Exclude<WaiverMode, "auto"> = modeOverride === "auto" ? detectedMode : modeOverride;

  // 2. Positional Needs Assessment
  const opt = calcOptimalStarters(
    me.playersOnly.filter((p) => !p.onTaxi && !p.onIR),
    league.roster_positions
  );
  const starterFloorByPos = new Map<Position, number>();
  POS.forEach((p) => starterFloorByPos.set(p, 99999));
  opt.starters.forEach((s) => {
    const pos = s.player.pos as Position;
    starterFloorByPos.set(pos, Math.min(starterFloorByPos.get(pos) ?? 99999, s.player.v));
  });

  const needSummaries: PositionNeedSummary[] = POS.map((pos) => {
    const list = me.byPos[pos].filter((p) => !p.onTaxi);
    const activeHealthy = list.filter(
      (p) => !p.onIR && !INJ_ACTIVE_FLAGS.has(String(p.injury || "").toUpperCase())
    );
    const injCount = list.length - activeHealthy.length;
    const starterSlotsNeeded = (league.roster_positions || []).filter((s) => s === pos).length || (pos === "RB" || pos === "WR" ? 2 : 1);
    const minNeeded = pos === "QB" && market.fmt.numQbs === 2 ? 2 : starterSlotsNeeded;
    const avgLeaguePosVal =
      teams.reduce((s, t) => s + t.byPos[pos].slice(0, minNeeded).reduce((a, x) => a + x.v, 0), 0) /
      Math.max(1, teams.length);
    const myPosVal = list.slice(0, minNeeded).reduce((a, x) => a + x.v, 0);

    let needScore = 35;
    if (activeHealthy.length < minNeeded + 1) needScore += 30;
    if (myPosVal < avgLeaguePosVal * 0.85) needScore += 25;
    if (injCount > 0) needScore += 15;
    if (pos === "QB" && market.fmt.numQbs === 2 && activeHealthy.length < 3) needScore += 20;
    needScore = Math.min(98, Math.max(12, needScore));

    const starterGrade: PositionNeedSummary["starterGrade"] =
      needScore >= 65 ? "Thin" : needScore >= 42 ? "Average" : "Strong";
    const note =
      starterGrade === "Thin"
        ? `${activeHealthy.length} healthy vs ${minNeeded} core slots · below league median`
        : starterGrade === "Average"
        ? `${activeHealthy.length} healthy options · room for upside depth`
        : `${list.length} rostered · strong starter & depth cushion`;

    return {
      pos,
      starterGrade,
      starterCount: minNeeded,
      depthCount: list.length,
      injuryOrByeCount: injCount,
      needScore,
      note,
    };
  });
  const needByPos = new Map(needSummaries.map((n) => [n.pos, n.needScore]));

  // 3. Trending 24h adds map from live Sleeper news
  const adds24hMap = new Map<string, number>();
  (news?.adds || []).forEach((a) => adds24hMap.set(a.id, a.count || 0));

  // 4. Identify Droppable Roster Cloggers (non-IR, non-Taxi players)
  const dropCandidates: DropCandidate[] = me.playersOnly
    .filter((p) => !p.onIR && !p.onTaxi && !opt.starterIds.has(p.id))
    .map((p) => {
      const projEntry = weekly?.projections?.[p.id];
      const projPts = projEntry ? scoreLeagueStats(projEntry.stats, league, p.pos as Position) : 0;
      const recent = [...(weekly?.recentStats?.[p.id] || [])].sort((a, b) => b.week - a.week);
      const activeG = recent.filter((g) => g.ptsPpr > 0 || g.offSnaps > 0);
      const recentAvg = activeG.length
        ? Math.round(
            (activeG.reduce((s, g) => s + scoreLeagueStats(g.rawStats, league, p.pos as Position), 0) /
              activeG.length) *
              10
          ) / 10
        : null;
      const snapPctLatest = activeG[0]?.snapPct ?? null;

      let dropScore = Math.max(0, 4500 - p.v) / 45; // lower trade value = higher drop score
      if (projPts < 3.5) dropScore += 18;
      if (snapPctLatest !== null && snapPctLatest < 22) dropScore += 16;
      if (activeMode === "rebuild") {
        if ((p.age || 26) >= (CLIFF[p.pos as Position] || 29) - 1) dropScore += 18;
        if ((p.age || 26) <= 23 && p.v >= 700) dropScore -= 25; // Protect young upside stashes on rebuilders
      }
      if ((p.age || 25) >= 29 && p.v < 1500) dropScore += 12;

      const dropReasons: string[] = [];
      if (p.v < 1200) dropReasons.push(`low dynasty value (${p.v.toLocaleString()})`);
      if (snapPctLatest !== null && snapPctLatest < 25) dropReasons.push(`only ${snapPctLatest}% snaps`);
      if (projPts < 4) dropReasons.push(`${projPts} proj pts`);
      if (recentAvg !== null && recentAvg < 4.5) dropReasons.push(`${recentAvg} L${activeG.length}W PPG`);
      if (dropReasons.length === 0) dropReasons.push(`lowest bench value (${p.v.toLocaleString()})`);

      return {
        asset: p,
        dropScore: Math.round(dropScore),
        projPts,
        recentAvg,
        snapPctLatest,
        whyDrop: dropReasons.join(" · "),
      };
    })
    .sort((a, b) => b.dropScore - a.dropScore)
    .slice(0, 8);

  // 5. Team-room context for handcuffs & opportunity
  const rosteredSet = new Set(
    rosters.flatMap((r) => [...(r.players || []), ...(r.taxi || []), ...(r.reserve || [])])
  );
  const myRbTeams = new Set<string>();
  me.playersOnly.forEach((p) => {
    if (p.pos === "RB" && p.team && (p.v >= 2000 || market.pmap[p.id]?.depth_chart_order === 1)) {
      myRbTeams.add(p.team);
    }
  });
  const roomMap = new Map<string, { rosteredCount: number; injuredCount: number; fragileStarter: boolean }>();
  teams.forEach((t) => {
    t.playersOnly.forEach((p) => {
      if (!p.team || p.team === "FA" || !POS.includes(p.pos as Position)) return;
      const key = `${p.team}_${p.pos}`;
      const cur = roomMap.get(key) || { rosteredCount: 0, injuredCount: 0, fragileStarter: false };
      cur.rosteredCount += 1;
      const inj = String(p.injury || market.pmap[p.id]?.injury_status || "").toUpperCase();
      if (INJ_ACTIVE_FLAGS.has(inj)) cur.injuredCount += 1;
      const cliff = CLIFF[p.pos as Position] || 30;
      if (INJ_ACTIVE_FLAGS.has(inj) || (p.age && p.age >= cliff - (p.pos === "QB" ? 0 : 1))) {
        cur.fragileStarter = true;
      }
      roomMap.set(key, cur);
    });
  });

  // 6. Score EVERY unrostered offensive free agent
  const candidates: WaiverCandidate[] = [];
  for (const [sid, sp] of Object.entries(market.pmap)) {
    if (rosteredSet.has(sid) || !POS.includes(sp.position as Position)) continue;
    const pos = sp.position as Position;
    const m = market.bySid.get(sid);
    const dynastyVal = m?.v || 0;
    const trend30d = m?.trend || 0;
    const adds24h = adds24hMap.get(sid) || m?.adds48h || 0;
    const age = sp.age ? Math.floor(sp.age) : null;
    const yearsExp = sp.years_exp ?? 99;
    const team = sp.team || "FA";
    const yr3Val = projV({ pos, age: age ?? 26, v: dynastyVal }, 3);

    const projEntry = weekly?.projections?.[sid];
    const projPts = projEntry ? scoreLeagueStats(projEntry.stats, league, pos) : 0;
    const opponent = projEntry?.opponent || null;
    const dvp = opponent && weekly?.dvp?.[opponent]?.[pos] ? weekly.dvp[opponent][pos] : null;
    const injuryStatus = projEntry?.injuryStatus || sp.injury_status || null;

    const rawRecent = [...(weekly?.recentStats?.[sid] || [])].sort((a, b) => b.week - a.week);
    const recentGames = rawRecent.map((g) => ({
      ...g,
      leaguePts:
        Object.keys(g.rawStats || {}).length > 0
          ? scoreLeagueStats(g.rawStats, league, pos)
          : Math.round(g.ptsPpr * 10) / 10,
    }));
    const activeG = recentGames.filter((g) => g.leaguePts > 0 || g.offSnaps > 0);
    const gCount = Math.max(1, activeG.length);
    const recentAvg = activeG.length
      ? Math.round((activeG.reduce((s, g) => s + g.leaguePts, 0) / activeG.length) * 10) / 10
      : null;
    const lastWeekPts = activeG[0]?.leaguePts ?? null;

    const snapGames = activeG.filter((g) => g.snapPct !== null);
    const snapPctLatest = snapGames[0]?.snapPct ?? null;
    const priorSnapAvg =
      snapGames.length >= 2
        ? snapGames.slice(1).reduce((s, g) => s + (g.snapPct || 0), 0) / (snapGames.length - 1)
        : null;
    const snapDelta =
      snapPctLatest !== null && priorSnapAvg !== null
        ? Math.round((snapPctLatest - priorSnapAvg) * 10) / 10
        : null;

    const targetsPerG = activeG.length
      ? Math.round((activeG.reduce((s, g) => s + g.targets, 0) / gCount) * 10) / 10
      : 0;
    const touchesPerG = activeG.length
      ? Math.round((activeG.reduce((s, g) => s + g.rushAtt + g.receptions, 0) / gCount) * 10) / 10
      : 0;
    const rzLooks3w = activeG.reduce((s, g) => s + g.rzTargets + g.rzRushAtt, 0);

    const room =
      team !== "FA"
        ? roomMap.get(`${team}_${pos}`) || { rosteredCount: 0, injuredCount: 0, fragileStarter: false }
        : { rosteredCount: 0, injuredCount: 0, fragileStarter: false };
    const handcuffToMyRb = pos === "RB" && team !== "FA" && myRbTeams.has(team) && (sp.depth_chart_order === 2 || room.rosteredCount >= 1);

    // Filter out total non-factors quickly
    if (dynastyVal < 250 && projPts < 3.5 && (recentAvg || 0) < 4 && adds24h < 50 && !handcuffToMyRb) {
      continue;
    }

    const tags: string[] = [];
    const angles = new Set<Exclude<WaiverAngle, "ALL">>();

    // Require real ball-handling/target volume so blocking TE2s or decoy WRs with high snaps never score as breakouts
    const passAttPerG = activeG.length
      ? activeG.reduce((s, g) => s + Number(g.rawStats?.pass_att || 0), 0) / gCount
      : 0;
    const latestTargets = activeG[0]?.targets || 0;
    const latestTouches = (activeG[0]?.rushAtt || 0) + (activeG[0]?.receptions || 0);
    const hasRealBallVolume =
      pos === "QB"
        ? passAttPerG >= 15 || projPts >= 10
        : pos === "RB"
        ? touchesPerG >= 5.5 || latestTouches >= 7 || rzLooks3w >= 2 || handcuffToMyRb
        : targetsPerG >= 3.2 || latestTargets >= 4 || rzLooks3w >= 2;

    // Composite expert waiver score (0..100+ scale)
    const needMult = 0.88 + ((needByPos.get(pos) || 40) / 100) * 0.28;
    const valPts = Math.min(44, dynastyVal / 90);
    const projScore =
      activeMode === "win-now"
        ? projPts * 2.45
        : activeMode === "rebuild"
        ? projPts * 0.25
        : projPts * 1.6;
    const usageScore =
      (hasRealBallVolume && snapPctLatest ? Math.min(16, snapPctLatest * 0.2) : 0) +
      (hasRealBallVolume && snapDelta && snapDelta >= 10 ? Math.min(14, snapDelta * 0.45) : 0) +
      targetsPerG * 1.6 +
      touchesPerG * 0.85 +
      rzLooks3w * 1.7;
    const trendScore = Math.min(14, adds24h / 180) + (trend30d > 100 ? Math.min(10, trend30d / 120) : 0);

    let modeBonus = 0;
    if (age !== null && age <= 24) {
      modeBonus += activeMode === "rebuild" ? (hasRealBallVolume || dynastyVal >= 900 ? 18 : 9) : 7;
      tags.push(`Age ${age}`);
      angles.add("youth");
    }
    if (yearsExp <= 1 && (snapPctLatest || 0) >= 35 && hasRealBallVolume) {
      modeBonus += activeMode === "rebuild" ? 12 : 6;
      tags.push(`Yr ${yearsExp} Role`);
      angles.add("youth");
      angles.add("breakout");
    }
    if (hasRealBallVolume && snapDelta !== null && snapDelta >= 12) {
      tags.push(`Snaps +${snapDelta}%`);
      angles.add("breakout");
    } else if (hasRealBallVolume && snapPctLatest !== null && snapPctLatest >= 55) {
      tags.push(`${snapPctLatest}% Snaps`);
      angles.add("breakout");
    }
    if (rzLooks3w >= 3) {
      tags.push(`${rzLooks3w} RZ Looks`);
      angles.add("breakout");
    }
    if (projPts >= 8.5 && activeMode !== "rebuild") {
      tags.push(`${projPts} Proj`);
      angles.add("starter");
    }
    if (handcuffToMyRb) {
      modeBonus += activeMode === "win-now" ? 18 : age !== null && age <= 25 ? 10 : 3;
      tags.push("Your RB Handcuff");
      angles.add("handcuff");
    } else if (pos === "RB" && (sp.depth_chart_order === 2 || room.fragileStarter)) {
      modeBonus += activeMode === "rebuild" && age !== null && age >= 26 ? 1 : 9;
      tags.push(room.injuredCount > 0 ? "Injured Backfield Opp" : "RB2 Handcuff");
      angles.add("handcuff");
    }
    const injUp = String(injuryStatus || "").toUpperCase();
    if (injUp === "IR" || injUp === "PUP") {
      modeBonus += activeMode === "rebuild" ? (dynastyVal >= 900 || (age !== null && age <= 24) ? 15 : 2) : 6;
      tags.push(`${injUp} Stash`);
      angles.add("injury");
    }
    if (adds24h >= 500) {
      tags.push(`+${adds24h.toLocaleString()} Adds`);
    }
    if (pos === "QB" && market.fmt.numQbs === 2 && projPts >= 10) {
      modeBonus += activeMode === "rebuild" && age !== null && age >= 28 ? 2 : 14;
      tags.push("SFLEX QB Start");
      angles.add("starter");
    }

    // Rebuilders strictly avoid low-upside older backup TEs, older depth RBs, and short-term vet plugs
    if (activeMode === "rebuild") {
      if (age !== null && age >= 26 && dynastyVal < 1800) {
        modeBonus -= 28;
      } else if (pos === "TE" && (age === null || age >= 25) && dynastyVal < 1500) {
        modeBonus -= 25;
      } else if (!hasRealBallVolume && dynastyVal < 1100 && injUp !== "IR" && injUp !== "PUP") {
        modeBonus -= 16;
      }
    }

    const waiverScore = Math.max(
      0,
      Math.round((valPts + projScore + usageScore + trendScore + modeBonus) * needMult * 10) / 10
    );

    // Realistic FAAB % recommendation
    const rawFaab =
      waiverScore >= 78
        ? 25 + Math.min(15, Math.round((waiverScore - 78) * 0.6))
        : waiverScore >= 58
        ? 12 + Math.round((waiverScore - 58) * 0.6)
        : waiverScore >= 40
        ? 4 + Math.round((waiverScore - 40) * 0.4)
        : 1;
    const faabPct = Math.min(45, Math.max(0, rawFaab));

    const tierLabel: WaiverCandidate["tierLabel"] =
      waiverScore >= 72
        ? "Priority Add"
        : waiverScore >= 54
        ? "Strong Target"
        : angles.has("youth") || angles.has("injury") || angles.has("handcuff")
        ? "Upside Stash"
        : "Streamer";

    const whyParts: string[] = [];
    if (snapPctLatest !== null) {
      whyParts.push(
        `Played ${snapPctLatest}% of offensive snaps last week${
          snapDelta !== null && Math.abs(snapDelta) >= 8 ? ` (${snapDelta > 0 ? "+" : ""}${snapDelta}% vs prior weeks)` : ""
        }`
      );
    }
    if (pos === "RB" && touchesPerG > 0) {
      whyParts.push(`averaging ${touchesPerG} touches/g${rzLooks3w > 0 ? ` and ${rzLooks3w} red-zone looks` : ""}`);
    } else if ((pos === "WR" || pos === "TE") && targetsPerG > 0) {
      whyParts.push(`drawing ${targetsPerG} targets/g${rzLooks3w > 0 ? ` (${rzLooks3w} RZ)` : ""}`);
    } else if (pos === "QB" && projPts >= 9) {
      whyParts.push(`projects for ${projPts} pts in a ${market.fmt.numQbs === 2 ? "Superflex" : "1QB"} format`);
    }
    if (projPts >= 7 && opponent) {
      whyParts.push(
        `Week ${weekly?.week || ""} proj ${projPts} pts vs ${opponent}${dvp ? ` (#${dvp.rank} DvP)` : ""}`
      );
    }
    if (handcuffToMyRb) {
      whyParts.push(`directly insures your ${team} RB room`);
    } else if (room.injuredCount > 0 || room.fragileStarter) {
      whyParts.push(`${team} ${pos} room has injury/age-cliff fragility`);
    }
    if (age !== null && age <= 24 && dynastyVal >= 1200) {
      whyParts.push(`still ${age}yo with ${dynastyVal.toLocaleString()} dynasty value`);
    }
    if (whyParts.length === 0) {
      whyParts.push(`Dynasty value ${dynastyVal.toLocaleString()} with +${adds24h.toLocaleString()} 24h Sleeper adds`);
    }

    candidates.push({
      sid,
      name: sp.full_name,
      pos,
      team,
      age,
      yearsExp,
      injuryStatus,
      dynastyVal,
      yr3Val,
      trend30d,
      adds24h,
      projPts,
      recentAvg,
      lastWeekPts,
      snapPctLatest,
      snapDelta,
      targetsPerG,
      touchesPerG,
      rzLooks3w,
      opponent,
      dvp,
      roomRostered: room.rosteredCount,
      handcuffToMyRb,
      waiverScore,
      faabPct,
      tierLabel,
      angles: Array.from(angles),
      tags,
      whySummary: `${whyParts.join("; ")}.`,
      recentGames,
    });
  }

  candidates.sort((a, b) => b.waiverScore - a.waiverScore);

  // 7. Free Roster Optimization Alerts (Open IR / Taxi slots)
  const freeSlotAlerts: WaiverMoveSuggestion[] = [];
  const irUsed = me.playersOnly.filter((p) => p.onIR).length;
  const irCap = league.settings?.reserve_slots || 0;
  const healthyIrTarget = me.playersOnly.find(
    (p) => !p.onIR && !p.onTaxi && ["IR", "PUP", "OUT"].includes(String(p.injury || "").toUpperCase())
  );
  const topWaiver = candidates[0] || null;

  if (irCap > irUsed && healthyIrTarget && topWaiver) {
    freeSlotAlerts.push({
      priority: "Free Roster Move",
      moveType: "IR Slot Optimization",
      addPlayer: topWaiver,
      dropPlayer: null,
      irTarget: healthyIrTarget,
      faabPct: topWaiver.faabPct,
      netProjGain: topWaiver.projPts,
      netDynastyGain: topWaiver.dynastyVal,
      headline: `Move ${healthyIrTarget.name} to IR → Add ${topWaiver.name}`,
      whySummary: `You have an open IR slot (${irUsed}/${irCap} used) and ${healthyIrTarget.name} carries a ${healthyIrTarget.injury} tag. Sliding them to IR lets you add ${topWaiver.name} (${topWaiver.whySummary}) without cutting anyone.`,
    });
  }

  const taxiUsed = me.playersOnly.filter((p) => p.onTaxi).length;
  const taxiCap = league.settings?.taxi_slots || 0;
  const taxiMaxYrs = league.settings?.taxi_years ?? 2;
  const taxiCand = me.playersOnly.find(
    (p) => !p.onTaxi && !p.onIR && (p.yearsExp ?? 99) <= taxiMaxYrs && !opt.starterIds.has(p.id)
  );
  if (taxiCap > taxiUsed && taxiCand) {
    freeSlotAlerts.push({
      priority: "Free Roster Move",
      moveType: "Taxi Stash Space",
      addPlayer: candidates[0] || null,
      dropPlayer: null,
      taxiTarget: taxiCand,
      faabPct: candidates[0]?.faabPct || 5,
      netProjGain: candidates[0]?.projPts || 0,
      netDynastyGain: candidates[0]?.dynastyVal || 0,
      headline: `Check Taxi Eligibility: ${taxiCand.name} (${taxiUsed}/${taxiCap} Taxi used)`,
      whySummary: `If your league permits in-season taxi moves, stashing ${taxiCand.name} (Yr ${taxiCand.yearsExp ?? "?"}) frees an active bench spot for waiver upgrades.`,
    });
  }

  // 8. Top Concrete Add + Drop Move Suggestions
  const topMoves: WaiverMoveSuggestion[] = [];
  const usedDropIds = new Set<string>();
  const pickedAddIds = new Set<string>();

  // First try to pick diverse high-value moves (best overall, best positional need fit, best handcuff/breakout)
  const sortedForMoves = [...candidates].slice(0, 24);
  for (const add of sortedForMoves) {
    if (topMoves.length >= 5) break;
    if (pickedAddIds.has(add.sid)) continue;

    // On rebuilders, skip older/low-upside backup additions completely
    if (activeMode === "rebuild") {
      const youngOrValuable = (add.age !== null && add.age <= 24) || add.dynastyVal >= 1200;
      if (!youngOrValuable) continue;
      if (add.pos === "TE" && add.targetsPerG < 3.5 && add.dynastyVal < 1500) continue;
    }

    // Pick best droppable player whose value & weekly utility are clearly inferior
    const drop =
      dropCandidates.find((d) => {
        if (usedDropIds.has(d.asset.id)) return false;
        const valDiff = add.dynastyVal - d.asset.v;
        if (activeMode === "rebuild") {
          // Never drop higher dynasty value or young stash for marginal add
          if (d.asset.age && d.asset.age <= 24 && valDiff < 250) return false;
          return valDiff >= 150 || (add.age !== null && add.age <= 24 && add.targetsPerG >= 4 && valDiff >= -50);
        }
        return add.waiverScore >= 52 || valDiff > 150 || add.projPts > d.projPts + 3.5;
      }) || null;

    if (!drop && topMoves.length >= 2) continue;
    if (!drop && activeMode === "rebuild" && add.dynastyVal < 1200) continue;

    pickedAddIds.add(add.sid);
    if (drop) usedDropIds.add(drop.asset.id);

    const netProjGain = Math.round((add.projPts - (drop?.projPts || 0)) * 10) / 10;
    const netDynastyGain = add.dynastyVal - (drop?.asset.v || 0);

    const moveType = add.handcuffToMyRb
      ? "Handcuff Insurance"
      : add.snapDelta && add.snapDelta >= 12
      ? "Snap Breakout Claim"
      : add.projPts >= 10
      ? "Immediate Starter Upgrade"
      : add.age && add.age <= 24
      ? "Dynasty Youth Stash"
      : "Depth / Upside Add";

    const priority: WaiverMoveSuggestion["priority"] =
      add.waiverScore >= 72
        ? "Priority Claim"
        : add.waiverScore >= 54
        ? "Strong Upgrade"
        : "Dynasty Stash";

    const headline = drop
      ? `Add ${add.name} (${add.pos}) · Drop ${drop.asset.name}`
      : `Add ${add.name} (${add.pos})`;

    const dropNote = drop
      ? ` ${drop.asset.name} is expendable (${drop.whyDrop}), netting ${netProjGain >= 0 ? "+" : ""}${netProjGain} proj pts and ${netDynastyGain >= 0 ? "+" : ""}${netDynastyGain.toLocaleString()} dynasty value.`
      : "";

    topMoves.push({
      priority,
      moveType,
      addPlayer: add,
      dropPlayer: drop,
      faabPct: add.faabPct,
      netProjGain,
      netDynastyGain,
      headline,
      whySummary: `${add.whySummary}${dropNote}`,
    });
  }

  return {
    detectedMode,
    activeMode,
    modeReason,
    needSummaries,
    freeSlotAlerts,
    topMoves,
    dropCandidates,
    candidates: candidates.slice(0, 60),
  };
}
