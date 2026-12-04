import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw, Search } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import {
  analyzeWaivers,
  type WaiverAngle,
  type WaiverCandidate,
  type WaiverMode,
} from "../../lib/waiverEngine";

const POS_COLOR: Record<string, string> = {
  QB: "text-rose-400",
  RB: "text-emerald-400",
  WR: "text-sky-400",
  TE: "text-amber-400",
};

const TIER_COLOR: Record<WaiverCandidate["tierLabel"], string> = {
  "Priority Add": "text-emerald-400",
  "Strong Target": "text-sky-400",
  "Upside Stash": "text-amber-400",
  Streamer: "text-slate-300",
};

export function WaiverTab() {
  const {
    activeLeague,
    teams,
    rosters,
    viewRid,
    market,
    news,
    playoffOdds,
    selectedWeek,
    setSelectedWeek,
    weeklyContext,
    weeklyLoading,
    refreshWeeklyContext,
    refreshNews,
  } = useDynasty();

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const [modeOverride, setModeOverride] = useState<WaiverMode>("auto");
  const [posFilter, setPosFilter] = useState<string>("ALL");
  const [angleFilter, setAngleFilter] = useState<WaiverAngle>("ALL");
  const [sortBy, setSortBy] = useState<"score" | "snaps" | "proj" | "val" | "adds">("score");
  const [search, setSearch] = useState<string>("");
  const [expandedSid, setExpandedSid] = useState<string | null>(null);

  const analysis = useMemo(() => {
    if (!me || !activeLeague || !market) return null;
    return analyzeWaivers({
      me,
      teams,
      rosters,
      league: activeLeague,
      market,
      weekly: weeklyContext,
      news,
      playoffOdds,
      modeOverride,
    });
  }, [me, teams, rosters, activeLeague, market, weeklyContext, news, playoffOdds, modeOverride]);

  const filteredCandidates = useMemo(() => {
    if (!analysis) return [];
    const q = search.trim().toLowerCase();
    const list = analysis.candidates.filter((c) => {
      if (posFilter !== "ALL" && c.pos !== posFilter) return false;
      if (angleFilter !== "ALL" && !c.angles.includes(angleFilter)) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.team.toLowerCase().includes(q)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "snaps") return (b.snapPctLatest ?? -1) - (a.snapPctLatest ?? -1);
      if (sortBy === "proj") return b.projPts - a.projPts;
      if (sortBy === "val") return b.dynastyVal - a.dynastyVal;
      if (sortBy === "adds") return b.adds24h - a.adds24h;
      return b.waiverScore - a.waiverScore;
    });
  }, [analysis, posFilter, angleFilter, search, sortBy]);

  if (!me || !activeLeague || !analysis) return null;

  const handleRefreshAll = async () => {
    await Promise.all([refreshWeeklyContext(true), refreshNews()]);
  };

  return (
    <div className="space-y-6">
      {/* Waiver Strategy Header & Positional Needs */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div>
            <h2 className="text-lg font-bold text-white">Deep Waiver Wire Lab &amp; Move Planner</h2>
            <p className="text-xs text-slate-400 mt-0.5">{analysis.modeReason}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#090d16] border border-slate-800 rounded-lg">
              {(["auto", "win-now", "retool", "rebuild"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModeOverride(m)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    modeOverride === m
                      ? "bg-emerald-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {m === "auto"
                    ? `Auto (${analysis.detectedMode})`
                    : m === "win-now"
                    ? "Win Now"
                    : m === "retool"
                    ? "Retool"
                    : "Rebuild"}
                </button>
              ))}
            </div>
            <select
              value={selectedWeek}
              onChange={(e) => setSelectedWeek(Number(e.target.value))}
              className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              {Array.from({ length: 18 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  Week {w}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handleRefreshAll()}
              disabled={weeklyLoading}
              className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${weeklyLoading ? "animate-spin" : ""}`} />
              {weeklyLoading ? "Syncing..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Positional Need Audit */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4">
          {analysis.needSummaries.map((n) => (
            <div key={n.pos}>
              <div className="flex items-center justify-between">
                <span className={`font-mono text-xs font-bold ${POS_COLOR[n.pos]}`}>{n.pos} Room</span>
                <span
                  className={`text-xs font-semibold ${
                    n.starterGrade === "Thin"
                      ? "text-rose-400"
                      : n.starterGrade === "Average"
                      ? "text-amber-400"
                      : "text-emerald-400"
                  }`}
                >
                  {n.starterGrade}
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-1">{n.note}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Recommended Concrete Moves + Free Roster Moves */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="font-bold text-white text-sm">Recommended Waiver Moves &amp; FAAB Bids</h3>
            <p className="text-xs text-slate-400">
              Exact Add/Drop pairings calibrated to your {analysis.activeMode} posture, usage surges, and expendable bench spots.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-800/80">
          {analysis.freeSlotAlerts.map((alert, idx) => (
            <div key={`free-${idx}`} className="py-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-sky-400">{alert.headline}</div>
                <span className="font-mono text-xs text-sky-300 tabular-nums">
                  {alert.priority} · Est. {alert.faabPct}% FAAB
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{alert.whySummary}</p>
            </div>
          ))}

          {analysis.topMoves.length === 0 ? (
            <div className="py-4 text-xs text-slate-500">
              No clear waiver upgrades beat your current active roster spots.
            </div>
          ) : (
            analysis.topMoves.map((mv, idx) => (
              <div key={mv.addPlayer?.sid || idx} className="py-3.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono text-xs text-slate-500 tabular-nums">0{idx + 1}.</span>
                    <span className="font-semibold text-white">{mv.headline}</span>
                    <span className="text-xs text-slate-400">· {mv.moveType}</span>
                  </div>
                  <div className="font-mono text-xs tabular-nums flex items-center gap-3">
                    <span className={mv.netProjGain >= 0 ? "text-emerald-400" : "text-slate-400"}>
                      {mv.netProjGain >= 0 ? "+" : ""}
                      {mv.netProjGain.toFixed(1)} wk pts
                    </span>
                    <span className={mv.netDynastyGain >= 0 ? "text-sky-400" : "text-slate-400"}>
                      {mv.netDynastyGain >= 0 ? "+" : ""}
                      {mv.netDynastyGain.toLocaleString()} val
                    </span>
                    <span className="font-bold text-amber-300">Bid {mv.faabPct}% FAAB</span>
                  </div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{mv.whySummary}</p>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Deep Free Agent Scouting Table & Drop Candidates */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-[#111827] border border-slate-800 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-bold text-white text-sm">Free Agent Scouting Board</h3>
              <p className="text-xs text-slate-400">
                Click any player to inspect 4-week snaps, targets/carries, red-zone usage, and full scouting rationale.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search player or team..."
                  className="bg-[#090d16] border border-slate-700 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-white w-44"
                />
              </div>
              <select
                value={posFilter}
                onChange={(e) => setPosFilter(e.target.value)}
                className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="ALL">All Pos</option>
                <option value="RB">RB</option>
                <option value="WR">WR</option>
                <option value="QB">QB</option>
                <option value="TE">TE</option>
              </select>
              <select
                value={angleFilter}
                onChange={(e) => setAngleFilter(e.target.value as WaiverAngle)}
                className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="ALL">All Angles</option>
                <option value="starter">Immediate Starters</option>
                <option value="breakout">Snap / Usage Breakouts</option>
                <option value="handcuff">Handcuffs &amp; Backfields</option>
                <option value="youth">Youth Upside (≤24y)</option>
                <option value="injury">IR / Injury Stashes</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="score">Sort: Waiver Score</option>
                <option value="snaps">Sort: Latest Snap %</option>
                <option value="proj">Sort: Week {selectedWeek} Proj</option>
                <option value="val">Sort: Dynasty Value</option>
                <option value="adds">Sort: 24h Sleeper Adds</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-2 px-3 font-medium">Player &amp; Why</th>
                  <th className="py-2 px-2 font-medium text-right">Snaps</th>
                  <th className="py-2 px-2 font-medium text-right hidden sm:table-cell">L4W PPG</th>
                  <th className="py-2 px-2 font-medium text-right">Wk {selectedWeek}</th>
                  <th className="py-2 px-2 font-medium text-right hidden md:table-cell">Value</th>
                  <th className="py-2 px-2 font-medium text-right">FAAB</th>
                  <th className="py-2 px-3 font-medium text-right">Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredCandidates.slice(0, 35).map((c) => {
                  const isExp = expandedSid === c.sid;
                  const snapDisplay =
                    c.snapPctLatest !== null
                      ? `${c.snapPctLatest}%${
                          c.snapDelta !== null && Math.abs(c.snapDelta) >= 6
                            ? ` (${c.snapDelta > 0 ? "+" : ""}${c.snapDelta}%)`
                            : ""
                        }`
                      : "—";
                  return (
                    <Fragment key={c.sid}>
                      <tr
                        onClick={() => setExpandedSid(isExp ? null : c.sid)}
                        className="hover:bg-slate-800/35 cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 px-3 min-w-[200px]">
                          <div className="flex items-center gap-2">
                            {isExp ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            )}
                            <span className={`font-mono text-xs font-bold ${POS_COLOR[c.pos]}`}>{c.pos}</span>
                            <span className="font-semibold text-white truncate">{c.name}</span>
                            <span className="text-xs text-slate-500 whitespace-nowrap">
                              {c.team}
                              {c.age ? ` · ${c.age}y` : ""}
                              {c.injuryStatus ? ` · ${c.injuryStatus}` : ""}
                            </span>
                          </div>
                          <div className="text-xs text-slate-400 truncate mt-0.5 pl-5 max-w-md">
                            {c.tags.length > 0 ? c.tags.slice(0, 4).join(" · ") : c.whySummary}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                          {snapDisplay}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-300 tabular-nums hidden sm:table-cell">
                          {c.recentAvg !== null ? c.recentAvg.toFixed(1) : "—"}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs text-emerald-400 font-semibold tabular-nums">
                          {c.projPts.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-300 tabular-nums hidden md:table-cell">
                          {c.dynastyVal.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-xs text-amber-300 tabular-nums">
                          {c.faabPct}%
                        </td>
                        <td className={`py-2.5 px-3 text-right font-mono text-xs font-bold tabular-nums ${TIER_COLOR[c.tierLabel]}`}>
                          {c.waiverScore.toFixed(0)}
                        </td>
                      </tr>
                      {isExp && (
                        <tr className="bg-[#090d16]">
                          <td colSpan={7} className="px-4 py-3 border-t border-slate-800/70">
                            <div className="text-xs text-slate-200 mb-2 leading-relaxed">
                              <span className="font-semibold text-emerald-400">{c.tierLabel}: </span>
                              {c.whySummary}
                            </div>
                            <div className="flex flex-wrap gap-4 text-xs text-slate-400 font-mono tabular-nums mb-2">
                              <span>Dynasty Val: {c.dynastyVal.toLocaleString()}</span>
                              <span>3-Yr Val: {c.yr3Val.toLocaleString()}</span>
                              <span>24h Sleeper Adds: +{c.adds24h.toLocaleString()}</span>
                              <span>
                                Opp: {c.opponent ? `vs ${c.opponent}${c.dvp ? ` (#${c.dvp.rank} DvP)` : ""}` : "Bye / FA"}
                              </span>
                            </div>
                            {c.recentGames.length > 0 ? (
                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs font-mono tabular-nums border-t border-slate-800/70">
                                  <thead>
                                    <tr className="text-slate-500">
                                      <th className="py-1.5 pr-3 font-medium">Week</th>
                                      <th className="py-1.5 px-2 font-medium">Opp</th>
                                      <th className="py-1.5 px-2 font-medium text-right">Snaps</th>
                                      <th className="py-1.5 px-2 font-medium text-right">Usage</th>
                                      <th className="py-1.5 px-2 font-medium text-right">RZ</th>
                                      <th className="py-1.5 pl-2 font-medium text-right">Pts</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-800/40 text-slate-300">
                                    {c.recentGames.map((g) => (
                                      <tr key={g.week}>
                                        <td className="py-1.5 pr-3">Wk {g.week}</td>
                                        <td className="py-1.5 px-2">{g.opponent ? `vs ${g.opponent}` : "—"}</td>
                                        <td className="py-1.5 px-2 text-right">
                                          {g.snapPct !== null ? `${g.snapPct}% (${g.offSnaps}/${g.tmOffSnaps})` : "—"}
                                        </td>
                                        <td className="py-1.5 px-2 text-right">
                                          {c.pos === "QB"
                                            ? `${g.passAtt} att · ${g.passYds} yd · ${g.passTds} TD`
                                            : c.pos === "RB"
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
                              <div className="text-xs text-slate-500">
                                No active snap/game log recorded over the past 4 weeks.
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {filteredCandidates.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-xs text-slate-500">
                      No unrostered free agents match the active position/angle filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Drop Candidates / Roster Cloggers Audit */}
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col">
          <h3 className="font-bold text-white text-sm mb-1">Expendable Spots (Drop Candidates)</h3>
          <p className="text-xs text-slate-400 mb-3">
            Lowest-leverage active bench assets ranked by drop readiness.
          </p>
          <div className="divide-y divide-slate-800/80">
            {analysis.dropCandidates.map((d, idx) => (
              <div key={d.asset.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="truncate">
                    <span className="font-mono text-slate-500 mr-1.5">{idx + 1}.</span>
                    <span className={`font-mono font-bold mr-1.5 ${POS_COLOR[d.asset.pos]}`}>{d.asset.pos}</span>
                    <span className="font-semibold text-white">{d.asset.name}</span>
                  </div>
                  <span className="font-mono text-slate-400 tabular-nums shrink-0">
                    {d.asset.v.toLocaleString()} val
                  </span>
                </div>
                <div className="text-xs text-slate-400">{d.whyDrop}</div>
              </div>
            ))}
            {analysis.dropCandidates.length === 0 && (
              <div className="py-4 text-xs text-slate-500">No clear drop candidates found.</div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
