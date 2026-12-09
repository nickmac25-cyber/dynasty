import { calcOptimalStarters, CLIFF, POS } from "./dynastyEngine";
import type { PersistedPosture } from "./persistence";
import { evaluateStartSit } from "./startSitEngine";
import { analyzeWaivers, type WaiverCandidate } from "./waiverEngine";
import type {
  DismissedActionRecord,
  LeagueAnnotations,
  MarketEngineResult,
  NewsPayload,
  PlayoffOddsRow,
  Position,
  SleeperLeague,
  SleeperNflState,
  SleeperRoster,
  TeamAsset,
  TeamData,
  WeeklyContextPayload,
} from "../types/dynasty";
import type { SleeperMatchupEntry } from "./dynastyEngine";

export type TodoCategory = "Lineup" | "Waivers" | "Roster" | "Trade";
export type TodoPriority = "Critical" | "High" | "Medium";

export interface TodoActionItem {
  actionKey: string;
  category: TodoCategory;
  priority: TodoPriority;
  conviction: number; // 0..100
  isStrongConviction: boolean;
  title: string;
  subtitle: string;
  summary: string;
  dataDrivenProof: string[];
  reasonHash: string;
  ctaLabel?: string;
  ctaTarget?:
    | { kind: "tab"; tab: "lineup" | "waivers" | "roster" | "finder" }
    | { kind: "trade"; give: TeamAsset[]; get: TeamAsset[]; oppRid: number };
  escalated?: boolean;
  escalationNote?: string;
}

export interface DeadlineContext {
  tradeDeadlineWeek: number | null;
  currentWeek: number;
  state: "passed" | "final-week" | "approaching" | "open" | "no-deadline";
  label: string;
}

export interface TodoAnalysisResult {
  dayKey: string;
  deadline: DeadlineContext;
  posture: "win-now" | "retool" | "rebuild";
  detectedPosture: "win-now" | "retool" | "rebuild";
  activeItems: TodoActionItem[];
  dismissedItems: Array<TodoActionItem & { record: DismissedActionRecord }>;
  totalRawCandidates: number;
}

function simpleHash(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) | 0;
  }
  return String(h >>> 0);
}

function isRebuildWorthyAdd(add: WaiverCandidate): boolean {
  if (add.waiverScore < 60) return false;
  if (add.pos === "TE" && add.targetsPerG < 3.5 && add.dynastyVal < 1500) return false;
  if (add.age !== null && add.age >= 25 && add.dynastyVal < 1200) return false;

  const highValueMisprice = add.dynastyVal >= 1200;
  const youngVolumeBreakout =
    add.age !== null &&
    add.age <= 24 &&
    (add.targetsPerG >= 3.8 ||
      add.touchesPerG >= 7.0 ||
      add.rzLooks3w >= 3 ||
      add.adds24h >= 1200);
  const youngDirectHandcuff =
    add.pos === "RB" && add.handcuffToMyRb && (add.age === null || add.age <= 25);
  const irStash =
    Boolean(add.injuryStatus && ["IR", "PUP"].includes(add.injuryStatus.toUpperCase())) &&
    add.dynastyVal >= 1100;

  return highValueMisprice || youngVolumeBreakout || youngDirectHandcuff || irStash;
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

export function buildWeeklyTodoList(params: {
  me: TeamData;
  teams: TeamData[];
  rosters: SleeperRoster[];
  league: SleeperLeague;
  market: MarketEngineResult;
  weekly: WeeklyContextPayload | null;
  news: NewsPayload | null;
  playoffOdds: PlayoffOddsRow[];
  weekMatchups: SleeperMatchupEntry[];
  annotations: LeagueAnnotations;
  nflState: SleeperNflState | null;
  selectedWeek: number;
  dismissedMap: Record<string, DismissedActionRecord>;
  dayKey: string;
  postureOverride?: PersistedPosture;
}): TodoAnalysisResult {
  const {
    me,
    teams,
    rosters,
    league,
    market,
    weekly,
    news,
    playoffOdds,
    weekMatchups,
    annotations,
    nflState,
    selectedWeek,
    dismissedMap,
    dayKey,
    postureOverride = "auto",
  } = params;

  const deadline = getDeadlineContext(league, nflState, selectedWeek);
  const startSit = evaluateStartSit({
    me,
    teams,
    league,
    weekly,
    matchups: weekMatchups,
    strategy: "auto",
  });
  const waivers = analyzeWaivers({
    me,
    teams,
    rosters,
    league,
    market,
    weekly,
    news,
    playoffOdds,
    modeOverride: postureOverride,
  });

  const posture = waivers.activeMode;
  const detectedPosture = waivers.detectedMode;
  const rawItems: TodoActionItem[] = [];

  // 1. LINEUP / START-SIT CRITICAL & HIGH-VALUE SWAPS
  // Rebuilders only care about inactive/bye starters (avoid empty lineup zero); contenders/retoolers also care about EV >= 2.0
  for (const sw of startSit.recommendedSwaps) {
    const start = sw.start;
    const sit = sw.sit;
    const isBenchStarterInactive = Boolean(sit?.isInactive);

    if (posture === "rebuild") {
      if (!isBenchStarterInactive) continue;
    } else if (!isBenchStarterInactive && sw.evEdge < 2.0) {
      continue;
    }

    const conviction = isBenchStarterInactive
      ? posture === "rebuild"
        ? 90
        : 96
      : Math.min(92, Math.round(66 + sw.evEdge * 4.5));
    const priority: TodoPriority =
      isBenchStarterInactive || conviction >= 86 ? "Critical" : conviction >= 74 ? "High" : "Medium";

    const proof: string[] = [
      `${start.asset.name} carries ${start.projPts.toFixed(1)} Expert EV vs ${sit ? `${sit.asset.name}'s ${sit.projPts.toFixed(1)} EV` : "empty slot"} (+${sw.evEdge.toFixed(1)} EV edge).`,
    ];
    if (sit?.isInactive) {
      proof.push(
        `${sit.asset.name} is currently flagged ${sit.injuryStatus || "Inactive / Bye"} inside your active starting lineup.`
      );
    }
    if (start.snapPctLatest !== null) {
      proof.push(
        `${start.asset.name} played ${start.snapPctLatest}% of offensive snaps last week${
          start.snapDelta !== null ? ` (${start.snapDelta >= 0 ? "+" : ""}${start.snapDelta}% trend)` : ""
        }.`
      );
    }
    if (start.dvp && start.opponent) {
      proof.push(
        `Matchup vs ${start.opponent}: #${start.dvp.rank} DvP (${start.dvp.deltaVsLeague >= 0 ? "+" : ""}${start.dvp.deltaVsLeague} pts/g allowed vs avg).`
      );
    }
    if (startSit.matchupSpread !== null && posture !== "rebuild") {
      proof.push(
        `Week ${selectedWeek} H2H spread: ${startSit.matchupSpread >= 0 ? "+" : ""}${startSit.matchupSpread.toFixed(1)} pts vs ${startSit.oppName || "opponent"} (${startSit.strategy} mode).`
      );
    }

    rawItems.push({
      actionKey: `lineup:${sw.slot}:${start.asset.id}:${sit?.asset.id || "empty"}`,
      category: "Lineup",
      priority,
      conviction,
      isStrongConviction: conviction >= 80,
      title: sit
        ? `Start ${start.asset.name} over ${sit.asset.name} (${sw.slot})`
        : `Fill open ${sw.slot} with ${start.asset.name}`,
      subtitle: `${start.pos} · Week ${selectedWeek} · +${sw.evEdge.toFixed(1)} Expert EV`,
      summary:
        posture === "rebuild"
          ? `Active lineup check: ${sit?.asset.name || "slot"} is inactive/bye. Swap in ${start.asset.name} to field a legal active lineup.`
          : sw.why,
      dataDrivenProof: proof,
      reasonHash: simpleHash(`${conviction}|${sw.evEdge}|${sit?.injuryStatus || ""}|${start.snapPctLatest}|${posture}`),
      ctaLabel: "Inspect in Start/Sit",
      ctaTarget: { kind: "tab", tab: "lineup" },
    });
  }

  // 2. ROSTER HYGIENE: IR SLOT + TAXI PROMOTION / STASH
  for (const alert of waivers.freeSlotAlerts) {
    const isIrMove = Boolean(alert.irTarget);

    // On rebuilders, never attach a low-value backup TE/vet add to an IR slot alert
    if (isIrMove && posture === "rebuild" && alert.addPlayer && !isRebuildWorthyAdd(alert.addPlayer)) {
      rawItems.push({
        actionKey: `ir-open:${alert.irTarget!.id}`,
        category: "Roster",
        priority: "Medium",
        conviction: 72,
        isStrongConviction: false,
        title: `Slide ${alert.irTarget!.name} to open IR slot`,
        subtitle: `IR Slot Optimization · Preserve Bench Space`,
        summary: `${alert.irTarget!.name} holds an ${alert.irTarget!.injury || "IR/Out"} designation while you have an open IR spot. Moving them opens a bench stash slot for young upside or future pick flexibility.`,
        dataDrivenProof: [
          `Open IR capacity allows freeing an active bench spot without cutting any young stashes.`,
          `No waiver free agent currently meets high-upside rebuilder criteria (${posture} filter active).`,
        ],
        reasonHash: simpleHash(`ir-open|${alert.irTarget!.id}|${posture}`),
        ctaLabel: "Open Roster & Taxi",
        ctaTarget: { kind: "tab", tab: "roster" },
      });
      continue;
    }

    const conviction = isIrMove ? 86 : 63;
    const proof: string[] = [alert.whySummary];
    if (alert.addPlayer) {
      proof.push(
        `Top free agent target ${alert.addPlayer.name} holds ${alert.addPlayer.dynastyVal.toLocaleString()} dynasty value and ${alert.addPlayer.projPts.toFixed(1)} Week ${selectedWeek} proj pts.`
      );
    }
    rawItems.push({
      actionKey: isIrMove
        ? `ir:${alert.irTarget!.id}:${alert.addPlayer?.sid || "none"}`
        : `taxi-stash:${alert.taxiTarget?.id || "open"}`,
      category: "Roster",
      priority: isIrMove ? "High" : "Medium",
      conviction,
      isStrongConviction: conviction >= 80,
      title: alert.headline,
      subtitle: `${alert.moveType} · Free Roster Space`,
      summary: alert.whySummary,
      dataDrivenProof: proof,
      reasonHash: simpleHash(`${conviction}|${alert.headline}|${posture}`),
      ctaLabel: isIrMove ? "Open Waiver Lab" : "Open Roster & Taxi",
      ctaTarget: { kind: "tab", tab: isIrMove ? "waivers" : "roster" },
    });
  }

  // Only urge active Taxi promotion on contending/retooling rosters (rebuilders benefit from stashing youth on Taxi)
  if (posture !== "rebuild") {
    const opt = calcOptimalStarters(
      me.playersOnly.filter((p) => !p.onTaxi),
      league.roster_positions
    );
    const starterCutoff = me.playersOnly.filter((p) => !p.onTaxi)[8]?.v || 2500;
    me.playersOnly
      .filter((p) => p.onTaxi && (p.v >= starterCutoff || opt.starterIds.has(p.id)))
      .slice(0, 2)
      .forEach((p) => {
        const conviction = opt.starterIds.has(p.id) ? 84 : 74;
        rawItems.push({
          actionKey: `taxi-promote:${p.id}`,
          category: "Roster",
          priority: conviction >= 80 ? "High" : "Medium",
          conviction,
          isStrongConviction: conviction >= 80,
          title: `Promote ${p.name} off Taxi Squad`,
          subtitle: `${p.pos} · ${p.v.toLocaleString()} dynasty value`,
          summary: `${p.name} grades as an active contributor (${p.v.toLocaleString()} value) currently sitting on your Taxi squad.`,
          dataDrivenProof: [
            `Dynasty value ${p.v.toLocaleString()} clears your top-9 active cutoff (${starterCutoff.toLocaleString()}).`,
            opt.starterIds.has(p.id)
              ? `Ranks inside your optimal starting lineup for ${league.name}.`
              : `Outscores multiple active bench spots on your roster.`,
          ],
          reasonHash: simpleHash(`${conviction}|${p.v}`),
          ctaLabel: "Review Taxi Squad",
          ctaTarget: { kind: "tab", tab: "roster" },
        });
      });
  }

  // 3. WAIVER WIRE & FREE AGENT CLAIMS (Strictly posture-filtered)
  waivers.topMoves.slice(0, 5).forEach((mv) => {
    if (!mv.addPlayer) return;
    const add = mv.addPlayer;

    if (posture === "rebuild") {
      if (!isRebuildWorthyAdd(add)) return;
      if (mv.netDynastyGain < 100) return;
      if (mv.dropPlayer?.asset.age && mv.dropPlayer.asset.age <= 24 && mv.netDynastyGain < 300) return;
    } else if (add.waiverScore < 55 && !add.handcuffToMyRb) {
      return;
    }

    const conviction = Math.min(
      93,
      Math.round(
        add.waiverScore +
          (add.handcuffToMyRb ? 8 : 0) +
          (mv.netDynastyGain >= 700 ? 4 : 0) -
          (posture === "rebuild" && (add.age || 25) >= 25 ? 8 : 0)
      )
    );
    const priority: TodoPriority =
      conviction >= 84 ? "Critical" : conviction >= 72 ? "High" : "Medium";

    const proof: string[] = [
      `Waiver score ${add.waiverScore.toFixed(0)} (${add.tierLabel}) · ${add.dynastyVal.toLocaleString()} dynasty value · Suggested bid: ${mv.faabPct}% FAAB.`,
    ];
    const volumeLabel =
      add.pos === "RB"
        ? `${add.touchesPerG.toFixed(1)} touches/g`
        : add.pos === "WR" || add.pos === "TE"
        ? `${add.targetsPerG.toFixed(1)} targets/g`
        : `${add.projPts.toFixed(1)} proj pts`;
    proof.push(
      `Real ball volume: ${volumeLabel}${
        add.snapPctLatest !== null ? `, ${add.snapPctLatest}% snaps` : ""
      }${add.rzLooks3w > 0 ? `, ${add.rzLooks3w} red-zone looks (3W)` : ""}.`
    );
    if (add.adds24h >= 300) {
      proof.push(`League momentum: +${add.adds24h.toLocaleString()} Sleeper adds in the last 24 hours.`);
    }
    if (mv.dropPlayer) {
      proof.push(
        `Clean cut available: Drop ${mv.dropPlayer.asset.name} (${mv.dropPlayer.whyDrop}) for ${
          mv.netDynastyGain >= 0 ? "+" : ""
        }${mv.netDynastyGain.toLocaleString()} dynasty value and ${
          mv.netProjGain >= 0 ? "+" : ""
        }${mv.netProjGain.toFixed(1)} wk pts.`
      );
    }

    rawItems.push({
      actionKey: `waiver:${add.sid}:${mv.dropPlayer?.asset.id || "open"}`,
      category: "Waivers",
      priority,
      conviction,
      isStrongConviction: conviction >= 80,
      title: mv.headline,
      subtitle: `${mv.moveType} · Bid ${mv.faabPct}% FAAB`,
      summary: mv.whySummary,
      dataDrivenProof: proof,
      reasonHash: simpleHash(`${conviction}|${add.targetsPerG}|${add.touchesPerG}|${add.adds24h}|${mv.netDynastyGain}|${posture}`),
      ctaLabel: "Open in Waiver Lab",
      ctaTarget: { kind: "tab", tab: "waivers" },
    });
  });

  // Cap surfaced waiver items to top 2 on rebuilders / 3 on contenders
  const maxWaiverItems = posture === "rebuild" ? 2 : 3;
  let waiverCount = 0;
  for (let i = rawItems.length - 1; i >= 0; i--) {
    if (rawItems[i].category === "Waivers") waiverCount++;
  }
  if (waiverCount > maxWaiverItems) {
    let seenW = 0;
    for (let i = 0; i < rawItems.length; i++) {
      if (rawItems[i].category === "Waivers") {
        seenW++;
        if (seenW > maxWaiverItems) {
          rawItems.splice(i, 1);
          i--;
        }
      }
    }
  }

  // 4. OTHER ROSTERS & TRADE DEADLINE MOVES (Suppressed if deadline passed)
  if (deadline.state !== "passed") {
    const rosterPos = league.roster_positions;
    const myBase = calcOptimalStarters(me.playersOnly, rosterPos).total;
    const untouchables = new Set(annotations.untouchableIds);
    const tradeBlock = new Set(annotations.tradeBlockIds);
    const targets = new Set(annotations.targetIds);

    const oddsByRid = new Map(playoffOdds.map((o) => [o.rid, o]));
    const isTeamWinNow = (t: TeamData) => {
      const po = oddsByRid.get(t.rid)?.playoffPct;
      if (po !== undefined) return po >= 55;
      return t.wins >= t.losses && t.starterV >= me.starterV;
    };

    const deadlineBoost =
      deadline.state === "final-week" ? 10 : deadline.state === "approaching" ? 5 : 0;

    interface CandidateTrade {
      opp: TeamData;
      give: TeamAsset[];
      get: TeamAsset[];
      starterGain: number;
      oppStarterGain: number;
      fitScore: number;
      angle: string;
      proof: string[];
    }
    const tradeCandidates: CandidateTrade[] = [];

    const myPool = me.assets
      .filter((a) => !a.pick && a.v >= 1200 && !untouchables.has(a.id))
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
      .filter((pk) => pk.v >= 1200)
      .sort((a, b) => b.v - a.v)
      .slice(0, 6);

    for (const opp of teams.filter((t) => t.rid !== me.rid)) {
      const oppBase = calcOptimalStarters(opp.playersOnly, rosterPos).total;
      const oppWinNow = isTeamWinNow(opp);
      const oppPool = opp.assets
        .filter((a) => !a.pick && a.v >= 1800)
        .sort((a, b) => Number(targets.has(b.id)) - Number(targets.has(a.id)) || b.v - a.v)
        .slice(0, 12);
      const oppPicks = opp.picksOnly
        .filter((pk) => pk.v >= 900 && (pk.round || 4) <= 3)
        .sort((a, b) => b.v - a.v);

      // A) REBUILDER / RETOOLER: Sell Vets to Contenders for Draft Picks or <=24yo Youth
      if (posture !== "win-now" && oppWinNow) {
        for (const vet of mySellVets) {
          const oppWithVet = calcOptimalStarters([...opp.playersOnly, vet], rosterPos).total;
          const oppGain = oppWithVet - oppBase;
          if (oppGain < 150) continue;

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
              angle: "Rebuilder Vet-for-Pick Liquidation",
              proof: [
                `Fair market liquidity: ${vet.name}${ageNote} (${vet.v.toLocaleString()}) for ${opp.name}'s ${pk.name} (${pk.v.toLocaleString()}).`,
                `Immediate contender fit: ${vet.name} boosts ${opp.name}'s optimal lineup by +${oppGain.toLocaleString()} starter value while locking in insulated draft capital for your rebuild.`,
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
                  angle: "Vet-for-Picks Package Sell-High",
                  proof: [
                    `Two-pick haul: ${vet.name} (${vet.v.toLocaleString()}) for ${p1.name} + ${p2.name} (${sumPicks.toLocaleString()}).`,
                    `${opp.name} gains +${oppGain.toLocaleString()} starter punch for a playoff run while you bank two future picks and shed aging points.`,
                    ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
                  ],
                });
              }
            }
          }

          // A3: Vet -> <=24yo Youth Pivot
          for (const youth of oppPool.filter((y) => y.age !== null && y.age <= 24 && y.v >= vet.v * 0.88)) {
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
              angle: "Age-Window Vet-to-Youth Pivot",
              proof: [
                `Timeline flip: ${vet.name} (age ${vet.age ?? "?"}, ${vet.v.toLocaleString()}) for ${youth.name} (age ${youth.age}, ${youth.v.toLocaleString()}).`,
                `${opp.name} gains +${netOppGain.toLocaleString()} starter points now while you de-age onto a longer dynasty window.`,
                ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
              ],
            });
          }
        }
      }

      // B) CONTENDER: Pick-for-Starter Upgrades from Non-Contenders
      if (posture === "win-now" && !oppWinNow && mySpendPicks.length > 0) {
        for (const stud of oppPool.filter((x) => x.v >= 2800)) {
          const myNew = calcOptimalStarters([...me.playersOnly, stud], rosterPos).total;
          const gain = myNew - myBase;
          if (gain < 450) continue;

          // Single pick for starter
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
              angle: "Contender Pick-for-Starter Push",
              proof: [
                `Win-now value swap: Your ${pk.name} (${pk.v.toLocaleString()}) for ${opp.name}'s ${stud.name} (${stud.v.toLocaleString()}).`,
                `Adds +${gain.toLocaleString()} optimal starter strength to your playoff push while sending liquid pick capital to a non-contender.`,
                ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
              ],
            });
          }

          // 2-pick package for stud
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
                  angle: "Contender Picks-for-Difference-Maker",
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

      // C) Positional Arbitrage (win-now/retool, or strict youth-preserving swaps on rebuilders)
      for (const a of myPool) {
        for (const b of oppPool) {
          if (a.pos === b.pos) continue;
          const diff = Math.abs(a.v - b.v) / Math.max(a.v, b.v, 1);
          if (diff > 0.11) continue;

          // Rebuilders never give up younger asset for older asset in starter-swap arbitrage
          if (posture === "rebuild" && (b.age === null || b.age > 24 || (a.age !== null && a.age < b.age))) {
            continue;
          }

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
          const winWin = gain >= 250 && oppGain >= 50;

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
              angle: "Mutually Beneficial Starter Upgrade",
              proof: [
                `Fair market match: ${a.name} (${a.v.toLocaleString()}) for ${b.name} (${b.v.toLocaleString()}).`,
                `Improves your optimal lineup by +${gain.toLocaleString()} starter value while ${opp.name} gains +${oppGain.toLocaleString()}.`,
                ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
              ],
            });
          }
        }
      }

      // D) Contender 2-for-1 Stud Consolidation
      if (posture === "win-now" && !oppWinNow) {
        for (let i = 0; i < Math.min(8, myPool.length); i++) {
          for (let j = i + 1; j < Math.min(8, myPool.length); j++) {
            const sumGive = myPool[i].v + myPool[j].v;
            for (const b of oppPool.filter((x) => x.v >= 4500)) {
              const diff = Math.abs(sumGive - b.v) / Math.max(sumGive, b.v, 1);
              if (diff > 0.1) continue;
              const myNew = calcOptimalStarters(
                [...me.playersOnly.filter((x) => x.id !== myPool[i].id && x.id !== myPool[j].id), b],
                rosterPos
              ).total;
              const gain = myNew - myBase;
              if (gain >= 500) {
                tradeCandidates.push({
                  opp,
                  give: [myPool[i], myPool[j]],
                  get: [b],
                  starterGain: gain,
                  oppStarterGain: 0,
                  fitScore: gain / 90 + 6,
                  angle: "Contender 2-for-1 Stud Consolidation",
                  proof: [
                    `2-for-1 value: ${myPool[i].name} + ${myPool[j].name} (${sumGive.toLocaleString()}) for ${b.name} (${b.v.toLocaleString()}).`,
                    `Adds +${gain.toLocaleString()} optimal starter strength for your playoff push against non-contending ${opp.name}.`,
                    ...(deadline.state !== "no-deadline" ? [deadline.label] : []),
                  ],
                });
              }
            }
          }
        }
      }
    }

    tradeCandidates.sort((a, b) => b.fitScore - a.fitScore);
    const seenOpp = new Set<number>();
    for (const tc of tradeCandidates) {
      if (seenOpp.has(tc.opp.rid)) continue;
      seenOpp.add(tc.opp.rid);
      const conviction = Math.min(89, Math.round(62 + tc.fitScore * 1.4 + deadlineBoost));
      rawItems.push({
        actionKey: `trade:${tc.opp.rid}:${tc.give.map((x) => x.id).sort().join(",")}:${tc.get.map((x) => x.id).sort().join(",")}`,
        category: "Trade",
        priority: conviction >= 80 ? "High" : "Medium",
        conviction,
        isStrongConviction: conviction >= 80,
        title: `Trade w/ ${tc.opp.name}: Send ${tc.give.map((x) => x.name).join(" + ")} → Get ${tc.get.map((x) => x.name).join(" + ")}`,
        subtitle: `${tc.angle}${deadline.state === "final-week" ? " · Deadline Week" : ""}`,
        summary: tc.proof.slice(0, 2).join(" "),
        dataDrivenProof: tc.proof,
        reasonHash: simpleHash(`${conviction}|${tc.starterGain}|${tc.oppStarterGain}|${deadline.state}|${posture}`),
        ctaLabel: "Open in Trade Calculator",
        ctaTarget: { kind: "trade", give: tc.give, get: tc.get, oppRid: tc.opp.rid },
      });
      if (seenOpp.size >= 2) break;
    }
  }

  // Sort raw items by conviction descending
  rawItems.sort((a, b) => b.conviction - a.conviction);

  // Apply dismissal + Strong Conviction override logic
  const activeItems: TodoActionItem[] = [];
  const dismissedItems: Array<TodoActionItem & { record: DismissedActionRecord }> = [];

  for (const item of rawItems) {
    const rec = dismissedMap[item.actionKey];
    if (!rec) {
      activeItems.push(item);
      continue;
    }

    // Check if new daily data or massive conviction warrants re-surfacing with Strong Conviction explanation
    const convictionJump = item.conviction - rec.convictionAtDismiss;
    const isNewDay = rec.dismissedDay !== dayKey;

    if (rec.hardSuppressCount >= 2) {
      if (isNewDay && item.conviction >= 94 && convictionJump >= 14) {
        activeItems.push({
          ...item,
          escalated: true,
          escalationNote: `Strong Conviction Re-Alert: Conviction jumped from ${rec.convictionAtDismiss} to ${item.conviction} based on today's updated data.`,
        });
      } else {
        dismissedItems.push({ ...item, record: rec });
      }
      continue;
    }

    const shouldEscalate =
      (item.conviction >= 82 && convictionJump >= 8) ||
      (isNewDay && item.conviction >= 86 && item.reasonHash !== rec.lastReasonHash);

    if (shouldEscalate) {
      activeItems.push({
        ...item,
        escalated: true,
        escalationNote: `Strong Conviction Check (${item.conviction}/100): New data today strengthens why this move matters.`,
      });
    } else {
      dismissedItems.push({ ...item, record: rec });
    }
  }

  return {
    dayKey,
    deadline,
    posture,
    detectedPosture,
    activeItems,
    dismissedItems,
    totalRawCandidates: rawItems.length,
  };
}
