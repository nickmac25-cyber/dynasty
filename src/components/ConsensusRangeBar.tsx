interface ConsensusRangeBarProps {
  values: {
    fc?: number | null;
    sgf?: number | null;
    sc?: number | null;
    dd?: number | null;
    dp?: number | null;
    ecr?: number | null;
  };
  blended: number;
  maxScale?: number;
  compact?: boolean;
}

export function ConsensusRangeBar({
  values,
  blended,
  maxScale = 10000,
  compact = false,
}: ConsensusRangeBarProps) {
  const nums = [values.fc, values.sgf, values.sc, values.dd, values.dp, values.ecr].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0
  );

  if (nums.length < 2) {
    return compact ? (
      <span className="text-[11px] font-mono text-slate-500 tabular-nums">—</span>
    ) : null;
  }

  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const spread = max - min;
  const scale = Math.max(maxScale, max, blended, 1);

  const leftPct = Math.max(0, Math.min(98, (min / scale) * 100));
  const rightPct = Math.max(leftPct + 2, Math.min(100, (max / scale) * 100));
  const widthPct = Math.max(2, rightPct - leftPct);
  const blendPct = Math.max(1, Math.min(99, (blended / scale) * 100));

  const wideSpread = spread >= 1400;
  const barColor = wideSpread ? "bg-amber-400/75" : "bg-emerald-400/75";
  const tickColor = wideSpread ? "bg-amber-300" : "bg-white";

  const tooltip = `${nums.length}-source range: ${min.toLocaleString()} – ${max.toLocaleString()} (spread ${spread.toLocaleString()} · blended ${blended.toLocaleString()})`;

  if (compact) {
    return (
      <div className="w-24 sm:w-28 inline-flex flex-col gap-1" title={tooltip}>
        <div className="relative h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
          <div
            className={`absolute top-0 bottom-0 rounded-full ${barColor}`}
            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
          />
          <div
            className={`absolute -top-0.5 -bottom-0.5 w-0.5 ${tickColor}`}
            style={{ left: `${blendPct}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums leading-none">
          <span>{min.toLocaleString()}</span>
          <span className={wideSpread ? "text-amber-300" : "text-slate-500"}>
            {max.toLocaleString()}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5" title={tooltip}>
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
        <span className="text-slate-400">
          Range ({nums.length} sources):{" "}
          <span className="text-slate-200 font-semibold">
            {min.toLocaleString()} – {max.toLocaleString()}
          </span>
        </span>
        <span className={wideSpread ? "text-amber-300 font-semibold" : "text-emerald-400"}>
          ±{Math.round(spread / 2).toLocaleString()} spread
        </span>
      </div>
      <div className="relative h-2 w-full rounded-full bg-white/[0.08]">
        <div
          className={`absolute top-0 bottom-0 rounded-full ${barColor}`}
          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
        />
        <div
          className="absolute -top-1 -bottom-1 w-1 rounded-full bg-white shadow"
          style={{ left: `calc(${blendPct}% - 2px)` }}
        />
      </div>
    </div>
  );
}
