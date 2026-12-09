import { useMemo } from "react";
import { useDynasty } from "../../context/DynastyContext";
import { POS } from "../../lib/dynastyEngine";
import { analyzeTeamPositionalRooms, evaluateTeamPosture } from "../../lib/leagueAnalysis";

export function AuditTab() {
  const { teams, viewRid, playoffOdds, activeLeague, market, postureOverride } = useDynasty();
  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const rankedTotal = useMemo(() => [...teams].sort((a, b) => b.totalV - a.totalV), [teams]);
  const rankedStart = useMemo(() => [...teams].sort((a, b) => b.starterV - a.starterV), [teams]);

  const posture = useMemo(
    () => (me ? evaluateTeamPosture(me, teams, playoffOdds, postureOverride) : null),
    [me, teams, playoffOdds, postureOverride]
  );

  const posRooms = useMemo(() => {
    if (!me) return null;
    const numQbs = (market?.fmt.numQbs === 2 ? 2 : 1) as 1 | 2;
    return analyzeTeamPositionalRooms(me, teams, activeLeague, numQbs);
  }, [me, teams, activeLeague, market?.fmt.numQbs]);

  if (!me || !posture || !posRooms) return null;

  const myOdds = playoffOdds.find((o) => o.rid === me.rid);

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Dynasty Value Rank</div>
          <div className="text-xl font-mono font-bold text-white tabular-nums mt-1">
            #{posture.totalRank} / {teams.length}
          </div>
          <div className="text-xs text-emerald-400 font-mono tabular-nums mt-0.5">
            {me.totalV.toLocaleString()} total
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Optimal Starter Rank</div>
          <div className="text-xl font-mono font-bold text-white tabular-nums mt-1">
            #{posture.starterRank} / {teams.length}
          </div>
          <div className="text-xs text-emerald-400 font-mono tabular-nums mt-0.5">
            {me.starterV.toLocaleString()} lineup val
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Weighted Age</div>
          <div className="text-xl font-mono font-bold text-white tabular-nums mt-1">
            {me.wAge.toFixed(1)} yrs
          </div>
          <div className="text-xs text-slate-400 mt-0.5">{me.cliffCount} past age cliff</div>
        </div>

        <div className="bg-[#111827] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Archetype &amp; Playoff Odds</div>
          <div className={`text-lg font-bold mt-1 ${posture.archetypeClass}`}>{posture.archetype}</div>
          <div className="text-xs text-sky-400 font-mono tabular-nums mt-0.5">
            {myOdds
              ? `${myOdds.playoffPct.toFixed(1)}% Playoffs · ${myOdds.champPct.toFixed(1)}% Title`
              : `${me.wins}-${me.losses}`}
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
            {rankedTotal.map((t, i) => {
              const stRank = rankedStart.findIndex((x) => x.rid === t.rid) + 1;
              return (
                <div
                  key={t.rid}
                  className={`py-2.5 px-2 flex items-center justify-between text-xs gap-2 ${
                    t.rid === me.rid ? "bg-emerald-500/10 rounded-lg" : ""
                  }`}
                >
                  <div className="min-w-0 truncate">
                    <span className="font-mono font-bold text-slate-400 mr-2">#{i + 1}</span>
                    <span className="font-semibold text-white">{t.name}</span>
                    <span className="text-slate-500 ml-2 font-mono">
                      ({t.wins}-{t.losses} · St #{stRank})
                    </span>
                  </div>
                  <div className="font-mono tabular-nums shrink-0">
                    <span className="text-emerald-400 font-bold">{t.totalV.toLocaleString()}</span>
                    <span className="text-slate-500 ml-2">({t.starterV.toLocaleString()} start)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <h3 className="font-bold text-white text-sm">Positional Strength vs. League Average</h3>
          <p className="text-xs text-slate-400 mb-4">
            Top-3 room value and starter core depth scored with the unified league model.
          </p>
          <div className="space-y-4">
            {POS.map((pos) => {
              const room = posRooms[pos];
              const pct = Math.min(100, Math.round((room.top3Score / Math.max(1, room.leagueMaxTop3)) * 100));
              const tagCls =
                room.tag === "SURPLUS"
                  ? "text-emerald-400"
                  : room.tag === "NEED"
                  ? "text-rose-400"
                  : "text-slate-400";
              return (
                <div key={pos}>
                  <div className="flex justify-between text-xs mb-1.5 gap-2">
                    <span className="font-semibold text-white">
                      {pos} Room <span className={`ml-1.5 font-mono ${tagCls}`}>· {room.tag}</span>
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums">
                      You: <span className="text-emerald-400 font-bold">{room.top3Score.toLocaleString()}</span> · Avg:{" "}
                      {room.leagueAvgTop3.toLocaleString()}
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-[#090d16] rounded-full overflow-hidden">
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
    </div>
  );
}
