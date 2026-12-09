import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw, RotateCcw } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import {
  getDismissedActions,
  getLeaguePostureOverride,
  getLocalDayKey,
  getTodoDailyMeta,
  saveDismissedActions,
  saveLeaguePostureOverride,
  saveTodoDailyMeta,
  type PersistedPosture,
} from "../../lib/persistence";
import {
  buildWeeklyTodoList,
  type TodoActionItem,
  type TodoCategory,
  type TodoPriority,
} from "../../lib/todoEngine";
import type { DismissedActionRecord } from "../../types/dynasty";

const POSTURE_OPTIONS: Array<{ id: PersistedPosture; label: string }> = [
  { id: "auto", label: "Auto" },
  { id: "win-now", label: "Win Now" },
  { id: "retool", label: "Retool" },
  { id: "rebuild", label: "Rebuild" },
];

const PRIORITY_COLOR: Record<TodoPriority, string> = {
  Critical: "text-rose-400",
  High: "text-amber-400",
  Medium: "text-sky-400",
};

const CATEGORY_COLOR: Record<TodoCategory, string> = {
  Lineup: "text-emerald-400",
  Waivers: "text-sky-400",
  Roster: "text-amber-400",
  Trade: "text-purple-400",
};

export function TodoTab() {
  const {
    activeLeague,
    teams,
    rosters,
    viewRid,
    market,
    weeklyContext,
    weeklyLoading,
    news,
    playoffOdds,
    weekMatchups,
    annotations,
    nflState,
    selectedWeek,
    setCommandTab,
    loadTradeIntoCalculator,
    refreshWeeklyContext,
    refreshNews,
    showToast,
  } = useDynasty();

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);
  const [dayKey, setDayKey] = useState<string>(() => getLocalDayKey());
  const [dismissedMap, setDismissedMap] = useState<Record<string, DismissedActionRecord>>({});
  const [postureOverride, setPostureOverride] = useState<PersistedPosture>("auto");
  const [pushbackKey, setPushbackKey] = useState<string | null>(null);
  const [showDismissed, setShowDismissed] = useState<boolean>(false);
  const [lastDailyRefresh, setLastDailyRefresh] = useState<number | null>(null);

  // Sync dismissed records, saved posture, & daily check when league changes or date rolls over
  useEffect(() => {
    if (!activeLeague) return;
    const today = getLocalDayKey();
    setDayKey(today);
    setDismissedMap(getDismissedActions(activeLeague.league_id));
    setPostureOverride(getLeaguePostureOverride(activeLeague.league_id));
    const meta = getTodoDailyMeta(activeLeague.league_id);
    if (!meta) {
      saveTodoDailyMeta(activeLeague.league_id, today);
      setLastDailyRefresh(Date.now());
    } else if (meta.lastDayKey !== today) {
      saveTodoDailyMeta(activeLeague.league_id, today);
      setLastDailyRefresh(Date.now());
      void refreshWeeklyContext(true);
      void refreshNews();
    } else {
      setLastDailyRefresh(meta.updatedAt || Date.now());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLeague?.league_id]);

  // Auto-detect midnight rollover while app stays open
  useEffect(() => {
    const id = setInterval(() => {
      const today = getLocalDayKey();
      if (today !== dayKey && activeLeague) {
        setDayKey(today);
        saveTodoDailyMeta(activeLeague.league_id, today);
        setLastDailyRefresh(Date.now());
        void refreshWeeklyContext(true);
        void refreshNews();
      }
    }, 60_000);
    return () => clearInterval(id);
  }, [dayKey, activeLeague, refreshWeeklyContext, refreshNews]);

  const analysis = useMemo(() => {
    if (!me || !activeLeague || !market) return null;
    return buildWeeklyTodoList({
      me,
      teams,
      rosters,
      league: activeLeague,
      market,
      weekly: weeklyContext,
      news,
      playoffOdds,
      weekMatchups,
      annotations,
      nflState,
      selectedWeek,
      dismissedMap,
      dayKey,
      postureOverride,
    });
  }, [
    me,
    teams,
    rosters,
    activeLeague,
    market,
    weeklyContext,
    news,
    playoffOdds,
    weekMatchups,
    annotations,
    nflState,
    selectedWeek,
    dismissedMap,
    dayKey,
    postureOverride,
  ]);

  if (!me || !activeLeague || !analysis) return null;

  const handlePostureChange = (next: PersistedPosture) => {
    setPostureOverride(next);
    saveLeaguePostureOverride(activeLeague.league_id, next);
  };

  const persistDismiss = (item: TodoActionItem, forceOverride: boolean) => {
    const next: Record<string, DismissedActionRecord> = {
      ...dismissedMap,
      [item.actionKey]: {
        actionKey: item.actionKey,
        dismissedDay: dayKey,
        dismissedAt: Date.now(),
        convictionAtDismiss: item.conviction,
        hardSuppressCount: forceOverride ? 2 : 1,
        lastReasonHash: item.reasonHash,
      },
    };
    setDismissedMap(next);
    saveDismissedActions(activeLeague.league_id, next);
    if (pushbackKey === item.actionKey) setPushbackKey(null);
    showToast(
      forceOverride
        ? "Dismissed. Will only re-alert if major new data spikes conviction."
        : "Move dismissed from your weekly plan.",
      "info"
    );
  };

  const handleDismissClick = (item: TodoActionItem) => {
    // If strong conviction (>= 80) and not yet pushed back on, present the data-driven case first
    if (item.isStrongConviction && pushbackKey !== item.actionKey && !item.escalated) {
      setPushbackKey(item.actionKey);
      return;
    }
    persistDismiss(item, item.isStrongConviction || Boolean(item.escalated));
  };

  const handleRestore = (actionKey: string) => {
    const next = { ...dismissedMap };
    delete next[actionKey];
    setDismissedMap(next);
    saveDismissedActions(activeLeague.league_id, next);
    showToast("Restored move to active weekly plan.", "success");
  };

  const handleManualDailyRefresh = async () => {
    const today = getLocalDayKey();
    setDayKey(today);
    saveTodoDailyMeta(activeLeague.league_id, today);
    setLastDailyRefresh(Date.now());
    await Promise.all([refreshWeeklyContext(true), refreshNews()]);
    showToast("Updated daily action audit with latest NFL data.", "success");
  };

  const handleOpenAction = (item: TodoActionItem) => {
    if (!item.ctaTarget) return;
    if (item.ctaTarget.kind === "tab") {
      setCommandTab(item.ctaTarget.tab);
    } else {
      loadTradeIntoCalculator(item.ctaTarget.give, item.ctaTarget.get, item.ctaTarget.oppRid);
    }
  };

  return (
    <div className="space-y-6">
      {/* Daily Action Plan Header */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-lg font-bold text-white">Weekly Things To Do</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Daily prioritized moves across your lineup, IR/Taxi slots, waivers &amp; free agents, rival rosters, and trade deadline.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleManualDailyRefresh()}
            disabled={weeklyLoading}
            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3.5 py-2 rounded-lg cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${weeklyLoading ? "animate-spin" : ""}`} />
            {weeklyLoading ? "Auditing..." : "Refresh Today's Audit"}
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
          <div>
            <div className="text-xs text-slate-400">Open Priority Moves</div>
            <div className="text-xl font-bold font-mono text-white tabular-nums mt-0.5">
              {analysis.activeItems.length}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {analysis.dismissedItems.length} passed / dismissed
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-400">Roster Posture</span>
              {postureOverride === "auto" ? (
                <span className="text-[11px] text-slate-500">Auto-detected</span>
              ) : (
                <span className="text-[11px] text-amber-400">
                  Manual (Auto: {analysis.detectedPosture})
                </span>
              )}
            </div>
            <div className="inline-flex flex-wrap items-center gap-1 mt-1.5 bg-[#090d16] border border-slate-800 rounded-lg p-1">
              {POSTURE_OPTIONS.map((opt) => {
                const active = postureOverride === opt.id;
                const label =
                  opt.id === "auto"
                    ? `Auto (${analysis.detectedPosture})`
                    : opt.label;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handlePostureChange(opt.id)}
                    className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                      active
                        ? "bg-emerald-600 text-white"
                        : "text-slate-400 hover:text-white hover:bg-slate-800/80"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Trade Deadline</div>
            <div
              className={`text-sm font-semibold mt-1 ${
                analysis.deadline.state === "final-week"
                  ? "text-rose-400"
                  : analysis.deadline.state === "passed"
                  ? "text-slate-400"
                  : "text-amber-300"
              }`}
            >
              {analysis.deadline.label}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Daily Sync</div>
            <div className="text-sm font-mono text-slate-200 tabular-nums mt-1">
              {dayKey}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {lastDailyRefresh
                ? `Checked ${new Date(lastDailyRefresh).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : "Auto-updates daily"}
            </div>
          </div>
        </div>
      </section>

      {/* Active Priority Checklist */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
        {analysis.activeItems.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="text-base font-semibold text-emerald-400">
              All clear for today — no high-priority moves needed
            </div>
            <p className="text-xs text-slate-400 max-w-lg mx-auto">
              Your starting lineup, IR and Taxi slots, waiver upgrades, and {analysis.deadline.state === "passed" ? "post-deadline roster" : "trade market"} have no urgent inefficiencies right now. Check back tomorrow for the next daily update.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {analysis.activeItems.map((item, idx) => {
              const showPushback = pushbackKey === item.actionKey || Boolean(item.escalated);
              return (
                <div key={item.actionKey} className="py-4 first:pt-1 last:pb-1 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono text-slate-500 tabular-nums">
                          {String(idx + 1).padStart(2, "0")}.
                        </span>
                        <span className={`font-semibold ${PRIORITY_COLOR[item.priority]}`}>
                          {item.priority}
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className={`font-semibold ${CATEGORY_COLOR[item.category]}`}>
                          {item.category}
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-mono text-slate-400 tabular-nums">
                          Conviction {item.conviction}/100
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white">{item.title}</h3>
                      <div className="text-xs text-slate-400">{item.subtitle}</div>
                      <p className="text-sm text-slate-300 leading-relaxed pt-1">{item.summary}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {item.ctaLabel && item.ctaTarget && (
                        <button
                          type="button"
                          onClick={() => handleOpenAction(item)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                          {item.ctaLabel}
                        </button>
                      )}
                      {!showPushback && (
                        <button
                          type="button"
                          onClick={() => handleDismissClick(item)}
                          className="px-3 py-1.5 rounded-lg bg-[#090d16] hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          I don&apos;t want to do that
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Strong Conviction Data-Driven Pushback / Escalation */}
                  {showPushback && (
                    <div className="bg-[#090d16] border border-amber-500/40 rounded-lg p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-amber-300">
                          {item.escalationNote ||
                            `Strong Conviction Check (${item.conviction}/100) — Why this move really should be made:`}
                        </div>
                      </div>
                      <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                        {item.dataDrivenProof.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setPushbackKey(null)}
                          className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                        >
                          Keep on My List
                        </button>
                        <button
                          type="button"
                          onClick={() => persistDismiss(item, true)}
                          className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
                        >
                          Dismiss Anyway
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Dismissed / Passed Suggestions */}
      {analysis.dismissedItems.length > 0 && (
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <button
            type="button"
            onClick={() => setShowDismissed((v) => !v)}
            className="flex items-center justify-between w-full text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-300">
              {showDismissed ? (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-500" />
              )}
              Passed Suggestions ({analysis.dismissedItems.length})
            </span>
            <span className="text-xs text-slate-500">
              Hidden unless new daily data creates a strong-conviction spike
            </span>
          </button>

          {showDismissed && (
            <div className="divide-y divide-slate-800/70 mt-3 pt-2 border-t border-slate-800/70">
              {analysis.dismissedItems.map((d) => (
                <div key={d.actionKey} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="text-slate-300 font-medium truncate">{d.title}</div>
                    <div className="text-slate-500">
                      Passed on {d.record.dismissedDay} · Conviction {d.conviction}/100
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRestore(d.actionKey)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 text-slate-300 hover:text-white cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
