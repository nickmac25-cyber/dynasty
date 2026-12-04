import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { calcOptimalStarters } from "../../lib/dynastyEngine";
import type { TeamAsset, TeamData } from "../../types/dynasty";

interface FoundDeal {
  opp: TeamData;
  give: TeamAsset[];
  get: TeamAsset[];
  gain: number;
  tag: "1-for-1" | "2-for-1";
  blockBoost: boolean;
}

export function TradeFinderTab() {
  const { teams, viewRid, activeLeague, annotations, loadTradeIntoCalculator } = useDynasty();
  const [mode, setMode] = useState<"all" | "2for1" | "1for1">("all");
  const [respectBlock, setRespectBlock] = useState<boolean>(true);
  const [hasScanned, setHasScanned] = useState<boolean>(false);

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const deals = useMemo<FoundDeal[]>(() => {
    if (!hasScanned || !me || !activeLeague) return [];
    const rosterPos = activeLeague.roster_positions;
    const myBase = calcOptimalStarters(me.playersOnly, rosterPos).total;
    const untouchables = new Set(annotations.untouchableIds);
    const tradeBlock = new Set(annotations.tradeBlockIds);
    const targets = new Set(annotations.targetIds);

    const found: FoundDeal[] = [];
    teams
      .filter((t) => t.rid !== me.rid)
      .forEach((opp) => {
        const oppBase = calcOptimalStarters(opp.playersOnly, rosterPos).total;
        const myPool = me.assets
          .filter((a) => a.v >= 1200 && (!respectBlock || !untouchables.has(a.id)))
          .sort((a, b) => Number(tradeBlock.has(b.id)) - Number(tradeBlock.has(a.id)) || b.v - a.v)
          .slice(0, 12);
        const oppPool = opp.playersOnly
          .filter((a) => a.v >= 2000)
          .sort((a, b) => Number(targets.has(b.id)) - Number(targets.has(a.id)) || b.v - a.v)
          .slice(0, 10);

        if (mode === "all" || mode === "1for1") {
          myPool.forEach((a) => {
            oppPool.forEach((b) => {
              if (a.pos === b.pos) return;
              const diff = Math.abs(a.v - b.v) / Math.max(a.v, b.v, 1);
              if (diff <= 0.12) {
                const myNew = calcOptimalStarters(
                  [...me.playersOnly.filter((x) => x.id !== a.id), b],
                  rosterPos
                ).total;
                const oppNew = calcOptimalStarters(
                  [...opp.playersOnly.filter((x) => x.id !== b.id), a],
                  rosterPos
                ).total;
                if (myNew > myBase && oppNew >= oppBase - 150) {
                  found.push({
                    opp,
                    give: [a],
                    get: [b],
                    gain: myNew - myBase,
                    tag: "1-for-1",
                    blockBoost: tradeBlock.has(a.id) || targets.has(b.id),
                  });
                }
              }
            });
          });
        }

        if (mode === "all" || mode === "2for1") {
          for (let i = 0; i < myPool.length; i++) {
            for (let j = i + 1; j < myPool.length; j++) {
              const sumGive = myPool[i].v + myPool[j].v;
              oppPool.forEach((b) => {
                const diff = Math.abs(sumGive - b.v) / Math.max(sumGive, b.v, 1);
                if (diff <= 0.12) {
                  const myNew = calcOptimalStarters(
                    [...me.playersOnly.filter((x) => x.id !== myPool[i].id && x.id !== myPool[j].id), b],
                    rosterPos
                  ).total;
                  if (myNew > myBase + 200) {
                    found.push({
                      opp,
                      give: [myPool[i], myPool[j]],
                      get: [b],
                      gain: myNew - myBase,
                      tag: "2-for-1",
                      blockBoost:
                        tradeBlock.has(myPool[i].id) ||
                        tradeBlock.has(myPool[j].id) ||
                        targets.has(b.id),
                    });
                  }
                }
              });
            }
          }
        }
      });

    return found.sort(
      (a, b) => Number(b.blockBoost) - Number(a.blockBoost) || b.gain - a.gain
    );
  }, [hasScanned, me, activeLeague, teams, mode, respectBlock, annotations]);

  return (
    <div className="space-y-5">
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-white">Automated Lineup-Upgrade Trade Finder</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Scans 1-for-1 and 2-for-1 deals using position-locked optimal starters within ±12% market value.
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
            onChange={(e) => setMode(e.target.value as "all" | "2for1" | "1for1")}
            className="bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
          >
            <option value="all">All Fair Upgrades (±12%)</option>
            <option value="2for1">2-for-1 Stud Consolidations</option>
            <option value="1for1">1-for-1 Positional Swaps</option>
          </select>
          <button
            type="button"
            onClick={() => setHasScanned(true)}
            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-4 py-2 rounded-lg cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Scan League</span>
          </button>
        </div>
      </section>

      {!hasScanned ? (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-8 text-center text-sm text-slate-400">
          Click <span className="text-white font-semibold">Scan League</span> to evaluate optimal-starter upgrades across all teams.
        </div>
      ) : deals.length === 0 ? (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-8 text-center text-sm text-slate-400">
          No ±12% starter-improving deals found with the current filter settings.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {deals.slice(0, 14).map((d, idx) => (
            <div
              key={`${d.opp.rid}-${idx}`}
              className="bg-[#111827] border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    {d.tag} · {d.opp.name}
                    {d.blockBoost ? " · Block Match" : ""}
                  </span>
                  <span className="font-mono font-bold text-emerald-400">
                    +{d.gain.toLocaleString()} Starter Gain
                  </span>
                </div>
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
