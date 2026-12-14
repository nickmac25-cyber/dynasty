import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { POS } from "../../lib/dynastyEngine";
import { analyzeTeamPositionalRooms, evaluateTeamPosture } from "../../lib/leagueAnalysis";

export function PowerAuditView() {
  const { teams, viewRid, playoffOdds, activeLeague, market, postureOverride } = useDynasty();
  const [expandedRid, setExpandedRid] = useState<number | null>(null);
  const [sortBy, setSortBy] = useState<"playoff" | "starter" | "total" | "y3">("playoff");

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const posture = useMemo(
    () => (me ? evaluateTeamPosture(me, teams, playoffOdds, postureOverride) : null),
    [me, teams, playoffOdds, postureOverride]
  );

  const oddsByRid = useMemo(
    () => new Map(playoffOdds.map((o) => [o.rid, o])),
    [playoffOdds]
  );

  const sortedByY3 = useMemo(() => [...teams].sort((a, b) => b.y3 - a.y3), [teams]);

  const sortedTeams = useMemo(() => {
    return [...teams].sort((a, b) => {
      if (sortBy === "starter") return b.starterV - a.starterV;
      if (sortBy === "total") return b.totalV - a.totalV;
      if (sortBy === "y3") return b.y3 - a.y3;
      const oa = oddsByRid.get(a.rid);
      const ob = oddsByRid.get(b.rid);
      return (ob?.playoffPct ?? 0) - (oa?.playoffPct ?? 0) || b.starterV - a.starterV;
    });
  }, [teams, sortBy, oddsByRid]);

  const chartData = useMemo(() => {
    const topTeam = sortedByY3[0];
    if (!me || !teams.length || !topTeam) return null;
    const avg = (k: "totalV" | "y1" | "y2" | "y3") =>
      Math.round(teams.reduce((s, t) => s + t[k], 0) / teams.length);
    const series = [
      { label: me.name, color: "#10b981", pts: [me.totalV, me.y1, me.y2, me.y3] },
      { label: "League Avg", color: "#64748b", pts: [avg("totalV"), avg("y1"), avg("y2"), avg("y3")] },
      { label: `${topTeam.name} (3-Yr Leader)`, color: "#38bdf8", pts: [topTeam.totalV, topTeam.y1, topTeam.y2, topTeam.y3] },
    ];
    const maxVal = Math.max(...series.flatMap((s) => s.pts), 1);
    return { series, maxVal };
  }, [me, teams, sortedByY3]);

  const numQbs = (market?.fmt.numQbs === 2 ? 2 : 1) as 1 | 2;
  const myRooms = useMemo(
    () => (me ? analyzeTeamPositionalRooms(me, teams, activeLeague, numQbs) : null),
    [me, teams, activeLeague, numQbs]
  );

  if (!me || !posture || !myRooms) return null;

  const myOdds = oddsByRid.get(me.rid);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h1 className="text-xl font-bold text-white">League Power, Monte Carlo Odds &amp; Roster Audit</h1>
          <p className="text-xs text-slate-400">
            2,500-iteration season odds, 3-year continuous age depreciation, and expandable positional room depth per franchise.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#111827] border border-white/10 rounded-lg text-xs">
          {(
            [
              { id: "playoff", label: "Playoff Odds" },
              { id: "starter", label: "Starter Val" },
              { id: "total", label: "Total Val" },
              { id: "y3", label: "3-Yr Val" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSortBy(opt.id)}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                sortBy === opt.id ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top Franchise Audit KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-white/10 rounded-xl p-4">
          <div className="text-xs text-slate-400">Dynasty Value Rank</div>
          <div className="text-xl font-mono font-bold text-white tabular-nums mt-1">
            #{posture.totalRank} / {teams.length}
          </div>
          <div className="text-xs text-emerald-400 font-mono tabular-nums mt-0.5">
            {me.totalV.toLocaleString()} total
          </div>
        </div>

        <div className="bg-[#111827] border border-white/10 rounded-xl p-4">
          <div className="text-xs text-slate-400">Optimal Starter Rank</div>
          <div className="text-xl font-mono font-bold text-white tabular-nums mt-1">
            #{posture.starterRank} / {teams.length}
          </div>
          <div className="text-xs text-emerald-400 font-mono tabular-nums mt-0.5">
            {me.starterV.toLocaleString()} lineup val
          </div>
        </div>

        <div className="bg-[#111827] border border-white/10 rounded-xl p-4">
          <div className="text-xs text-slate-400">Weighted Age &amp; Retention</div>
          <div className="text-xl font-mono font-bold text-white tabular-nums mt-1">
            {me.wAge.toFixed(1)} yrs
          </div>
          <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
            {me.cliffCount} past cliff · {me.totalV ? Math.round((me.y3 / me.totalV) * 100) : 0}% 3-yr ret
          </div>
        </div>

        <div className="bg-[#111827] border border-white/10 rounded-xl p-4">
          <div className="text-xs text-slate-400">Archetype &amp; Playoff Odds</div>
          <div className={`text-lg font-bold mt-1 ${posture.archetypeClass}`}>{posture.archetype}</div>
          <div className="text-xs text-sky-400 font-mono tabular-nums mt-0.5">
            {myOdds
              ? `${myOdds.playoffPct.toFixed(1)}% Playoffs · ${myOdds.champPct.toFixed(1)}% Title`
              : `${me.wins}-${me.losses}`}
          </div>
        </div>
      </section>

      {/* 3-Year Value Trajectory SVG + Your Positional Strength */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {chartData && (
          <section className="lg:col-span-7 bg-[#111827] border border-white/10 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-sm font-bold text-white">3-Year Value Retention Trajectory</h2>
                <p className="text-xs text-slate-400">
                  Smooth continuous positional aging curves plus owned future draft capital.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                {chartData.series.map((s) => (
                  <span key={s.label} className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="w-3 h-0.5 inline-block" style={{ backgroundColor: s.color }} />
                    <span>{s.label}</span>
                  </span>
                ))}
              </div>
            </div>
            <svg viewBox="0 0 640 180" className="w-full h-44 overflow-visible">
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const y = 148 - frac * 124;
                return (
                  <g key={frac}>
                    <line x1={48} y1={y} x2={616} y2={y} stroke="#1e293b" strokeWidth={1} />
                    <text x={40} y={y + 4} textAnchor="end" fill="#64748b" fontSize={10} fontFamily="JetBrains Mono">
                      {Math.round((chartData.maxVal * frac) / 1000)}k
                    </text>
                  </g>
                );
              })}
              {["Today", "+1 Year", "+2 Years", "+3 Years"].map((lbl, idx) => {
                const x = 64 + idx * 180;
                return (
                  <text key={lbl} x={x} y={170} textAnchor="middle" fill="#94a3b8" fontSize={11}>
                    {lbl}
                  </text>
                );
              })}
              {chartData.series.map((s) => {
                const coords = s.pts.map((val, idx) => {
                  const x = 64 + idx * 180;
                  const y = 148 - (val / chartData.maxVal) * 124;
                  return `${x},${y}`;
                });
                return (
                  <g key={s.label}>
                    <polyline fill="none" stroke={s.color} strokeWidth={2.5} points={coords.join(" ")} />
                    {s.pts.map((val, idx) => {
                      const x = 64 + idx * 180;
                      const y = 148 - (val / chartData.maxVal) * 124;
                      return <circle key={idx} cx={x} cy={y} r={3.5} fill={s.color} />;
                    })}
                  </g>
                );
              })}
            </svg>
          </section>
        )}

        <section className="lg:col-span-5 bg-[#111827] border border-white/10 rounded-xl p-5">
          <h2 className="text-sm font-bold text-white">Your Positional Strength vs. League</h2>
          <p className="text-xs text-slate-400 mb-4">
            Top-3 room value scored against league average and ceiling.
          </p>
          <div className="space-y-3.5">
            {POS.map((pos) => {
              const room = myRooms[pos];
              const pct = Math.min(100, Math.round((room.top3Score / Math.max(1, room.leagueMaxTop3)) * 100));
              const tagCls =
                room.tag === "SURPLUS"
                  ? "text-emerald-400"
                  : room.tag === "NEED"
                  ? "text-rose-400"
                  : "text-slate-400";
              return (
                <div key={pos}>
                  <div className="flex justify-between text-xs mb-1 gap-2">
                    <span className="font-semibold text-white">
                      {pos} Room <span className={`ml-1.5 font-mono ${tagCls}`}>· {room.tag}</span>
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums">
                      <span className="text-emerald-400 font-bold">{room.top3Score.toLocaleString()}</span> · Avg{" "}
                      {room.leagueAvgTop3.toLocaleString()}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-[#0B0F17] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${room.tag === "NEED" ? "bg-rose-500" : "bg-emerald-500"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Unified Monte Carlo & Power Table with Expandable Positional Room Audits */}
      <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
        <div className="mb-3">
          <h2 className="text-sm font-bold text-white">
            Franchise Power Matrix &amp; Monte Carlo Season Odds
          </h2>
          <p className="text-xs text-slate-400">
            Click any franchise row to expand positional room strength bars, 3-year value trajectory, and age profile.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs text-slate-400">
                <th className="py-2.5 px-3 font-medium">Team</th>
                <th className="py-2.5 px-2 font-medium">Archetype</th>
                <th className="py-2.5 px-2 font-medium text-right">Rec (All-Play)</th>
                <th className="py-2.5 px-2 font-medium text-right hidden md:table-cell">Luck</th>
                <th className="py-2.5 px-2 font-medium text-right">Playoff %</th>
                <th className="py-2.5 px-2 font-medium text-right hidden sm:table-cell">Bye %</th>
                <th className="py-2.5 px-2 font-medium text-right">Title %</th>
                <th className="py-2.5 px-2 font-medium text-right hidden lg:table-cell">1.01 %</th>
                <th className="py-2.5 px-2 font-medium text-right">Starter Val</th>
                <th className="py-2.5 px-3 font-medium text-right hidden md:table-cell">Total Val</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {sortedTeams.map((t) => {
                const odds = oddsByRid.get(t.rid);
                const profile = evaluateTeamPosture(
                  t,
                  teams,
                  playoffOdds,
                  t.rid === me.rid ? postureOverride : "auto"
                );
                const isExp = expandedRid === t.rid;
                const rooms = isExp ? analyzeTeamPositionalRooms(t, teams, activeLeague, numQbs) : null;
                const retPct = t.totalV ? Math.round((t.y3 / t.totalV) * 100) : 0;

                return (
                  <Fragment key={t.rid}>
                    <tr
                      onClick={() => setExpandedRid(isExp ? null : t.rid)}
                      className={`hover:bg-white/[0.04] cursor-pointer transition-colors ${
                        t.rid === me.rid ? "bg-emerald-500/5" : ""
                      }`}
                    >
                      <td className="py-2.5 px-3 font-semibold text-white whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          {isExp ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          <span>{t.name}</span>
                        </span>
                      </td>
                      <td className={`py-2.5 px-2 text-xs font-semibold whitespace-nowrap ${profile.archetypeClass}`}>
                        {profile.archetype}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                        {t.wins}-{t.losses}
                        {odds ? (
                          <span className="text-sky-400 ml-1.5">
                            ({odds.allPlayW}-{odds.allPlayL})
                          </span>
                        ) : null}
                      </td>
                      <td
                        className={`py-2.5 px-2 text-right font-mono text-xs font-semibold tabular-nums hidden md:table-cell ${
                          !odds
                            ? "text-slate-500"
                            : odds.scheduleLuck >= 0.8
                            ? "text-emerald-400"
                            : odds.scheduleLuck <= -0.8
                            ? "text-rose-400"
                            : "text-slate-400"
                        }`}
                      >
                        {odds ? `${odds.scheduleLuck >= 0 ? "+" : ""}${odds.scheduleLuck.toFixed(1)}` : "—"}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold text-emerald-400 tabular-nums">
                        {odds ? `${odds.playoffPct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-300 tabular-nums hidden sm:table-cell">
                        {odds ? `${odds.byePct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-semibold text-amber-400 tabular-nums">
                        {odds ? `${odds.champPct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-xs text-purple-400 tabular-nums hidden lg:table-cell">
                        {odds ? `${odds.topPickPct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold text-white tabular-nums">
                        {t.starterV.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-300 tabular-nums hidden md:table-cell">
                        {t.totalV.toLocaleString()}
                      </td>
                    </tr>
                    {isExp && rooms && (
                      <tr className="bg-[#0B0F17]">
                        <td colSpan={10} className="px-4 py-4 border-t border-white/[0.08]">
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {POS.map((pos) => {
                                const rm = rooms[pos];
                                const pct = Math.min(
                                  100,
                                  Math.round((rm.top3Score / Math.max(1, rm.leagueMaxTop3)) * 100)
                                );
                                return (
                                  <div key={pos} className="bg-[#111827] border border-white/[0.06] rounded-lg p-3">
                                    <div className="flex items-center justify-between text-xs mb-1.5">
                                      <span className="font-bold text-white">
                                        {pos}{" "}
                                        <span
                                          className={`ml-1 font-mono ${
                                            rm.tag === "SURPLUS"
                                              ? "text-emerald-400"
                                              : rm.tag === "NEED"
                                              ? "text-rose-400"
                                              : "text-slate-400"
                                          }`}
                                        >
                                          · {rm.tag}
                                        </span>
                                      </span>
                                      <span className="font-mono text-slate-300 tabular-nums">
                                        {rm.top3Score.toLocaleString()}
                                      </span>
                                    </div>
                                    <div className="w-full h-1.5 bg-[#0B0F17] rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          rm.tag === "NEED" ? "bg-rose-500" : "bg-emerald-500"
                                        }`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="lg:col-span-5 bg-[#111827] border border-white/[0.06] rounded-lg p-3.5 space-y-2 text-xs">
                              <div className="flex justify-between font-mono tabular-nums">
                                <span className="text-slate-400">Weighted Core Age</span>
                                <span className="text-white font-semibold">
                                  {t.wAge.toFixed(1)}y ({t.cliffCount} past cliff)
                                </span>
                              </div>
                              <div className="flex justify-between font-mono tabular-nums">
                                <span className="text-slate-400">Draft Pick Capital</span>
                                <span className="text-purple-400 font-semibold">
                                  {t.picksV.toLocaleString()} ({t.picksOnly.length} picks)
                                </span>
                              </div>
                              <div className="flex justify-between font-mono tabular-nums pt-1 border-t border-white/[0.06]">
                                <span className="text-slate-400">3-Year Trajectory</span>
                                <span className="text-sky-400 font-semibold">
                                  {t.totalV.toLocaleString()} → {t.y3.toLocaleString()} ({retPct}%)
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
