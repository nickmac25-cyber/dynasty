import { calcOptimalStarters } from "./dynastyEngine";
import type { PersistedPosture } from "./persistence";
import { evaluateStartSit } from "./startSitEngine";
import { findSmartTrades, getDeadlineContext, type DeadlineContext } from "./tradeEngine";
import { analyzeWaivers, type WaiverCandidate } from "./waiverEngine";
import type {
  DismissedActionRecord,
  LeagueAnnotations,
  MarketEngineResult,
  NewsPayload,
  PlayoffOddsRow,
  SleeperLeague,
  SleeperNflState,
  SleeperRoster,
  TeamAsset,
  TeamData,
  WeeklyContextPayload,
} from "../types/dynasty";
import type { SleeperMatchupEntry } from "./dynastyEngine";

export type { DeadlineContext };
export { getDeadlineContext };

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

  // 4. OTHER ROSTERS & TRADE DEADLINE MOVES (Shared posture-aware + deadline-aware engine)
  if (deadline.state !== "passed") {
    const deadlineBoost =
      deadline.state === "final-week" ? 10 : deadline.state === "approaching" ? 5 : 0;

    const { deals } = findSmartTrades({
      me,
      teams,
      league,
      playoffOdds,
      annotations,
      nflState,
      selectedWeek,
      postureOverride,
      filter: "all",
      respectUntouchables: true,
    });

    const seenOpp = new Set<number>();
    for (const tc of deals) {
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
