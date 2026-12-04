import { useMemo, useState } from "react";
import { useDynasty } from "../../context/DynastyContext";

export function PowerMatrixView() {
  const { teams, viewRid, playoffOdds } = useDynasty();
  const [sub, setSub] = useState<"matrix" | "age" | "odds">("matrix");

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);
  const sortedByStart = useMemo(() => [...teams].sort((a, b) => b.starterV - a.starterV), [teams]);
  const sortedByY3 = useMemo(() => [...teams].sort((a, b) => b.y3 - a.y3), [teams]);
  const sortedOdds = useMemo(
    () => [...playoffOdds].sort((a, b) => b.playoffPct - a.playoffPct || b.expectedWins - a.expectedWins),
    [playoffOdds]
  );

  const medStart = useMemo(() => {
    const vals = [...teams].map((t) => t.starterV).sort((a, b) => a - b);
    return vals[Math.floor(vals.length / 2)] || 1;
  }, [teams]);

  // SVG 3-year trajectory points for My Team vs League Average vs Top Y3 Team
  const chartData = useMemo(() => {
    const topTeam = sortedByY3[0];
    if (!me || !teams.length || !topTeam) return null;
    const avg = (k: "totalV" | "y1" | "y2" | "y3") =>
      Math.round(teams.reduce((s, t) => s + t[k], 0) / teams.length);
    const series = [
      {
        label: me.name,
        color: "#10b981",
        pts: [me.totalV, me.y1, me.y2, me.y3],
      },
      {
        label: "League Avg",
        color: "#64748b",
        pts: [avg("totalV"), avg("y1"), avg("y2"), avg("y3")],
      },
      {
        label: `${topTeam.name} (3-Yr Leader)`,
        color: "#38bdf8",
        pts: [topTeam.totalV, topTeam.y1, topTeam.y2, topTeam.y3],
      },
    ];
    const maxVal = Math.max(...series.flatMap((s) => s.pts), 1);
    return { series, maxVal };
  }, [me, teams, sortedByY3]);

  if (!me) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h1 className="text-xl font-bold text-white">Power Matrix, Age Curves &amp; Playoff Odds</h1>
          <p className="text-xs text-slate-400">
            Contender archetypes, 3-year positional depreciation, and 2,500-iteration Monte Carlo season simulation.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSub("matrix")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              sub === "matrix"
                ? "bg-emerald-600 text-white"
                : "bg-[#111827] text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            Contender Matrix
          </button>
          <button
            type="button"
            onClick={() => setSub("odds")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              sub === "odds"
                ? "bg-emerald-600 text-white"
                : "bg-[#111827] text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            Monte Carlo Playoff Odds &amp; Luck
          </button>
          <button
            type="button"
            onClick={() => setSub("age")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              sub === "age"
                ? "bg-emerald-600 text-white"
                : "bg-[#111827] text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            3-Year Age Curve Forecast
          </button>
        </div>
      </div>

      {sub === "matrix" && (
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-2.5 px-3 font-medium">Rank</th>
                <th className="py-2.5 px-3 font-medium">Team</th>
                <th className="py-2.5 px-3 font-medium">Archetype</th>
                <th className="py-2.5 px-3 font-medium text-right">Optimal Starter</th>
                <th className="py-2.5 px-3 font-medium text-right">Total Value</th>
                <th className="py-2.5 px-3 font-medium text-right">Weighted Age</th>
                <th className="py-2.5 px-3 font-medium text-right">Past Cliff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sortedByStart.map((t, i) => {
                const isContender = t.starterV >= medStart;
                const isYoung = t.wAge < 26.2;
                const arch =
                  isContender && isYoung
                    ? { label: "Dynasty Juggernaut", cls: "text-emerald-400" }
                    : isContender
                    ? { label: "Win-Now Contender", cls: "text-amber-400" }
                    : isYoung
                    ? { label: "Young Rebuilder", cls: "text-sky-400" }
                    : { label: "Aging Pretender", cls: "text-rose-400" };
                return (
                  <tr
                    key={t.rid}
                    className={`hover:bg-slate-800/30 ${t.rid === me.rid ? "bg-emerald-500/5" : ""}`}
                  >
                    <td className="py-2.5 px-3 font-mono text-slate-400">#{i + 1}</td>
                    <td className="py-2.5 px-3 font-semibold text-white">{t.name}</td>
                    <td className={`py-2.5 px-3 font-semibold ${arch.cls}`}>{arch.label}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-white">
                      {t.starterV.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                      {t.totalV.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-200">{t.wAge.toFixed(1)}y</td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono text-xs ${
                        t.cliffCount >= 3 ? "text-rose-400 font-bold" : "text-slate-400"
                      }`}
                    >
                      {t.cliffCount} core
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {sub === "odds" && (
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 overflow-x-auto space-y-4">
          <p className="text-xs text-slate-400">
            Combines true All-Play record and schedule luck with 2,500 Monte Carlo remaining-season simulations.
          </p>
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-2.5 px-3 font-medium">Team</th>
                <th className="py-2.5 px-2 font-medium text-right">Record</th>
                <th className="py-2.5 px-2 font-medium text-right">All-Play</th>
                <th className="py-2.5 px-2 font-medium text-right">Luck</th>
                <th className="py-2.5 px-2 font-medium text-right">Playoff %</th>
                <th className="py-2.5 px-2 font-medium text-right">Bye %</th>
                <th className="py-2.5 px-2 font-medium text-right">Title %</th>
                <th className="py-2.5 px-3 font-medium text-right">1.01 Odds</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sortedOdds.map((row) => (
                <tr
                  key={row.rid}
                  className={`hover:bg-slate-800/30 ${row.rid === me.rid ? "bg-emerald-500/5" : ""}`}
                >
                  <td className="py-2.5 px-3 font-semibold text-white">{row.name}</td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-300">
                    {row.actualWins}-{row.actualLosses}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-sky-400">
                    {row.allPlayW}-{row.allPlayL}
                  </td>
                  <td
                    className={`py-2.5 px-2 text-right font-mono font-semibold ${
                      row.scheduleLuck >= 0.8
                        ? "text-emerald-400"
                        : row.scheduleLuck <= -0.8
                        ? "text-rose-400"
                        : "text-slate-400"
                    }`}
                  >
                    {row.scheduleLuck >= 0 ? "+" : ""}
                    {row.scheduleLuck.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono font-bold text-emerald-400">
                    {row.playoffPct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-slate-300">
                    {row.byePct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono font-semibold text-amber-400">
                    {row.champPct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-purple-400">
                    {row.topPickPct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {sub === "age" && (
        <div className="space-y-6">
          {chartData && (
            <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-bold text-white">3-Year Value Retention Trajectory</h2>
                  <p className="text-xs text-slate-400">
                    Models positional aging curves (QB 34, RB 26, WR 29, TE 30) plus owned draft capital.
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
                      <polyline
                        fill="none"
                        stroke={s.color}
                        strokeWidth={2.5}
                        points={coords.join(" ")}
                      />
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

          <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-2.5 px-3 font-medium">Team</th>
                  <th className="py-2.5 px-3 font-medium text-right">Today</th>
                  <th className="py-2.5 px-3 font-medium text-right">+1 Year</th>
                  <th className="py-2.5 px-3 font-medium text-right">+2 Years</th>
                  <th className="py-2.5 px-3 font-medium text-right">+3 Years</th>
                  <th className="py-2.5 px-3 font-medium text-right">Retention</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {sortedByY3.map((t) => {
                  const ret = t.totalV ? Math.round((t.y3 / t.totalV) * 100) : 0;
                  return (
                    <tr
                      key={t.rid}
                      className={`hover:bg-slate-800/30 ${t.rid === me.rid ? "bg-emerald-500/5" : ""}`}
                    >
                      <td className="py-2.5 px-3 font-semibold text-white">{t.name}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{t.totalV.toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300">{t.y1.toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300">{t.y2.toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-400">
                        {t.y3.toLocaleString()}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-semibold ${
                          ret >= 82 ? "text-emerald-400" : ret < 72 ? "text-rose-400" : "text-amber-300"
                        }`}
                      >
                        {ret}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
