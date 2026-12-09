import { calcOptimalStarters, CLIFF } from "./dynastyEngine";
import { evaluateTeamPosture } from "./leagueAnalysis";
import type { PersistedPosture } from "./persistence";
import type {
  LeagueAnnotations,
  PlayoffOddsRow,
  Position,
  SleeperLeague,
  SleeperNflState,
  TeamAsset,
  TeamData,
} from "../types/dynasty";

export interface DeadlineContext {
  tradeDeadlineWeek: number | null;
  currentWeek: number;
  state: "passed" | "final-week" | "approaching" | "open" | "no-deadline";
  label: string;
}

export type TradeScanFilter = "all" | "1for1" | "2for1" | "picks" | "youth";

export interface SmartTradeCandidate {
  opp: TeamData;
  give: TeamAsset[];
  get: TeamAsset[];
  starterGain: number;
  oppStarterGain: number;
  fitScore: number;
  tag: "1-for-1" | "2-for-1" | "Pick Deal" | "Youth Pivot";
  angle: string;
  blockBoost: boolean;
  proof: string[];
}

export function getDeadlineContext(
  league: SleeperLeague,
  nflState: SleeperNflState | null,
  selectedWeek: number
): DeadlineContext {
  const rawTd = league.settings?.trade_deadline;
  const currentWeek =
    nflState && String(league.season) === String(nflState.season)
      ? Math.max(selectedWeek, nflState.week || selectedWeek)
      : selectedWeek;

  if (!rawTd || rawTd <= 0 || rawTd >= 90) {
    return {
      tradeDeadlineWeek: null,
      currentWeek,
      state: "no-deadline",
      label: "No league trade deadline set",
    };
  }
  if (currentWeek > rawTd) {
    return {
      tradeDeadlineWeek: rawTd,
      currentWeek,
      state: "passed",
      label: `Trade deadline passed (Week ${rawTd}) — trades locked`,
    };
  }
  if (currentWeek === rawTd) {
    return {
      tradeDeadlineWeek: rawTd,
      currentWeek,
      state: "final-week",
      label: `Trade deadline THIS week (Week ${rawTd})`,
    };
  }
  if (rawTd - currentWeek <= 2) {
    return {
      tradeDeadlineWeek: rawTd,
      currentWeek,
      state: "approaching",
      label: `Trade deadline in ${rawTd - currentWeek} wk${rawTd - currentWeek === 1 ? "" : "s"} (Week ${rawTd})`,
    };
  }
  return {
    tradeDeadlineWeek: rawTd,
    currentWeek,
    state: "open",
    label: `Trade window open through Week ${rawTd}`,
  };
}

export function findSmartTrades(params: {
  me: TeamData;
  teams: TeamData[];
  league: SleeperLeague;
  playoffOdds: PlayoffOddsRow[];
  annotations: LeagueAnnotations;
  nflState: SleeperNflState | null;
  selectedWeek: number;
  postureOverride?: PersistedPosture;
  filter?: TradeScanFilter;
  respectUntouchables?: boolean;
  ignoreDeadline?: boolean;
}): {
  posture: "win-now" | "retool" | "rebuild";
  deadline: DeadlineContext;
  deals: SmartTradeCandidate[];
} {
  const {
    me,
    teams,
    league,
    playoffOdds,
    annotations,
    nflState,
    selectedWeek,
    postureOverride = "auto",
    filter = "all",
    respectUntouchables = true,
    ignoreDeadline = false,
  } = params;

  const myPostureProfile = evaluateTeamPosture(me, teams, playoffOdds, postureOverride);
  const posture = myPostureProfile.activeMode;
  const deadline = getDeadlineContext(league, nflState, selectedWeek);

  if (deadline.state === "passed" && !ignoreDeadline) {
    return { posture, deadline, deals: [] };
  }

  const rosterPos = league.roster_positions;
  const myBase = calcOptimalStarters(me.playersOnly, rosterPos).total;
  const untouchables = respectUntouchables ? new Set(annotations.untouchableIds) : new Set<string>();
  const tradeBlock = new Set(annotations.tradeBlockIds);
  const targets = new Set(annotations.targetIds);

  const oppWinNowMap = new Map<number, boolean>();
  teams.forEach((t) => {
    const prof = evaluateTeamPosture(t, teams, playoffOdds, "auto");
    oppWinNowMap.set(t.rid, prof.detectedMode === "win-now");
  });

  const tradeCandidates: SmartTradeCandidate[] = [];

  const myPool = me.playersOnly
    .filter((a) => a.v >= 1200 && !untouchables.has(a.id))
    .sort((a, b) => Number(tradeBlock.has(b.id)) - Number(tradeBlock.has(a.id)) || b.v - a.v)
    .slice(0, 12);

  const mySellVets = me.playersOnly
    .filter(
      (a) =>
        a.v >= 1800 &&
        !untouchables.has(a.id) &&
        (a.age || 25) >= (CLIFF[a.pos as Position] || 30) - 2
    )
    .sort((a, b) => Number(tradeBlock.has(b.id)) - Number(tradeBlock.has(a.id)) || b.v - a.v)
    .slice(0, 8);

  const mySpendPicks = me.picksOnly
    .filter((pk) => pk.v >= 1200 && !untouchables.has(pk.id))
    .sort((a, b) => b.v - a.v)
    .slice(0, 6);

  for (const opp of teams) {
    if (opp.rid === me.rid) continue;
    const oppBase = calcOptimalStarters(opp.playersOnly, rosterPos).total;
    const oppWinNow = oppWinNowMap.get(opp.rid) ?? false;

    const oppPool = opp.playersOnly
      .filter((a) => a.v >= 1800)
      .sort((a, b) => Number(targets.has(b.id)) - Number(targets.has(a.id)) || b.v - a.v)
      .slice(0, 12);
    const oppPicks = opp.picksOnly
      .filter((pk) => pk.v >= 900 && (pk.round || 4) <= 3)
      .sort((a, b) => b.v - a.v);

    // A) REBUILDER / RETOOLER: Sell Vets to Contenders for Draft Picks or Youth
    if (posture !== "win-now" && oppWinNow) {
      for (const vet of mySellVets) {
        const oppWithVet = calcOptimalStarters([...opp.playersOnly, vet], rosterPos).total;
        const oppGain = oppWithVet - oppBase;
        if (oppGain < 150) continue;

        if (filter === "all" || filter === "picks") {
          // A1: Vet -> 1st/2nd Pick
          for (const pk of oppPicks.filter((p) => (p.round || 3) <= 2 && p.v >= 1500)) {
            const diff = Math.abs(vet.v - pk.v) / Math.max(vet.v, pk.v, 1);
            if (diff > 0.16) continue;
            const ageNote = vet.age ? ` (age ${vet.age})` : "";
            const fitScore =
              oppGain / 110 +
              (pk.round === 1 ? 10 : 6) +
              (tradeBlock.has(vet.id) ? 6 : 0) +
              (posture === "rebuild" ? 8 : 3);
            tradeCandidates.push({
              opp,
              give: [vet],
              get: [pk],
              starterGain: 0,
              oppStarterGain: oppGain,
              fitScore,
              tag: "Pick Deal",
              angle: "Rebuilder Vet-for-Pick Liquidation",
              blockBoost: tradeBlock.has(vet.id),
              proof: [
                `Fair market liquidity: ${vet.name}${ageNote} (${vet.v.toLocaleString()}) for ${opp.name}'s ${pk.name} (${pk.v.toLocaleString()}).`,
                `Immediate contender fit: ${vet.name} boosts ${opp.name}'s optimal lineup by +${oppGain.toLocaleString()} starter value while locking in insulated draft capital.`,
                ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
              ],
            });
          }

          // A2: Vet (>=2800) -> 2-Pick Package
          if (vet.v >= 2800 && oppPicks.length >= 2) {
            for (let i = 0; i < Math.min(4, oppPicks.length); i++) {
              for (let j = i + 1; j < Math.min(5, oppPicks.length); j++) {
                const p1 = oppPicks[i];
                const p2 = oppPicks[j];
                const sumPicks = p1.v + p2.v;
                const diff = Math.abs(vet.v - sumPicks) / Math.max(vet.v, sumPicks, 1);
                if (diff > 0.14) continue;
                const fitScore =
                  oppGain / 120 +
                  9 +
                  (tradeBlock.has(vet.id) ? 5 : 0) +
                  (posture === "rebuild" ? 7 : 2);
                tradeCandidates.push({
                  opp,
                  give: [vet],
                  get: [p1, p2],
                  starterGain: 0,
                  oppStarterGain: oppGain,
                  fitScore,
                  tag: "Pick Deal",
                  angle: "Vet-for-Picks Package Sell-High",
                  blockBoost: tradeBlock.has(vet.id),
                  proof: [
                    `Two-pick haul: ${vet.name} (${vet.v.toLocaleString()}) for ${p1.name} + ${p2.name} (${sumPicks.toLocaleString()}).`,
                    `${opp.name} gains +${oppGain.toLocaleString()} starter punch for a playoff run while you bank two future picks and shed aging points.`,
                    ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
                  ],
                });
              }
            }
          }
        }

        // A3: Vet -> <=24yo Youth Pivot
        if (filter === "all" || filter === "youth" || filter === "1for1") {
          for (const youth of oppPool.filter(
            (y) => y.age !== null && y.age <= 24 && y.v >= vet.v * 0.88
          )) {
            const diff = Math.abs(vet.v - youth.v) / Math.max(vet.v, youth.v, 1);
            if (diff > 0.14) continue;
            const oppNew = calcOptimalStarters(
              [...opp.playersOnly.filter((x) => x.id !== youth.id), vet],
              rosterPos
            ).total;
            const netOppGain = oppNew - oppBase;
            if (netOppGain < 100) continue;
            const fitScore =
              netOppGain / 100 +
              9 +
              (tradeBlock.has(vet.id) || targets.has(youth.id) ? 6 : 0) +
              (posture === "rebuild" ? 6 : 3);
            tradeCandidates.push({
              opp,
              give: [vet],
              get: [youth],
              starterGain: 0,
              oppStarterGain: netOppGain,
              fitScore,
              tag: "Youth Pivot",
              angle: "Age-Window Vet-to-Youth Pivot",
              blockBoost: tradeBlock.has(vet.id) || targets.has(youth.id),
              proof: [
                `Timeline flip: ${vet.name} (age ${vet.age ?? "?"}, ${vet.v.toLocaleString()}) for ${youth.name} (age ${youth.age}, ${youth.v.toLocaleString()}).`,
                `${opp.name} gains +${netOppGain.toLocaleString()} starter points now while you de-age onto a longer dynasty window.`,
                ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
              ],
            });
          }
        }
      }
    }

    // B) CONTENDER: Pick-for-Starter Upgrades from Non-Contenders
    if (posture === "win-now" && !oppWinNow && mySpendPicks.length > 0 && (filter === "all" || filter === "picks")) {
      for (const stud of oppPool.filter((x) => x.v >= 2800)) {
        const myNew = calcOptimalStarters([...me.playersOnly, stud], rosterPos).total;
        const gain = myNew - myBase;
        if (gain < 450) continue;

        for (const pk of mySpendPicks) {
          const diff = Math.abs(pk.v - stud.v) / Math.max(pk.v, stud.v, 1);
          if (diff > 0.14) continue;
          tradeCandidates.push({
            opp,
            give: [pk],
            get: [stud],
            starterGain: gain,
            oppStarterGain: 0,
            fitScore: gain / 90 + (targets.has(stud.id) ? 7 : 4),
            tag: "Pick Deal",
            angle: "Contender Pick-for-Starter Push",
            blockBoost: targets.has(stud.id),
            proof: [
              `Win-now value swap: Your ${pk.name} (${pk.v.toLocaleString()}) for ${opp.name}'s ${stud.name} (${stud.v.toLocaleString()}).`,
              `Adds +${gain.toLocaleString()} optimal starter strength to your playoff push while sending liquid pick capital to a non-contender.`,
              ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
            ],
          });
        }

        if (stud.v >= 4200 && mySpendPicks.length >= 2) {
          for (let i = 0; i < Math.min(3, mySpendPicks.length); i++) {
            for (let j = i + 1; j < Math.min(4, mySpendPicks.length); j++) {
              const sumP = mySpendPicks[i].v + mySpendPicks[j].v;
              const diff = Math.abs(sumP - stud.v) / Math.max(sumP, stud.v, 1);
              if (diff > 0.12) continue;
              tradeCandidates.push({
                opp,
                give: [mySpendPicks[i], mySpendPicks[j]],
                get: [stud],
                starterGain: gain,
                oppStarterGain: 0,
                fitScore: gain / 85 + 6,
                tag: "Pick Deal",
                angle: "Contender Picks-for-Difference-Maker",
                blockBoost: targets.has(stud.id),
                proof: [
                  `Consolidation offer: ${mySpendPicks[i].name} + ${mySpendPicks[j].name} (${sumP.toLocaleString()}) for ${stud.name} (${stud.v.toLocaleString()}).`,
                  `Boosts your starting lineup by +${gain.toLocaleString()} starter value ahead of the playoff push.`,
                  ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
                ],
              });
            }
          }
        }
      }
    }

    // C) Positional Arbitrage (1-for-1 starter upgrades, strictly youth-preserving on rebuilders)
    if (filter === "all" || filter === "1for1" || filter === "youth") {
      for (const a of myPool) {
        for (const b of oppPool) {
          if (a.pos === b.pos) continue;
          const diff = Math.abs(a.v - b.v) / Math.max(a.v, b.v, 1);
          if (diff > 0.12) continue;

          if (posture === "rebuild" && (b.age === null || b.age > 24 || (a.age !== null && a.age < b.age))) {
            continue;
          }
          if (filter === "youth" && (b.age === null || b.age > 24)) continue;

          const myNew = calcOptimalStarters(
            [...me.playersOnly.filter((x) => x.id !== a.id), b],
            rosterPos
          ).total;
          const oppNew = calcOptimalStarters(
            [...opp.playersOnly.filter((x) => x.id !== b.id), a],
            rosterPos
          ).total;
          const gain = myNew - myBase;
          const oppGain = oppNew - oppBase;
          const winWin = gain >= 200 && oppGain >= 0;

          if (winWin) {
            const fitScore =
              gain / 100 +
              (oppGain > 0 ? 4 : 0) +
              (tradeBlock.has(a.id) || targets.has(b.id) ? 6 : 0);
            tradeCandidates.push({
              opp,
              give: [a],
              get: [b],
              starterGain: gain,
              oppStarterGain: oppGain,
              fitScore,
              tag: "1-for-1",
              angle: "Mutually Beneficial Starter Upgrade",
              blockBoost: tradeBlock.has(a.id) || targets.has(b.id),
              proof: [
                `Fair market match: ${a.name} (${a.v.toLocaleString()}) for ${b.name} (${b.v.toLocaleString()}).`,
                `Improves your optimal lineup by +${gain.toLocaleString()} starter value while ${opp.name} shifts +${oppGain.toLocaleString()}.`,
                ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
              ],
            });
          }
        }
      }
    }

    // D) 2-for-1 Stud Consolidation (for win-now / retool teams)
    if (posture !== "rebuild" && (filter === "all" || filter === "2for1")) {
      for (let i = 0; i < Math.min(8, myPool.length); i++) {
        for (let j = i + 1; j < Math.min(8, myPool.length); j++) {
          const sumGive = myPool[i].v + myPool[j].v;
          for (const b of oppPool.filter((x) => x.v >= 4000)) {
            const diff = Math.abs(sumGive - b.v) / Math.max(sumGive, b.v, 1);
            if (diff > 0.11) continue;
            const myNew = calcOptimalStarters(
              [...me.playersOnly.filter((x) => x.id !== myPool[i].id && x.id !== myPool[j].id), b],
              rosterPos
            ).total;
            const gain = myNew - myBase;
            if (gain >= 400) {
              tradeCandidates.push({
                opp,
                give: [myPool[i], myPool[j]],
                get: [b],
                starterGain: gain,
                oppStarterGain: 0,
                fitScore: gain / 90 + 6 + (oppWinNow ? 0 : 3),
                tag: "2-for-1",
                angle: "2-for-1 Stud Consolidation",
                blockBoost:
                  tradeBlock.has(myPool[i].id) ||
                  tradeBlock.has(myPool[j].id) ||
                  targets.has(b.id),
                proof: [
                  `2-for-1 value: ${myPool[i].name} + ${myPool[j].name} (${sumGive.toLocaleString()}) for ${b.name} (${b.v.toLocaleString()}).`,
                  `Adds +${gain.toLocaleString()} optimal starter strength cleanly consolidating bench depth.`,
                  ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
                ],
              });
            }
          }
        }
      }
    }
  }

  // Deduplicate exact same deal combinations, keeping highest fitScore
  const dedup = new Map<string, SmartTradeCandidate>();
  for (const c of tradeCandidates) {
    const key = `${c.opp.rid}|${c.give.map((x) => x.id).sort().join(",")}|${c.get
      .map((x) => x.id)
      .sort()
      .join(",")}`;
    const existing = dedup.get(key);
    if (!existing || c.fitScore > existing.fitScore) {
      dedup.set(key, c);
    }
  }

  const deals = Array.from(dedup.values()).sort(
    (a, b) => Number(b.blockBoost) - Number(a.blockBoost) || b.fitScore - a.fitScore
  );

  return { posture, deadline, deals };
}
