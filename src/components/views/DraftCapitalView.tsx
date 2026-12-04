import { useMemo } from "react";
import { useDynasty } from "../../context/DynastyContext";

export function DraftCapitalView() {
  const { teams, viewRid } = useDynasty();

  const sorted = useMemo(
    () =>
      [...teams]
        .map((t) => ({
          ...t,
          firsts: t.picksOnly.filter((p) => p.round === 1).length,
        }))
        .sort((a, b) => b.picksV - a.picksV),
    [teams]
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-3">
        <h1 className="text-xl font-bold text-white">Draft Capital &amp; Future Pick War Chest</h1>
        <p className="text-xs text-slate-400">
          Tracks every owned and traded pick across 3 years, priced with blended FantasyCalc and DynastyProcess pick curves.
        </p>
      </div>

      <div className="space-y-3">
        {sorted.map((t, idx) => (
          <section
            key={t.rid}
            className={`bg-[#111827] border rounded-xl p-4 ${
              t.rid === viewRid ? "border-emerald-500/50" : "border-slate-800"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-3">
                <span className="font-mono font-bold text-slate-400">#{idx + 1}</span>
                <span className="font-bold text-white text-base">{t.name}</span>
                <span className="text-xs text-purple-300 font-medium">{t.firsts} First(s)</span>
              </div>
              <div className="font-mono font-bold text-emerald-400 text-lg">
                {t.picksV.toLocaleString()} pts
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {t.picksOnly.length === 0 ? (
                <span className="text-xs text-slate-500">No future picks owned</span>
              ) : (
                t.picksOnly.map((p) => (
                  <span
                    key={p.id}
                    className="text-xs bg-[#0f172a] border border-slate-800 px-2.5 py-1 rounded-lg text-slate-300"
                  >
                    {p.name}{" "}
                    <span className="font-mono font-bold text-emerald-400 ml-1">
                      {p.v.toLocaleString()}
                    </span>
                  </span>
                ))
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
