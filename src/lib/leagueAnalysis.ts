import { POS } from "./dynastyEngine";
import type { PersistedPosture } from "./persistence";
import type {
  PlayoffOddsRow,
  Position,
  SleeperLeague,
  TeamData,
} from "../types/dynasty";

export type PostureMode = "win-now" | "retool" | "rebuild";

export type TeamArchetype =
  | "Dynasty Juggernaut"
  | "Win-Now Contender"
  | "Young Rebuilder"
  | "Retooling"
  | "Aging Pretender";

export interface TeamPostureProfile {
  detectedMode: PostureMode;
  activeMode: PostureMode;
  modeReason: string;
  archetype: TeamArchetype;
  archetypeClass: string;
  starterRank: number;
  totalRank: number;
  y3Rank: number;
  playoffPct: number;
  firstRdPicks: number;
}

const ARCHETYPE_COLORS: Record<TeamArchetype, string> = {
  "Dynasty Juggernaut": "text-emerald-400",
  "Win-Now Contender": "text-amber-400",
  "Young Rebuilder": "text-sky-400",
  Retooling: "text-indigo-400",
  "Aging Pretender": "text-rose-400",
};

export function evaluateTeamPosture(
  team: TeamData,
  teams: TeamData[],
  playoffOdds: PlayoffOddsRow[],
  override: PersistedPosture = "auto"
): TeamPostureProfile {
  const safeTeams = teams.length ? teams : [team];
  const byStart = [...safeTeams].sort((a, b) => b.starterV - a.starterV);
  const byTotal = [...safeTeams].sort((a, b) => b.totalV - a.totalV);
  const byY3 = [...safeTeams].sort((a, b) => b.y3 - a.y3);

  const starterRank = Math.max(1, byStart.findIndex((t) => t.rid === team.rid) + 1);
  const totalRank = Math.max(1, byTotal.findIndex((t) => t.rid === team.rid) + 1);
  const y3Rank = Math.max(1, byY3.findIndex((t) => t.rid === team.rid) + 1);

  const medStart = byStart[Math.floor(byStart.length / 2)]?.starterV || 1;
  const myOdds = playoffOdds.find((o) => o.rid === team.rid);
  const playoffPct = myOdds?.playoffPct ?? (starterRank <= Math.ceil(safeTeams.length / 2) ? 62 : 28);
  const firstRdPicks = team.picksOnly.filter((p) => p.round === 1).length;

  let detectedMode: PostureMode = "retool";
  let modeReason = `Middle-pack roster (#${starterRank} starters, ${playoffPct.toFixed(
    0
  )}% playoff odds) — balance weekly ceiling with young upside.`;

  if (
    playoffPct >= 62 ||
    (starterRank <= Math.max(2, Math.ceil(safeTeams.length * 0.34)) && team.wins >= team.losses)
  ) {
    detectedMode = "win-now";
    modeReason = `Contender profile (#${starterRank} starters, ${playoffPct.toFixed(
      0
    )}% playoff odds) — prioritize immediate points, handcuffs, and injury/bye plug-ins.`;
  } else if (
    (playoffPct <= 38 && starterRank > Math.ceil(safeTeams.length * 0.5)) ||
    (team.wins + 2 < team.losses && starterRank > Math.ceil(safeTeams.length * 0.5)) ||
    (firstRdPicks >= 2 && starterRank > Math.ceil(safeTeams.length * 0.5))
  ) {
    detectedMode = "rebuild";
    modeReason = `Rebuilding posture (#${starterRank} starters, #${y3Rank} 3-yr outlook, ${playoffPct.toFixed(
      0
    )}% playoff odds) — strictly prioritize <=24yo target/touch breakouts, IR stashes, and draft capital.`;
  }

  const activeMode: PostureMode = override !== "auto" ? override : detectedMode;
  if (override !== "auto" && override !== detectedMode) {
    modeReason = `Manual ${override.toUpperCase()} posture active (auto-detected ${detectedMode}: #${starterRank} starters, ${playoffPct.toFixed(
      0
    )}% playoff odds).`;
  }

  const isContenderTier = team.starterV >= medStart;
  const isYoung = team.wAge < 26.2;

  let archetype: TeamArchetype;
  if (starterRank <= Math.max(2, Math.floor(safeTeams.length / 3)) && isYoung) {
    archetype = "Dynasty Juggernaut";
  } else if (detectedMode === "win-now" || isContenderTier) {
    archetype = "Win-Now Contender";
  } else if (isYoung) {
    archetype = "Young Rebuilder";
  } else if (detectedMode === "retool") {
    archetype = "Retooling";
  } else {
    archetype = "Aging Pretender";
  }

  return {
    detectedMode,
    activeMode,
    modeReason,
    archetype,
    archetypeClass: ARCHETYPE_COLORS[archetype],
    starterRank,
    totalRank,
    y3Rank,
    playoffPct,
    firstRdPicks,
  };
}

export interface PositionalRoomMetric {
  pos: Position;
  top2Score: number;
  top3Score: number;
  leagueMedianTop2: number;
  leagueAvgTop3: number;
  leagueMaxTop3: number;
  ratioToMedian: number;
  tag: "SURPLUS" | "NEED" | "NEUTRAL";
  starterGrade: "Strong" | "Average" | "Thin";
  needScore: number; // 0..100
  mockNeedMult: number;
  note: string;
}

const INJ_ACTIVE_FLAGS = new Set(["IR", "PUP", "OUT", "DOUBTFUL", "QUESTIONABLE"]);

export function analyzeTeamPositionalRooms(
  team: TeamData,
  teams: TeamData[],
  league: SleeperLeague | null,
  numQbs: 1 | 2
): Record<Position, PositionalRoomMetric> {
  const safeTeams = teams.length ? teams : [team];
  const result = {} as Record<Position, PositionalRoomMetric>;

  for (const pos of POS) {
    const starterSlotsNeeded =
      (league?.roster_positions || []).filter((s) => s === pos).length ||
      (pos === "RB" || pos === "WR" ? 2 : 1);
    const coreCount = pos === "QB" && numQbs === 2 ? 2 : starterSlotsNeeded;

    const sortedTop2 = safeTeams
      .map((t) => t.byPos[pos].slice(0, 2).reduce((s, x) => s + x.v, 0))
      .sort((a, b) => a - b);
    const leagueMedianTop2 = sortedTop2[Math.floor(sortedTop2.length / 2)] || 1;

    const top3Scores = safeTeams.map((t) => t.byPos[pos].slice(0, 3).reduce((s, x) => s + x.v, 0));
    const leagueMaxTop3 = Math.max(...top3Scores, 1);
    const leagueAvgTop3 = Math.round(
      top3Scores.reduce((s, v) => s + v, 0) / Math.max(1, top3Scores.length)
    );

    const coreLeagueAvg =
      safeTeams.reduce(
        (s, t) => s + t.byPos[pos].slice(0, coreCount).reduce((a, x) => a + x.v, 0),
        0
      ) / Math.max(1, safeTeams.length);

    const list = team.byPos[pos].filter((p) => !p.onTaxi);
    const activeHealthy = list.filter(
      (p) => !p.onIR && !INJ_ACTIVE_FLAGS.has(String(p.injury || "").toUpperCase())
    );
    const injCount = list.length - activeHealthy.length;

    const top2Score = team.byPos[pos].slice(0, 2).reduce((s, x) => s + x.v, 0);
    const top3Score = team.byPos[pos].slice(0, 3).reduce((s, x) => s + x.v, 0);
    const myCoreVal = list.slice(0, coreCount).reduce((s, x) => s + x.v, 0);
    const ratioToMedian = top2Score / Math.max(1, leagueMedianTop2);

    const tag: PositionalRoomMetric["tag"] =
      ratioToMedian >= 1.15 ? "SURPLUS" : ratioToMedian <= 0.85 ? "NEED" : "NEUTRAL";

    let needScore = 35;
    if (activeHealthy.length < coreCount + 1) needScore += 30;
    if (myCoreVal < coreLeagueAvg * 0.85) needScore += 25;
    if (injCount > 0) needScore += 15;
    if (pos === "QB" && numQbs === 2 && activeHealthy.length < 3) needScore += 20;
    needScore = Math.min(98, Math.max(12, needScore));

    const starterGrade: PositionalRoomMetric["starterGrade"] =
      needScore >= 65 ? "Thin" : needScore >= 42 ? "Average" : "Strong";
    const note =
      starterGrade === "Thin"
        ? `${activeHealthy.length} healthy vs ${coreCount} core slots · below league median`
        : starterGrade === "Average"
        ? `${activeHealthy.length} healthy options · room for upside depth`
        : `${list.length} rostered · strong starter & depth cushion`;

    const mockNeedMult =
      ratioToMedian < 0.72
        ? 1.26
        : ratioToMedian < 0.92
        ? 1.12
        : ratioToMedian > 1.2
        ? 0.88
        : 1.0;

    result[pos] = {
      pos,
      top2Score,
      top3Score,
      leagueMedianTop2,
      leagueAvgTop3,
      leagueMaxTop3,
      ratioToMedian,
      tag,
      starterGrade,
      needScore,
      mockNeedMult,
      note,
    };
  }

  return result;
}
