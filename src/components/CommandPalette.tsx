import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Search, Sparkles, X } from "lucide-react";
import { useDynasty } from "../context/DynastyContext";
import { projV } from "../lib/dynastyEngine";
import type { MarketItem, TeamAsset, TeamData } from "../types/dynasty";
import { ConsensusRangeBar } from "./ConsensusRangeBar";

const POS_COLOR: Record<string, string> = {
  QB: "text-rose-400",
  RB: "text-emerald-400",
  WR: "text-sky-400",
  TE: "text-amber-400",
  PICK: "text-purple-400",
};

interface PaletteRow {
  sid: string;
  name: string;
  pos: MarketItem["pos"];
  team: string;
  age: number | null;
  v: number;
  trend: number;
  fc: number;
  sgf: number | null;
  sc: number | null;
  dd: number | null;
  dp: number | null;
  ecr: number | null;
  ecrSd: number | null;
  ownerTeam: TeamData | null;
  asset: TeamAsset | null;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    market,
    teams,
    viewRid,
    annotations,
    toggleAnnotation,
    sideA,
    setSideA,
    sideB,
    setSideB,
    setPartnerRid,
    navigateTo,
    weekProgress,
    weeklyContext,
    inspectedPlayer,
    setInspectedPlayer,
    setAiDrawerOpen,
    showToast,
  } = useDynasty();

  const [query, setQuery] = useState<string>("");
  const [selectedSid, setSelectedSid] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0] || null, [teams, viewRid]);

  const ownerLookup = useMemo(() => {
    const bySid = new Map<string, { team: TeamData; asset: TeamAsset }>();
    for (const t of teams) {
      for (const a of t.playersOnly) {
        bySid.set(a.id, { team: t, asset: a });
      }
    }
    return bySid;
  }, [teams]);

  const allItems = useMemo<PaletteRow[]>(() => {
    if (!market) return [];
    const seen = new Set<string>();
    const out: PaletteRow[] = [];

    for (const m of market.all) {
      if (m.pick) continue;
      seen.add(m.sid);
      const owned = ownerLookup.get(m.sid);
      out.push({
        sid: m.sid,
        name: m.name,
        pos: m.pos,
        team: m.team,
        age: m.age,
        v: m.v,
        trend: m.trend,
        fc: m.fc,
        sgf: m.sgf,
        sc: m.sc,
        dd: m.dd,
        dp: m.dp,
        ecr: m.ecr,
        ecrSd: m.ecrSd ?? null,
        ownerTeam: owned?.team || null,
        asset: owned?.asset || null,
      });
    }

    // Include rostered players even if absent from market feeds
    for (const [sid, owned] of ownerLookup.entries()) {
      if (seen.has(sid)) continue;
      const a = owned.asset;
      out.push({
        sid,
        name: a.name,
        pos: a.pos,
        team: a.team,
        age: a.age,
        v: a.v,
        trend: a.trend,
        fc: a.fc,
        sgf: a.sgf,
        sc: a.sc,
        dd: a.dd,
        dp: a.dp,
        ecr: a.ecr,
        ecrSd: a.ecrSd ?? null,
        ownerTeam: owned.team,
        asset: a,
      });
    }

    return out;
  }, [market, ownerLookup]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    setTimeout(() => inputRef.current?.focus(), 20);
    if (inspectedPlayer?.sid) {
      setSelectedSid(inspectedPlayer.sid);
      setQuery("");
    } else if (inspectedPlayer?.name) {
      setQuery(inspectedPlayer.name);
      setSelectedSid(null);
    }
  }, [commandPaletteOpen, inspectedPlayer]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCommandPaletteOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 40);
    return allItems
      .filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.team.toLowerCase().includes(q) ||
          item.pos.toLowerCase() === q ||
          (item.ownerTeam?.name.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 45);
  }, [allItems, query]);

  const activeRow = useMemo(() => {
    if (selectedSid) {
      const found = allItems.find((x) => x.sid === selectedSid);
      if (found) return found;
    }
    return filtered[0] || null;
  }, [selectedSid, allItems, filtered]);

  if (!commandPaletteOpen) return null;

  const closePalette = () => setCommandPaletteOpen(false);

  const toAsset = (row: PaletteRow): TeamAsset =>
    row.asset || {
      id: row.sid,
      name: row.name,
      pos: row.pos,
      age: row.age,
      team: row.team,
      fc: row.fc,
      sgf: row.sgf,
      sc: row.sc,
      dd: row.dd,
      dp: row.dp,
      ecr: row.ecr,
      ecrSd: row.ecrSd,
      v: row.v,
      trend: row.trend,
      pick: false,
    };

  const handleAddGive = (row: PaletteRow) => {
    const asset = toAsset(row);
    if (!sideA.some((x) => x.id === asset.id)) {
      setSideA((prev) => [...prev, asset]);
    }
    closePalette();
    navigateTo("command", "trade");
    showToast(`Added ${row.name} to Give side.`, "success");
  };

  const handleAddGet = (row: PaletteRow) => {
    const asset = toAsset(row);
    if (row.ownerTeam && row.ownerTeam.rid !== me?.rid) {
      setPartnerRid(row.ownerTeam.rid);
    }
    if (!sideB.some((x) => x.id === asset.id)) {
      setSideB((prev) => [...prev, asset]);
    }
    closePalette();
    navigateTo("command", "trade");
    showToast(`Added ${row.name} to Get side.`, "success");
  };

  const activeAssetForProj = activeRow ? toAsset(activeRow) : null;
  const recentWeeks = activeRow && weeklyContext ? weeklyContext.recentStats[activeRow.sid] || [] : [];
  const latestSnap = recentWeeks.find((w) => w.snapPct !== null)?.snapPct ?? null;
  const recentPpg =
    recentWeeks.length > 0
      ? Math.round((recentWeeks.reduce((s, w) => s + w.ptsPpr, 0) / recentWeeks.length) * 10) / 10
      : null;

  const isOwnedByMe = Boolean(activeRow?.ownerTeam && me && activeRow.ownerTeam.rid === me.rid);
  const isOwnedByRival = Boolean(activeRow?.ownerTeam && me && activeRow.ownerTeam.rid !== me.rid);
  const isBlocked = activeRow ? annotations.tradeBlockIds.includes(activeRow.sid) : false;
  const isHeld = activeRow ? annotations.untouchableIds.includes(activeRow.sid) : false;
  const isTarget = activeRow ? annotations.targetIds.includes(activeRow.sid) : false;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6 pt-12 sm:pt-16"
      onClick={closePalette}
      role="dialog"
      aria-modal="true"
      aria-label="Global player search command palette"
    >
      <div
        className="w-full max-w-4xl rounded-2xl bg-[#111827] border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Bar */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-white/10 bg-[#0B0F17]/80">
          <Search className="w-4 h-4 text-emerald-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedSid(null);
            }}
            placeholder="Search any NFL player, team, position, or league owner..."
            className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
          />
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-white/5 border border-white/10 rounded">
            ESC
          </kbd>
          <button
            type="button"
            onClick={closePalette}
            aria-label="Close search"
            className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!market ? (
          <div className="p-8 text-center text-xs text-slate-400">
            Sync your Sleeper league first to search the full 6-source player market and league rosters.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 flex-1 min-h-0 overflow-hidden">
            {/* Results List */}
            <div className="md:col-span-5 border-b md:border-b-0 md:border-r border-white/10 overflow-y-auto max-h-64 md:max-h-full divide-y divide-white/[0.06]">
              {filtered.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">No players match &ldquo;{query}&rdquo;.</div>
              ) : (
                filtered.map((item) => {
                  const selected = activeRow?.sid === item.sid;
                  return (
                    <button
                      key={item.sid}
                      type="button"
                      onClick={() => {
                        setSelectedSid(item.sid);
                        setInspectedPlayer({ sid: item.sid, name: item.name });
                      }}
                      className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                        selected ? "bg-emerald-500/15" : "hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          <span className={`font-mono font-bold mr-1.5 ${POS_COLOR[item.pos] || "text-slate-400"}`}>
                            {item.pos}
                          </span>
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {item.team || "FA"}
                          {item.age ? ` · ${item.age.toFixed(1)}y` : ""}
                          {" · "}
                          <span className={item.ownerTeam ? "text-slate-300" : "text-emerald-400"}>
                            {item.ownerTeam ? item.ownerTeam.name : "Free Agent"}
                          </span>
                        </div>
                      </div>
                      <span className="font-mono font-bold text-slate-200 tabular-nums shrink-0">
                        {item.v.toLocaleString()}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Detail Inspection Pane */}
            <div className="md:col-span-7 p-5 overflow-y-auto space-y-4">
              {activeRow && activeAssetForProj ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className={`font-mono font-bold ${POS_COLOR[activeRow.pos] || "text-slate-400"}`}>
                          {activeRow.pos}
                        </span>
                        <span className="text-slate-400">
                          {activeRow.team || "FA"}
                          {activeRow.age ? ` · ${activeRow.age.toFixed(1)} yrs` : ""}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className={isOwnedByMe ? "text-emerald-400 font-semibold" : "text-slate-300"}>
                          {activeRow.ownerTeam ? activeRow.ownerTeam.name : "Unrostered Free Agent"}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-white mt-0.5">{activeRow.name}</h3>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className="text-xl font-bold text-emerald-400">
                        {activeRow.v.toLocaleString()}
                      </div>
                      <div
                        className={`text-[11px] ${
                          activeRow.trend > 0
                            ? "text-emerald-400"
                            : activeRow.trend < 0
                            ? "text-rose-400"
                            : "text-slate-500"
                        }`}
                      >
                        30d Trend: {activeRow.trend > 0 ? "+" : ""}
                        {activeRow.trend}
                      </div>
                    </div>
                  </div>

                  {/* 6-Source Consensus Bar & Breakdown */}
                  <div className="bg-[#0B0F17] border border-white/10 rounded-xl p-3.5 space-y-3">
                    <ConsensusRangeBar values={activeRow} blended={activeRow.v} />
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-white/[0.06] text-xs font-mono tabular-nums">
                      {[
                        { lbl: "FC", val: activeRow.fc || null },
                        { lbl: "SGF", val: activeRow.sgf },
                        { lbl: "SC", val: activeRow.sc },
                        { lbl: "DD", val: activeRow.dd },
                        { lbl: "DP", val: activeRow.dp },
                        { lbl: "ECR", val: activeRow.ecr },
                      ].map((src) => (
                        <div key={src.lbl}>
                          <div className="text-[10px] text-slate-500">{src.lbl}</div>
                          <div className="font-semibold text-slate-200">
                            {src.val ? src.val.toLocaleString() : "—"}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Continuous 3-Year Age Curve Projection */}
                  <div className="bg-[#0B0F17] border border-white/10 rounded-xl p-3.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                      Continuous 3-Year Age Curve Projection
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-xs font-mono tabular-nums">
                      {[
                        { lbl: "Today", val: activeRow.v },
                        { lbl: "+1 Yr", val: projV(activeAssetForProj, 1, weekProgress) },
                        { lbl: "+2 Yr", val: projV(activeAssetForProj, 2, weekProgress) },
                        { lbl: "+3 Yr", val: projV(activeAssetForProj, 3, weekProgress) },
                      ].map((pt) => {
                        const retention = activeRow.v ? Math.round((pt.val / activeRow.v) * 100) : 100;
                        return (
                          <div key={pt.lbl} className="bg-[#111827] border border-white/[0.06] rounded-lg p-2">
                            <div className="text-[10px] text-slate-500">{pt.lbl}</div>
                            <div className="font-bold text-white mt-0.5">{pt.val.toLocaleString()}</div>
                            <div
                              className={`text-[10px] ${
                                retention >= 95
                                  ? "text-emerald-400"
                                  : retention >= 80
                                  ? "text-sky-400"
                                  : "text-amber-400"
                              }`}
                            >
                              {retention}%
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Optional Recent Weekly Snapshot */}
                  {(latestSnap !== null || recentPpg !== null) && (
                    <div className="bg-[#0B0F17] border border-white/10 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="text-slate-400 font-medium">Last 4 Weeks NFL Usage</span>
                      <div className="font-mono tabular-nums flex items-center gap-4 text-slate-200">
                        {latestSnap !== null && <span>Latest Snaps: {latestSnap}%</span>}
                        {recentPpg !== null && <span className="text-emerald-400">L4W Avg: {recentPpg} PPR</span>}
                      </div>
                    </div>
                  )}

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
                    {isOwnedByMe && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAddGive(activeRow)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-semibold cursor-pointer"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          <span>Add to Trade (Give)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleAnnotation("tradeBlockIds", activeRow.sid)}
                          className={`px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                            isBlocked
                              ? "bg-amber-500/20 border-amber-500/40 text-amber-300"
                              : "bg-[#0B0F17] border-white/10 text-slate-300 hover:text-white"
                          }`}
                        >
                          {isBlocked ? "On Trade Block" : "Put on Block"}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleAnnotation("untouchableIds", activeRow.sid)}
                          className={`px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                            isHeld
                              ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                              : "bg-[#0B0F17] border-white/10 text-slate-300 hover:text-white"
                          }`}
                        >
                          {isHeld ? "Held / Untouchable" : "Mark Hold"}
                        </button>
                      </>
                    )}

                    {isOwnedByRival && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAddGet(activeRow)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-semibold cursor-pointer"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          <span>Add to Trade (Get)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleAnnotation("targetIds", activeRow.sid)}
                          className={`px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                            isTarget
                              ? "bg-sky-500/20 border-sky-500/40 text-sky-300"
                              : "bg-[#0B0F17] border-white/10 text-slate-300 hover:text-white"
                          }`}
                        >
                          {isTarget ? "Trade Target ✓" : "Add to Targets"}
                        </button>
                      </>
                    )}

                    {!activeRow.ownerTeam && (
                      <button
                        type="button"
                        onClick={() => {
                          closePalette();
                          navigateTo("command", "waivers");
                        }}
                        className="px-3 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 text-xs font-semibold cursor-pointer"
                      >
                        Open Waiver Lab
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setInspectedPlayer({ sid: activeRow.sid, name: activeRow.name });
                        closePalette();
                        setAiDrawerOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer ml-auto"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Ask AI GM</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-500 py-8 text-center">
                  Select a player on the left to inspect valuations, age curves, and quick actions.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
