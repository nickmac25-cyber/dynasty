import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { fetchJson } from "../../lib/dynastyEngine";
import { getSavedPreferences, savePreferences } from "../../lib/persistence";
import { evaluateTeamPosture } from "../../lib/leagueAnalysis";
import {
  evaluateStartSit,
  type EvaluatedPlayer,
  type LineupStrategy,
} from "../../lib/startSitEngine";

const POS_COLOR: Record<string, string> = {
  QB: "text-rose-400",
  RB: "text-emerald-400",
  WR: "text-sky-400",
  TE: "text-amber-400",
};

const CONF_COLOR: Record<EvaluatedPlayer["confidence"], string> = {
  "Must-Start Lock": "text-emerald-400",
  "Strong Start": "text-sky-400",
  "Flex Call": "text-amber-400",
  "Risky / Fade": "text-rose-400",
  "Sit / Inactive": "text-slate-500",
};

const MATCHUP_COLOR: Record<EvaluatedPlayer["matchupLabel"], string> = {
  Smash: "text-emerald-400",
  Favorable: "text-sky-400",
  Neutral: "text-slate-300",
  Tough: "text-rose-400",
  "Bye / N/A": "text-slate-500",
};

export function LineupTab() {
  const {
    activeLeague,
    teams,
    viewRid,
    selectedWeek,
    setSelectedWeek,
    weeklyContext,
    weeklyLoading,
    weeklyError,
    weekMatchups,
    playoffOdds,
    postureOverride,
    refreshWeeklyContext,
    showToast,
  } = useDynasty();

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);
  const posture = useMemo(
    () => (me ? evaluateTeamPosture(me, teams, playoffOdds, postureOverride) : null),
    [me, teams, playoffOdds, postureOverride]
  );

  const [strategy, setStrategy] = useState<LineupStrategy | "auto">("auto");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [repo, setRepo] = useState<string>(() => getSavedPreferences().repo);
  const [matchupsData, setMatchupsData] = useState<Record<string, unknown> | null>(null);
  const [ghStatus, setGhStatus] = useState<string>("");

  const loadMatchupsJson = async () => {
    const cleanRepo = repo.trim();
    if (!cleanRepo) return;
    savePreferences({ repo: cleanRepo });
    setGhStatus("Fetching matchups.json from GitHub...");
    try {
      const data = await fetchJson<Record<string, unknown>>(
        `https://raw.githubusercontent.com/${cleanRepo}/main/matchups.json?t=${Date.now()}`
      );
      setMatchupsData(data);
      setGhStatus("Loaded matchups.json defensive scheme data.");
      showToast("Loaded defensive scheme matchups.", "success");
    } catch (err) {
      setGhStatus(err instanceof Error ? err.message : "Could not load matchups.json.");
    }
  };

  const analysis = useMemo(() => {
    if (!me || !activeLeague) return null;
    return evaluateStartSit({
      me,
      teams,
      league: activeLeague,
      weekly: weeklyContext,
      matchups: weekMatchups,
      strategy,
      schemeMatchups: matchupsData,
    });
  }, [me, teams, activeLeague, weeklyContext, weekMatchups, strategy, matchupsData]);

  if (!me || !activeLeague) return null;

  const ppr = activeLeague.scoring_settings?.rec ?? 1;
  const tep = activeLeague.scoring_settings?.bonus_rec_te || 0;
  const passTd = activeLeague.scoring_settings?.pass_td ?? 4;

  const renderPlayerRow = (slotLabel: string, ev: EvaluatedPlayer, isStarterRow: boolean) => {
    const isExpanded = expandedId === ev.asset.id;
    const snapText =
      ev.snapPctLatest !== null
        ? `${ev.snapPctLatest}%${
            ev.snapDelta !== null && Math.abs(ev.snapDelta) >= 4
              ? ` (${ev.snapDelta > 0 ? "+" : ""}${ev.snapDelta}%)`
              : ""
          }`
        : "—";
    const usageText =
      ev.pos === "QB"
        ? ev.passAttPerG > 0
          ? `${ev.passAttPerG} att/g`
          : "—"
        : ev.pos === "RB"
        ? ev.touchesPerG > 0
          ? `${ev.touchesPerG} tch/g`
          : "—"
        : ev.targetsPerG > 0
        ? `${ev.targetsPerG} tgt/g`
        : "—";

    const statusWarning =
      ev.isInactive && !ev.currentlyStarted
        ? ev.injuryStatus || "BYE/OUT"
        : ev.injuryStatus
        ? ev.injuryStatus
        : ev.opponent
        ? `vs ${ev.opponent}`
        : "BYE";

    const luckDelta = ev.xfpDelta;

    return (
      <Fragment key={`${slotLabel}-${ev.asset.id}`}>
        <tr
          onClick={() => setExpandedId(isExpanded ? null : ev.asset.id)}
          className="hover:bg-white/[0.04] cursor-pointer transition-colors"
        >
          <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-400 whitespace-nowrap">
            <span className="inline-flex items-center gap-1.5">
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
              )}
              {slotLabel}
            </span>
          </td>
          <td className="py-2.5 px-2 min-w-[180px]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`font-mono text-xs font-bold ${POS_COLOR[ev.pos]}`}>{ev.pos}</span>
              <span className="font-semibold text-white truncate">{ev.asset.name}</span>
              <span className="text-xs text-slate-500 whitespace-nowrap">
                {ev.asset.team || "FA"} · {statusWarning}
              </span>
              {luckDelta !== null && Math.abs(luckDelta) >= 1.5 && (
                <span
                  title={`Weighted xFP (${ev.xfpAvg?.toFixed(1)}) minus Actual PPG`}
                  className={`font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap px-1.5 py-0.5 rounded border ${
                    luckDelta > 0
                      ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
                      : "text-amber-300 bg-amber-500/10 border-amber-500/30"
                  }`}
                >
                  {luckDelta > 0 ? `+${luckDelta.toFixed(1)} Unlucky` : `${luckDelta.toFixed(1)} TD Dep`}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-400 truncate mt-0.5 max-w-md">{ev.whySummary}</div>
          </td>
          <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
            {snapText}
          </td>
          <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap hidden sm:table-cell">
            {usageText}
          </td>
          <td className="py-2.5 px-2 text-right font-mono text-xs tabular-nums whitespace-nowrap hidden md:table-cell">
            {ev.dvp ? (
              <span className={MATCHUP_COLOR[ev.matchupLabel]}>
                #{ev.dvp.rank} {ev.matchupLabel}
              </span>
            ) : (
              <span className={MATCHUP_COLOR[ev.matchupLabel]}>{ev.matchupLabel}</span>
            )}
          </td>
          <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap hidden lg:table-cell">
            {ev.floorPts.toFixed(1)}–{ev.ceilingPts.toFixed(1)}
          </td>
          <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap hidden xl:table-cell">
            {ev.sleeperProj > 0 ? ev.sleeperProj.toFixed(1) : "—"}
          </td>
          <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap">
            <span className={isStarterRow ? "text-emerald-400" : "text-slate-300"}>
              {ev.projPts.toFixed(1)}
            </span>
          </td>
          <td className={`py-2.5 px-3 text-right text-xs font-semibold whitespace-nowrap ${CONF_COLOR[ev.confidence]}`}>
            {ev.confidence}
          </td>
        </tr>
        {isExpanded && (
          <tr className="bg-[#0B0F17]">
            <td colSpan={9} className="px-4 py-3 border-t border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 mb-2">
                <div>
                  <span className="font-semibold text-white">Expert Breakdown: </span>
                  {ev.whySummary}
                </div>
                <div className="font-mono text-slate-400 tabular-nums">
                  EV Score: <span className="text-white font-semibold">{ev.expertScore.toFixed(1)}</span> · Floor{" "}
                  {ev.floorPts.toFixed(1)} · Ceiling {ev.ceilingPts.toFixed(1)}
                  {ev.xfpAvg !== null ? (
                    <>
                      {" · "}xFP/g <span className="text-sky-400">{ev.xfpAvg.toFixed(1)}</span>
                      {luckDelta !== null ? (
                        <span className={luckDelta >= 0 ? "text-emerald-400" : "text-amber-300"}>
                          {" "}
                          ({luckDelta >= 0 ? "+" : ""}
                          {luckDelta.toFixed(1)})
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
              {ev.recentGames.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono tabular-nums border-t border-white/[0.08]">
                    <thead>
                      <tr className="text-slate-500">
                        <th className="py-1.5 pr-3 font-medium">Week</th>
                        <th className="py-1.5 px-2 font-medium">Opp</th>
                        <th className="py-1.5 px-2 font-medium text-right">Snaps</th>
                        <th className="py-1.5 px-2 font-medium text-right">Usage</th>
                        <th className="py-1.5 px-2 font-medium text-right">RZ</th>
                        <th className="py-1.5 pl-2 font-medium text-right">League Pts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05] text-slate-300">
                      {ev.recentGames.map((g) => (
                        <tr key={g.week}>
                          <td className="py-1.5 pr-3">Wk {g.week}</td>
                          <td className="py-1.5 px-2">{g.opponent ? `vs ${g.opponent}` : "—"}</td>
                          <td className="py-1.5 px-2 text-right">
                            {g.snapPct !== null ? `${g.snapPct}% (${g.offSnaps}/${g.tmOffSnaps})` : "—"}
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            {ev.pos === "QB"
                              ? `${g.passAtt} att · ${g.passYds} yd · ${g.passTds} TD`
                              : ev.pos === "RB"
                              ? `${g.rushAtt} car · ${g.targets} tgt · ${g.rushYds + g.recYds} yd`
                              : `${g.targets} tgt · ${g.receptions} rec · ${g.recYds} yd`}
                          </td>
                          <td className="py-1.5 px-2 text-right">{g.rzTargets + g.rzRushAtt}</td>
                          <td className="py-1.5 pl-2 text-right font-bold text-emerald-400">
                            {g.leaguePts.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-xs text-slate-500">No completed regular-season game logs recorded in the last 4 weeks.</div>
              )}
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  return (
    <div className="space-y-6">
      {/* Control Header & H2H Matchup Context */}
      <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h2 className="text-lg font-bold text-white">Expert Start/Sit &amp; Matchup Desk</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Driven by usage volume, snap share, xFP luck regression, offensive pace &amp; continuous DvP ({ppr} PPR · {passTd}pt pass TD{tep > 0 ? ` · +${tep} TEP` : ""})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-white/10 rounded-lg">
              {(["auto", "balanced", "ceiling", "floor"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setStrategy(m)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    strategy === m ? "bg-emerald-500 text-slate-950 font-semibold" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {m === "auto"
                    ? "Auto"
                    : m === "balanced"
                    ? "Balanced"
                    : m === "ceiling"
                    ? "Ceiling"
                    : "Floor"}
                </button>
              ))}
            </div>
            <select
              value={selectedWeek}
              onChange={(e) => setSelectedWeek(Number(e.target.value))}
              className="bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              {Array.from({ length: 18 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  Week {w}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void refreshWeeklyContext(true)}
              disabled={weeklyLoading}
              className="inline-flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${weeklyLoading ? "animate-spin" : ""}`} />
              {weeklyLoading ? "Syncing..." : "Refresh"}
            </button>
          </div>
        </div>

        {weeklyError && <div className="mt-3 text-xs text-rose-400">{weeklyError}</div>}

        {analysis && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
            <div>
              <div className="text-xs text-slate-400">Optimal Expert EV</div>
              <div className="text-xl font-bold font-mono text-emerald-400 tabular-nums mt-0.5">
                {analysis.myOptimalProj.toFixed(1)} EV
              </div>
              <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                Current set: {analysis.myCurrentProj.toFixed(1)} EV
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Week {selectedWeek} Opponent</div>
              <div className="text-xl font-bold font-mono text-white tabular-nums mt-0.5 truncate">
                {analysis.oppProj !== null ? `${analysis.oppProj.toFixed(1)} pts` : "No H2H Set"}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 truncate">
                {analysis.oppName || "Offseason / Bye"}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Projected Matchup Edge</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                  analysis.matchupSpread === null
                    ? "text-slate-400"
                    : analysis.matchupSpread >= 0
                    ? "text-emerald-400"
                    : "text-rose-400"
                }`}
              >
                {analysis.matchupSpread !== null
                  ? `${analysis.matchupSpread >= 0 ? "+" : ""}${analysis.matchupSpread.toFixed(1)} pts`
                  : "—"}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Lineup: {analysis.strategy}
                {posture ? ` · Posture: ${posture.activeMode}` : ""}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Lineup Action Items</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${
                  analysis.recommendedSwaps.length > 0 ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {analysis.recommendedSwaps.length > 0
                  ? `${analysis.recommendedSwaps.length} Swap${analysis.recommendedSwaps.length > 1 ? "s" : ""}`
                  : "Optimal"}
              </div>
              <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {analysis.closeBattles.length} close flex/bench call{analysis.closeBattles.length === 1 ? "" : "s"}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Recommended Swaps & Close Start/Sit Calls */}
      {analysis && (analysis.recommendedSwaps.length > 0 || analysis.closeBattles.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
            <h3 className="font-bold text-white text-sm">Recommended Starter Swaps</h3>
            <p className="text-xs text-slate-400 mb-3">
              Changes against your currently saved Sleeper starting lineup.
            </p>
            {analysis.recommendedSwaps.length === 0 ? (
              <div className="text-xs text-emerald-400 py-3">
                Your current Sleeper starters already match the expert optimal lineup.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {analysis.recommendedSwaps.map((sw, idx) => (
                  <div key={idx} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="font-semibold text-white truncate">
                        <span className="font-mono text-xs text-slate-400 mr-2">{sw.slot}</span>
                        <span className="text-emerald-400">Start {sw.start.asset.name}</span>
                        {sw.sit && <span className="text-slate-400 font-normal"> over {sw.sit.asset.name}</span>}
                      </div>
                      <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums shrink-0">
                        {sw.evEdge >= 0 ? "+" : ""}
                        {sw.evEdge.toFixed(1)} EV
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{sw.why}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
            <h3 className="font-bold text-white text-sm">Tightest Start / Sit Decisions</h3>
            <p className="text-xs text-slate-400 mb-3">
              Bench alternatives within 3.8 EV points of your last active starter.
            </p>
            {analysis.closeBattles.length === 0 ? (
              <div className="text-xs text-slate-500 py-3">
                Clear separation between your starters and bench this week.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {analysis.closeBattles.map((b, idx) => (
                  <div key={idx} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="font-semibold text-white truncate">
                        <span className="font-mono text-xs text-slate-400 mr-2">{b.slot}</span>
                        <span>{b.recommended.asset.name}</span>
                        <span className="text-slate-500 font-normal"> vs {b.alternative.asset.name}</span>
                      </div>
                      <span className="font-mono text-xs text-sky-400 tabular-nums shrink-0">
                        +{b.evDiff.toFixed(1)} EV
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{b.why}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Optimal Starters + Bench Table + Optional Scheme JSON */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-[#111827] border border-white/10 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-bold text-white text-sm">Optimal Starting Lineup &amp; Bench</h3>
              <p className="text-xs text-slate-400">
                Click any player row to expand last 4 weeks of snaps, targets/carries, red-zone looks, and xFP luck.
              </p>
            </div>
          </div>

          {analysis && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-slate-400">
                    <th className="py-2 px-3 font-medium">Slot</th>
                    <th className="py-2 px-2 font-medium">Player, xFP Luck &amp; Reasoning</th>
                    <th className="py-2 px-2 font-medium text-right">Snaps</th>
                    <th className="py-2 px-2 font-medium text-right hidden sm:table-cell">Usage</th>
                    <th className="py-2 px-2 font-medium text-right hidden md:table-cell">DvP</th>
                    <th className="py-2 px-2 font-medium text-right hidden lg:table-cell">Floor–Ceil</th>
                    <th className="py-2 px-2 font-medium text-right hidden xl:table-cell">SL Ref</th>
                    <th className="py-2 px-2 font-medium text-right">Expert EV</th>
                    <th className="py-2 px-3 font-medium text-right">Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {analysis.chosen.map((c, idx) =>
                    c.player ? (
                      renderPlayerRow(c.slot, c.player, true)
                    ) : (
                      <tr key={`empty-${c.slot}-${idx}`}>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{c.slot}</td>
                        <td colSpan={8} className="py-2.5 px-2 text-xs text-slate-500 italic">
                          Empty eligible slot
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
                {analysis.bench.length > 0 && (
                  <>
                    <thead>
                      <tr className="border-y border-white/10 bg-[#0B0F17]/80 text-xs text-slate-400">
                        <th colSpan={9} className="py-2 px-3 font-semibold">
                          Bench &amp; Sit Candidates
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {analysis.bench.map((b) => renderPlayerRow("BN", b, false))}
                    </tbody>
                  </>
                )}
              </table>
            </div>
          )}
        </section>

        <section className="bg-[#111827] border border-white/10 rounded-xl p-5 flex flex-col">
          <h3 className="font-bold text-white text-sm mb-1">Defensive Scheme Matchups</h3>
          <p className="text-xs text-slate-400 mb-3">
            Built-in continuous DvP defense curves run automatically from Sleeper NFL stats. Optionally layer a custom <code className="text-emerald-400">matchups.json</code> feed from GitHub.
          </p>
          <input
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            placeholder="owner/repo"
            className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white mb-2"
          />
          <button
            type="button"
            onClick={() => void loadMatchupsJson()}
            className="bg-[#0B0F17] hover:bg-slate-800 text-slate-200 text-xs font-medium px-3 py-1.5 rounded-lg border border-white/10 mb-3 cursor-pointer"
          >
            Fetch matchups.json
          </button>
          {ghStatus && <div className="text-xs text-slate-400 mb-2">{ghStatus}</div>}

          {weeklyContext && Object.keys(weeklyContext.dvp).length > 0 && (
            <div className="mt-2 pt-3 border-t border-white/10">
              <div className="text-xs font-semibold text-white mb-2">
                Softest Defenses (Last 4 Wks DvP)
              </div>
              <div className="space-y-1.5 text-xs">
                {(["QB", "RB", "WR", "TE"] as const).map((pos) => {
                  const top3 = Object.entries(weeklyContext.dvp)
                    .map(([team, map]) => ({ team, ...map[pos] }))
                    .filter((x) => x.games > 0)
                    .sort((a, b) => a.rank - b.rank)
                    .slice(0, 3);
                  return (
                    <div key={pos} className="flex items-center justify-between gap-2">
                      <span className={`font-mono font-bold ${POS_COLOR[pos]}`}>{pos}</span>
                      <span className="font-mono text-slate-300 tabular-nums truncate">
                        {top3.map((t) => `${t.team} (+${t.deltaVsLeague})`).join(" · ")}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {matchupsData && (
            <pre className="mt-3 text-[11px] font-mono text-slate-400 bg-[#0B0F17] border border-white/10 rounded-lg p-3 overflow-auto max-h-56">
              {JSON.stringify(matchupsData, null, 2).slice(0, 1200)}
            </pre>
          )}
        </section>
      </div>
    </div>
  );
}
