import { useEffect, useState } from "react";
import { RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { useDynasty } from "../context/DynastyContext";

const SOURCE_LABELS = [
  { key: 0, name: "FantasyCalc (Live Trades)", color: "accent-emerald-500" },
  { key: 1, name: "StatsGuyFantasy (League-Adjusted)", color: "accent-sky-500" },
  { key: 2, name: "StatChasers (Dynasty Values)", color: "accent-indigo-500" },
  { key: 3, name: "DynastyDealer (Market Blend)", color: "accent-purple-500" },
  { key: 4, name: "DynastyProcess (Crowdsourced)", color: "accent-amber-500" },
  { key: 5, name: "FantasyPros Dynasty ECR Curve", color: "accent-rose-500" },
];

export function WeightsModal() {
  const { weightsModalOpen, setWeightsModalOpen, weights, updateWeights, showToast } = useDynasty();
  const [draftWeights, setDraftWeights] = useState<[number, number, number, number, number, number]>(weights);

  useEffect(() => {
    setDraftWeights(weights);
  }, [weights, weightsModalOpen]);

  useEffect(() => {
    if (!weightsModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWeightsModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [weightsModalOpen, setWeightsModalOpen]);

  if (!weightsModalOpen) return null;

  const totalWeight = draftWeights.reduce((s, n) => s + n, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={() => setWeightsModalOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="weights-modal-title"
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#111827] border border-white/10 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
            <div>
              <h2 id="weights-modal-title" className="text-sm font-bold text-white">
                6-Source Global Valuation Weights
              </h2>
              <p className="text-xs text-slate-400">
                Recalculates blended values, trades, and power rankings instantaneously.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setWeightsModalOpen(false)}
            aria-label="Close valuation weights"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {SOURCE_LABELS.map((src) => {
            const val = draftWeights[src.key];
            const share = totalWeight > 0 ? Math.round((val / totalWeight) * 100) : 0;
            return (
              <div key={src.key}>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-200 font-medium">{src.name}</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {val} <span className="text-slate-500 font-normal">({share}%)</span>
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={val}
                  onChange={(e) => {
                    const next = [...draftWeights] as [number, number, number, number, number, number];
                    next[src.key] = Number(e.target.value);
                    setDraftWeights(next);
                  }}
                  className={`w-full cursor-pointer ${src.color}`}
                />
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-white/10 bg-[#0B0F17]/70">
          <button
            type="button"
            onClick={() => {
              const defaults: [number, number, number, number, number, number] = [25, 25, 15, 15, 10, 10];
              setDraftWeights(defaults);
              updateWeights(defaults);
              showToast("Reset market weights to 6-source defaults.", "info");
            }}
            className="inline-flex items-center gap-1.5 bg-[#111827] hover:bg-slate-800 text-slate-300 text-xs font-medium px-3 py-2 rounded-lg border border-white/10 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWeightsModalOpen(false)}
              className="text-xs font-medium text-slate-400 hover:text-white px-3 py-2 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                updateWeights(draftWeights);
                setWeightsModalOpen(false);
                showToast("Recalculated 6-source valuations across all views.", "success");
              }}
              className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold px-4 py-2 rounded-lg cursor-pointer"
            >
              Apply Weights
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
