import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { findSmartTrades, type TradeScanFilter } from "../../lib/tradeEngine";

export function TradeFinderTab() {
  const {
    teams,
    viewRid,
    activeLeague,
    playoffOdds,
    annotations,
    nflState,
    selectedWeek,
    postureOverride,
    loadTradeIntoCalculator,
  } = useDynasty();

  const [mode, setMode] = useState<TradeScanFilter>("all");
  const [respectBlock, setRespectBlock] = useState<boolean>(true);
  const [hasScanned, setHasScanned] = useState<boolean>(true);

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const scanResult = useMemo(() => {
    if (!hasScanned || !me || !activeLeague) return null;
    return findSmartTrades({
      me,
      teams,
      league: activeLeague,
      playoffOdds,
      annotations,
      nflState,
      selectedWeek,
      postureOverride,
      filter: mode,
      respectUntouchables: respectBlock,
      ignoreDeadline: true,
    });
  }, [
    hasScanned,
    me,
    activeLeague,
    teams,
    playoffOdds,
    annotations,
    nflState,
    selectedWeek,
    postureOverride,
    mode,
    respectBlock,
  ]);

  const deals = scanResult?.deals || [];

  return (
    <div className="space-y-5">
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">Posture-Aware Trade Finder</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {scanResult
              ? `Posture: ${scanResult.posture.toUpperCase()} · ${scanResult.deadline.label}`
              : "Finds contender pick deals, rebuilder vet-to-pick pivots, and mutually beneficial starter upgrades."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={respectBlock}
              onChange={(e) => setRespectBlock(e.target.checked)}
              className="accent-emerald-500"
            />
            <span>Exclude Untouchables ({annotations.untouchableIds.length})</span>
          </label>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as TradeScanFilter)}
            className="bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
          >
            <option value="all">All Posture-Fit Deals</option>
            <option value="picks">Draft Pick Deals</option>
            <option value="youth">Youth Pivots (≤24y)</option>
            <option value="2for1">2-for-1 Consolidations</option>
            <option value="1for1">1-for-1 Starter Swaps</option>
          </select>
          <button
            type="button"
            onClick={() => setHasScanned(true)}
            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-4 py-2 rounded-lg cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Rescan League</span>
          </button>
        </div>
      </section>

      {scanResult?.deadline.state === "passed" && (
        <div className="bg-[#111827] border border-amber-500/40 rounded-xl px-4 py-3 text-xs text-amber-300">
          Your league&apos;s regular-season trade deadline (Week {scanResult.deadline.tradeDeadlineWeek}) has passed. Showing scenarios for offseason / prep planning.
        </div>
      )}

      {!hasScanned ? (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-8 text-center text-sm text-slate-400">
          Click <span className="text-white font-semibold">Rescan League</span> to evaluate deals across all teams.
        </div>
      ) : deals.length === 0 ? (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-8 text-center text-sm text-slate-400">
          No fair-market deals matched your active posture and filter settings. Try switching the trade filter or posture mode in Things To Do.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {deals.slice(0, 14).map((d, idx) => (
            <div
              key={`${d.opp.rid}-${idx}`}
              className="bg-[#111827] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-white truncate">
                    {d.tag} · {d.opp.name}
                    {d.blockBoost ? " · Block Match" : ""}
                  </span>
                  <span className="font-mono font-bold text-emerald-400 tabular-nums shrink-0">
                    {d.starterGain > 0
                      ? `+${d.starterGain.toLocaleString()} Starter Gain`
                      : `+${d.oppStarterGain.toLocaleString()} Opp Fit`}
                  </span>
                </div>
                <div className="text-xs text-slate-400">{d.angle}</div>
                <div className="text-xs text-rose-300">
                  Send:{" "}
                  <span className="font-semibold text-white">
                    {d.give.map((x) => `${x.name} (${x.v.toLocaleString()})`).join(" + ")}
                  </span>
                </div>
                <div className="text-xs text-emerald-300">
                  Receive:{" "}
                  <span className="font-semibold text-white">
                    {d.get.map((x) => `${x.name} (${x.v.toLocaleString()})`).join(" + ")}
                  </span>
                </div>
                {d.proof[0] && (
                  <p className="text-xs text-slate-400 leading-relaxed pt-1">{d.proof[1] || d.proof[0]}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => loadTradeIntoCalculator(d.give, d.get, d.opp.rid)}
                className="w-full bg-slate-800 hover:bg-emerald-600 text-white text-xs font-semibold py-2 rounded-lg transition-colors cursor-pointer"
              >
                Open in Trade Calculator
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
