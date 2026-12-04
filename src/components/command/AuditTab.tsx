import { useMemo } from "react";
import { useDynasty } from "../../context/DynastyContext";
import { POS } from "../../lib/dynastyEngine";

export function AuditTab() {
  const { teams, viewRid, playoffOdds } = useDynasty();
  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const rankedTotal = useMemo(() => [...teams].sort((a, b) => b.totalV - a.totalV), [teams]);
  const rankedStart = useMemo(() => [...teams].sort((a, b) => b.starterV - a.starterV), [teams]);

  if (!me) return null;

  const totRank = rankedTotal.findIndex((t) => t.rid === me.rid) + 1;
  const stRank = rankedStart.findIndex((t) => t.rid === me.rid) + 1;
  const myOdds = playoffOdds.find((o) => o.rid === me.rid);

  const arch =
    stRank <= Math.max(2, Math.floor(teams.length / 3)) && me.wAge <= 26.8
      ? "Dynasty Juggernaut"
      : stRank <= Math.ceil(teams.length / 2)
      ? "Win-Now Contender"
      : me.wAge < 25.8
      ? "Young Rebuilder"
      : "Retooling";

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Dynasty Value Rank</div>
          <div className="text-xl font-mono font-bold text-white mt-1">
            #{totRank} / {teams.length}
          </div>
          <div className="text-xs text-emerald-400 font-mono mt-0.5">
            {me.totalV.toLocaleString()} total
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Optimal Starter Rank</div>
          <div className="text-xl font-mono font-bold text-white mt-1">
            #{stRank} / {teams.length}
          </div>
          <div className="text-xs text-emerald-400 font-mono mt-0.5">
            {me.starterV.toLocaleString()} lineup val
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Weighted Age</div>
          <div className="text-xl font-mono font-bold text-white mt-1">{me.wAge.toFixed(1)} yrs</div>
          <div className="text-xs text-slate-400 mt-0.5">{me.cliffCount} past age cliff</div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Archetype &amp; Playoff Odds</div>
          <div className="text-lg font-bold text-white mt-1">{arch}</div>
          <div className="text-xs text-sky-400 font-mono mt-0.5">
            {myOdds ? `${myOdds.playoffPct}% Playoffs · ${myOdds.champPct}% Title` : `${me.wins}-${me.losses}`}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <h3 className="font-bold text-white text-sm">League Power Rankings</h3>
          <p className="text-xs text-slate-400 mb-3">
            Total asset portfolio (players + picks) alongside position-locked optimal starters.
          </p>
          <div className="divide-y divide-slate-800/80">
            {rankedTotal.map((t, i) => (
              <div
                key={t.rid}
                className={`py-2.5 px-2 flex items-center justify-between text-xs ${
                  t.rid === me.rid ? "bg-emerald-500/10 rounded-lg" : ""
                }`}
              >
                <div className="min-w-0 truncate">
                  <span className="font-mono font-bold text-slate-400 mr-2">#{i + 1}</span>
                  <span className="font-semibold text-white">{t.name}</span>
                  <span className="text-slate-500 ml-2 font-mono">
                    ({t.wins}-{t.losses})
                  </span>
                </div>
                <div className="font-mono shrink-0">
                  <span className="text-emerald-400 font-bold">{t.totalV.toLocaleString()}</span>
                  <span className="text-slate-500 ml-2">({t.starterV.toLocaleString()} start)</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <h3 className="font-bold text-white text-sm">Positional Strength vs. League Average</h3>
          <p className="text-xs text-slate-400 mb-4">Top-3 room value at each position compared to league mean.</p>
          <div className="space-y-4">
            {POS.map((pos) => {
              const teamScores = teams.map((t) =>
                t.byPos[pos].slice(0, 3).reduce((s, p) => s + p.v, 0)
              );
              const maxV = Math.max(...teamScores, 1);
              const avgV = Math.round(teamScores.reduce((s, v) => s + v, 0) / Math.max(1, teamScores.length));
              const myV = me.byPos[pos].slice(0, 3).reduce((s, p) => s + p.v, 0);
              return (
                <div key={pos}>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold text-white">{pos} Room</span>
                    <span className="font-mono text-slate-400">
                      You: <span className="text-emerald-400 font-bold">{myV.toLocaleString()}</span> · Avg:{" "}
                      {avgV.toLocaleString()}
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-[#090d16] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full"
                      style={{ width: `${Math.round((myV / maxV) * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
