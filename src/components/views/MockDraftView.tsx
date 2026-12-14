import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, X } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { POS, PROSPECT_CLASSES } from "../../lib/dynastyEngine";
import { analyzeTeamPositionalRooms } from "../../lib/leagueAnalysis";
import type { Position } from "../../types/dynasty";

interface MockSlot {
  index: number;
  round: number;
  pickInRound: number;
  label: string;
  origRid: number;
  origName: string;
  origRecord: string;
  origPF: string;
  ownerRid: number;
  ownerName: string;
  isMine: boolean;
  isTraded: boolean;
  isOfficialSlot: boolean;
  pickVal: number;
  player: MockProspect | null;
}

interface MockProspect {
  id: string;
  name: string;
  pos: Position;
  team: string;
  val: number;
  drafted: boolean;
}

interface TradeUpPackage {
  label: string;
  picks: MockSlot[];
  totalVal: number;
  delta: number;
}

const POS_COLOR: Record<Position, string> = {
  QB: "text-rose-400",
  RB: "text-emerald-400",
  WR: "text-sky-400",
  TE: "text-amber-400",
};

export function MockDraftView() {
  const { activeLeague, teams, rosters, tradedPicks, drafts, market, viewRid, showToast } = useDynasty();

  const curYr = new Date().getFullYear();
  const [draftYr, setDraftYr] = useState<string>(String(curYr + 1));
  const [numRounds, setNumRounds] = useState<number>(3);
  const [slotBasis, setSlotBasis] = useState<"maxpf_standings" | "record" | "roster_val">("maxpf_standings");
  const [aiMode, setAiMode] = useState<"hybrid" | "bpa" | "need">("hybrid");
  const [autoSim, setAutoSim] = useState<boolean>(false);
  const [posFilter, setPosFilter] = useState<"ALL" | Position>("ALL");
  const [search, setSearch] = useState<string>("");

  const [slots, setSlots] = useState<MockSlot[]>([]);
  const [pool, setPool] = useState<MockProspect[]>([]);
  const [cursor, setCursor] = useState<number>(0);

  const [tradeMyIdx, setTradeMyIdx] = useState<number>(0);
  const [tradeTargetIdx, setTradeTargetIdx] = useState<number>(0);
  const [popoverTargetIdx, setPopoverTargetIdx] = useState<number | null>(null);

  const simTimerRef = useRef<number | null>(null);

  const enrichedTeams = useMemo(() => {
    if (!teams.length) return [];
    const numQbs = (market?.fmt.numQbs === 2 ? 2 : 1) as 1 | 2;
    return teams.map((t) => {
      const rooms = analyzeTeamPositionalRooms(t, teams, activeLeague, numQbs);
      const needMult: Record<Position, number> = {
        QB: rooms.QB.mockNeedMult,
        RB: rooms.RB.mockNeedMult,
        WR: rooms.WR.mockNeedMult,
        TE: rooms.TE.mockNeedMult,
      };
      return { ...t, needMult };
    });
  }, [teams, activeLeague, market?.fmt.numQbs]);

  const rebuildDraft = useCallback(() => {
    if (!activeLeague || !market || !enrichedTeams.length) return;
    if (simTimerRef.current) clearTimeout(simTimerRef.current);

    const isSF = market.fmt.numQbs === 2;
    const targetDraft = drafts.find((d) => String(d.season) === draftYr && d.slot_to_roster_id);
    let orderedRids: number[] = [];
    let isOfficial = false;

    if (targetDraft?.slot_to_roster_id) {
      isOfficial = true;
      orderedRids = Object.entries(targetDraft.slot_to_roster_id)
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([, rid]) => Number(rid));
    } else {
      const sorted = [...enrichedTeams].sort((a, b) => {
        if (slotBasis === "roster_val") return a.totalV - b.totalV;
        if (slotBasis === "record") return a.wins - b.wins || a.fpts - b.fpts;
        const aMetric = a.maxPf > 0 ? a.maxPf : a.fpts;
        const bMetric = b.maxPf > 0 ? b.maxPf : b.fpts;
        return a.wins - b.wins || aMetric - bMetric;
      });
      orderedRids = sorted.map((t) => t.rid);
    }

    const nTeams = orderedRids.length || rosters.length;
    const builtSlots: MockSlot[] = [];
    let idx = 0;

    for (let rd = 1; rd <= numRounds; rd++) {
      for (let i = 0; i < nTeams; i++) {
        const origRid = orderedRids[i];
        const origTeam = enrichedTeams.find((t) => t.rid === origRid) || enrichedTeams[0];
        const tr = tradedPicks.find(
          (tp) => String(tp.season) === draftYr && tp.round === rd && tp.roster_id === origRid
        );
        const ownerRid = tr ? tr.owner_id : origRid;
        const ownerTeam = enrichedTeams.find((t) => t.rid === ownerRid) || origTeam;
        const pct = i / Math.max(1, nTeams - 1);
        const tier: "Early" | "Mid" | "Late" = pct <= 0.33 ? "Early" : pct <= 0.67 ? "Mid" : "Late";
        const basePickVal = market.pickValue(draftYr, rd, tier);
        const slotFactor = 1.08 - (i / Math.max(1, nTeams - 1)) * 0.16;

        builtSlots.push({
          index: idx++,
          round: rd,
          pickInRound: i + 1,
          label: `${rd}.${String(i + 1).padStart(2, "0")}`,
          origRid,
          origName: origTeam.name,
          origRecord: `${origTeam.wins}-${origTeam.losses}`,
          origPF: origTeam.fpts.toFixed(1),
          ownerRid,
          ownerName: ownerTeam.name,
          isMine: ownerRid === viewRid,
          isTraded: ownerRid !== origRid,
          isOfficialSlot: isOfficial,
          pickVal: Math.round(basePickVal * slotFactor),
          player: null,
        });
      }
    }

    const seedList =
      PROSPECT_CLASSES[draftYr] ||
      PROSPECT_CLASSES["2028"] ||
      PROSPECT_CLASSES["2027"];

    const builtPool: MockProspect[] = seedList.map((p, i) => ({
      id: `prospect-${draftYr}-${i}-${p.name}`,
      name: p.name,
      pos: p.pos,
      team: p.school,
      val: isSF ? p.vsf : p.v1qb,
      drafted: false,
    }));
    builtPool.sort((a, b) => b.val - a.val);

    setSlots(builtSlots);
    setPool(builtPool);
    setCursor(0);
    setPopoverTargetIdx(null);
    const firstMine = builtSlots.findIndex((s) => s.isMine);
    setTradeMyIdx(firstMine >= 0 ? firstMine : 0);
    const firstOther = builtSlots.findIndex((s) => !s.isMine);
    setTradeTargetIdx(firstOther >= 0 ? firstOther : 0);
  }, [activeLeague, market, enrichedTeams, drafts, draftYr, numRounds, slotBasis, rosters.length, tradedPicks, viewRid]);

  useEffect(() => {
    rebuildDraft();
  }, [rebuildDraft]);

  const makePick = useCallback(
    (prospectId: string) => {
      const curSlot = slots[cursor];
      if (!curSlot || curSlot.player) return;
      const chosen = pool.find((p) => p.id === prospectId && !p.drafted);
      if (!chosen) return;

      setPool((prevPool) =>
        prevPool.map((p) => (p.id === prospectId ? { ...p, drafted: true } : p))
      );
      setSlots((prevSlots) =>
        prevSlots.map((s, idx) => (idx === cursor ? { ...s, player: chosen } : s))
      );
      setCursor((c) => c + 1);
      if (popoverTargetIdx === curSlot.index) setPopoverTargetIdx(null);
    },
    [slots, cursor, pool, popoverTargetIdx]
  );

  const pickBestForTeam = useCallback(
    (teamRid: number, currentPool: MockProspect[]) => {
      const avail = currentPool.filter((p) => !p.drafted);
      if (!avail.length) return null;
      const team = enrichedTeams.find((t) => t.rid === teamRid);
      if (!team || aiMode === "bpa") return avail[0];
      const needWeight = aiMode === "need" ? 0.5 : 0.3;
      const scored = avail
        .slice(0, 15)
        .map((p) => {
          const mult = 1 + ((team.needMult[p.pos] || 1) - 1) * (needWeight / 0.3);
          return { p, score: p.val * mult };
        })
        .sort((a, b) => b.score - a.score);
      return scored[0]?.p || avail[0];
    },
    [enrichedTeams, aiMode]
  );

  const stepCpu = useCallback(() => {
    const curSlot = slots[cursor];
    if (!curSlot) return;
    const best = pickBestForTeam(curSlot.ownerRid, pool);
    if (best) makePick(best.id);
  }, [slots, cursor, pool, pickBestForTeam, makePick]);

  useEffect(() => {
    if (!autoSim) return;
    const curSlot = slots[cursor];
    if (!curSlot || curSlot.isMine) return;
    simTimerRef.current = window.setTimeout(() => {
      stepCpu();
    }, 240);
    return () => {
      if (simTimerRef.current) clearTimeout(simTimerRef.current);
    };
  }, [autoSim, slots, cursor, stepCpu]);

  const simToMyPick = () => {
    if (simTimerRef.current) clearTimeout(simTimerRef.current);
    const nextSlots = [...slots];
    const nextPool = [...pool];
    let c = cursor;
    while (c < nextSlots.length && !nextSlots[c].isMine) {
      const best = pickBestForTeam(nextSlots[c].ownerRid, nextPool);
      if (!best) break;
      const pIdx = nextPool.findIndex((p) => p.id === best.id);
      if (pIdx >= 0) nextPool[pIdx] = { ...nextPool[pIdx], drafted: true };
      nextSlots[c] = { ...nextSlots[c], player: best };
      c++;
    }
    setSlots(nextSlots);
    setPool(nextPool);
    setCursor(c);
  };

  const undoPick = () => {
    if (cursor <= 0) return;
    if (simTimerRef.current) clearTimeout(simTimerRef.current);
    const prevIdx = cursor - 1;
    const prevSlot = slots[prevIdx];
    const draftedPlayer = prevSlot?.player;
    setSlots((prev) => prev.map((s, i) => (i === prevIdx ? { ...s, player: null } : s)));
    if (draftedPlayer) {
      setPool((prev) =>
        prev.map((p) => (p.id === draftedPlayer.id ? { ...p, drafted: false } : p))
      );
    }
    setCursor(prevIdx);
  };

  const myTeam = enrichedTeams.find((t) => t.rid === viewRid);
  const mySlots = slots.filter((s) => s.isMine);
  const unmadeMine = slots.filter((s) => s.isMine && !s.player);
  const unmadeOthers = slots.filter((s) => !s.isMine && !s.player);

  const effectiveTradeMyIdx = unmadeMine.some((s) => s.index === tradeMyIdx)
    ? tradeMyIdx
    : unmadeMine[0]?.index ?? -1;
  const effectiveTradeTargetIdx = unmadeOthers.some((s) => s.index === tradeTargetIdx)
    ? tradeTargetIdx
    : unmadeOthers[0]?.index ?? -1;

  const myPickObj = effectiveTradeMyIdx >= 0 ? slots[effectiveTradeMyIdx] : undefined;
  const tgPickObj = effectiveTradeTargetIdx >= 0 ? slots[effectiveTradeTargetIdx] : undefined;
  const swapGap = myPickObj && tgPickObj ? Math.abs(myPickObj.pickVal - tgPickObj.pickVal) : 0;

  const popoverSlot = useMemo(
    () =>
      popoverTargetIdx !== null
        ? slots.find((s) => s.index === popoverTargetIdx && !s.isMine && !s.player) || null
        : null,
    [popoverTargetIdx, slots]
  );

  // Build fair 1-pick & 2-pick Trade Up packages from user's unmade picks
  const fairTradePackages = useMemo<TradeUpPackage[]>(() => {
    if (!popoverSlot || unmadeMine.length === 0) return [];
    const targetVal = popoverSlot.pickVal;
    const pkgs: TradeUpPackage[] = [];

    // 1-pick swaps
    for (const p of unmadeMine) {
      if (p.index === popoverSlot.index) continue;
      const diff = p.pickVal - targetVal;
      if (Math.abs(diff) <= Math.max(600, targetVal * 0.28)) {
        pkgs.push({
          label: `${p.label}`,
          picks: [p],
          totalVal: p.pickVal,
          delta: diff,
        });
      }
    }

    // 2-pick packages (typically trading later picks to move up)
    for (let i = 0; i < unmadeMine.length; i++) {
      for (let j = i + 1; j < unmadeMine.length; j++) {
        const a = unmadeMine[i];
        const b = unmadeMine[j];
        if (a.index <= popoverSlot.index && b.index <= popoverSlot.index) continue;
        const tot = a.pickVal + b.pickVal;
        const diff = tot - targetVal;
        if (diff >= -Math.max(400, targetVal * 0.14) && diff <= Math.max(950, targetVal * 0.35)) {
          pkgs.push({
            label: `${a.label} + ${b.label}`,
            picks: [a, b],
            totalVal: tot,
            delta: diff,
          });
        }
      }
    }

    return pkgs
      .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))
      .slice(0, 3);
  }, [popoverSlot, unmadeMine]);

  const executeTradePackage = (targetSlot: MockSlot, myPicks: MockSlot[]) => {
    if (!myTeam || !myPicks.length) return;
    if (targetSlot.player || myPicks.some((p) => p.player)) {
      showToast("Can only swap unmade draft picks.", "info");
      return;
    }
    const giveIdxSet = new Set(myPicks.map((p) => p.index));
    setSlots((prev) =>
      prev.map((s) => {
        if (s.index === targetSlot.index) {
          return {
            ...s,
            ownerRid: myTeam.rid,
            ownerName: myTeam.name,
            isMine: true,
            isTraded: true,
          };
        }
        if (giveIdxSet.has(s.index)) {
          return {
            ...s,
            ownerRid: targetSlot.ownerRid,
            ownerName: targetSlot.ownerName,
            isMine: false,
            isTraded: true,
          };
        }
        return s;
      })
    );
    setPopoverTargetIdx(null);
    showToast(
      `Traded ${myPicks.map((p) => p.label).join(" + ")} to ${targetSlot.ownerName} for ${targetSlot.label}.`,
      "success"
    );
  };

  const handleSwapEffectivePicks = () => {
    const mySlot = myPickObj;
    const tgSlot = tgPickObj;
    if (!mySlot || !tgSlot || mySlot.index === tgSlot.index) return;
    if (mySlot.player || tgSlot.player) {
      showToast("Can only swap unmade picks.", "info");
      return;
    }
    setSlots((prev) =>
      prev.map((s) => {
        if (s.index === mySlot.index) {
          return {
            ...s,
            ownerRid: tgSlot.ownerRid,
            ownerName: tgSlot.ownerName,
            isMine: tgSlot.isMine,
            isTraded: true,
          };
        }
        if (s.index === tgSlot.index) {
          return {
            ...s,
            ownerRid: mySlot.ownerRid,
            ownerName: mySlot.ownerName,
            isMine: mySlot.isMine,
            isTraded: true,
          };
        }
        return s;
      })
    );
    showToast(`Simulated pick swap: ${mySlot.label} for ${tgSlot.label}.`, "success");
  };

  const curSlot = slots[cursor] || null;
  const isUserClock = Boolean(curSlot?.isMine);
  const availPool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pool.filter(
      (p) =>
        !p.drafted &&
        (posFilter === "ALL" || p.pos === posFilter) &&
        (!q || p.name.toLowerCase().includes(q))
    );
  }, [pool, posFilter, search]);

  return (
    <div className="space-y-5">
      <div className="border-b border-white/10 pb-3">
        <h1 className="text-xl font-bold text-white">Rookie Mock Draft Simulator</h1>
        <p className="text-xs text-slate-400">
          Synced Sleeper traded picks · MaxPF/standings slot projection · CPU team-need drafting · Click any CPU pick on the board to trade up.
        </p>
      </div>

      {/* Controls Bar */}
      <section className="bg-[#111827] border border-white/10 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-slate-400">
            Year
            <select
              value={draftYr}
              onChange={(e) => setDraftYr(e.target.value)}
              className="ml-1.5 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-white font-semibold"
            >
              {[curYr, curYr + 1, curYr + 2].map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <label className="text-slate-400">
            Rounds
            <select
              value={numRounds}
              onChange={(e) => setNumRounds(Number(e.target.value))}
              className="ml-1.5 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-white font-semibold"
            >
              <option value={3}>3 Rounds</option>
              <option value={4}>4 Rounds</option>
              <option value={5}>5 Rounds</option>
            </select>
          </label>
          <label className="text-slate-400">
            Slot Basis
            <select
              value={slotBasis}
              onChange={(e) => setSlotBasis(e.target.value as "maxpf_standings" | "record" | "roster_val")}
              className="ml-1.5 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-white font-semibold"
            >
              <option value="maxpf_standings">Standings + MaxPF</option>
              <option value="record">Record &amp; PF</option>
              <option value="roster_val">Roster Value</option>
            </select>
          </label>
          <label className="text-slate-400">
            CPU AI
            <select
              value={aiMode}
              onChange={(e) => setAiMode(e.target.value as "hybrid" | "bpa" | "need")}
              className="ml-1.5 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-white font-semibold"
            >
              <option value="hybrid">Balanced (70/30)</option>
              <option value="bpa">BPA (100% Value)</option>
              <option value="need">Team Need (50/50)</option>
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSim}
              onChange={(e) => setAutoSim(e.target.checked)}
              className="accent-emerald-500"
            />
            <span>Auto-sim CPU</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={stepCpu}
            disabled={!curSlot}
            className="bg-[#0B0F17] hover:bg-slate-800 disabled:opacity-40 text-slate-200 font-semibold px-3 py-1.5 rounded-lg border border-white/10 cursor-pointer"
          >
            Sim Next Pick
          </button>
          <button
            type="button"
            onClick={simToMyPick}
            disabled={!curSlot || isUserClock}
            className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            Sim to My Pick
          </button>
          <button
            type="button"
            onClick={undoPick}
            disabled={cursor <= 0}
            className="bg-[#0B0F17] hover:bg-slate-800 disabled:opacity-40 text-amber-300 font-semibold px-3 py-1.5 rounded-lg border border-white/10 cursor-pointer"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={rebuildDraft}
            className="bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            Reset
          </button>
        </div>
      </section>

      {/* Clock Banner */}
      <section
        className={`rounded-xl p-4 border flex flex-wrap items-center justify-between gap-4 ${
          isUserClock ? "bg-emerald-950/30 border-emerald-500/60" : "bg-[#111827] border-white/10"
        }`}
      >
        {!curSlot ? (
          <div>
            <div className="text-xs font-bold text-emerald-400">Draft Complete</div>
            <div className="text-sm font-semibold text-white mt-0.5">
              All {slots.length} picks are logged. Review your haul or reset to run another scenario.
            </div>
          </div>
        ) : (
          <>
            <div>
              <div className="text-xs font-mono text-slate-400 tabular-nums">
                <span className={isUserClock ? "text-emerald-400 font-bold" : "text-slate-300 font-semibold"}>
                  {isUserClock ? "YOU ARE ON THE CLOCK" : "CPU ON THE CLOCK"}
                </span>
                {" · "}
                Pick {curSlot.label} (Est. Value {curSlot.pickVal.toLocaleString()})
              </div>
              <div className="text-base font-bold text-white mt-0.5">
                {curSlot.ownerName}{" "}
                <span className="text-xs font-normal text-slate-400">
                  {curSlot.isTraded ? `via ${curSlot.origName} (${curSlot.origRecord})` : `(${curSlot.origRecord})`}
                </span>
              </div>
            </div>
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              Progress: {cursor} / {slots.length}
            </div>
          </>
        )}
      </section>

      {/* 3-Column Draft Room */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Big Board */}
        <section className="lg:col-span-5 bg-[#111827] border border-white/10 rounded-xl p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-bold text-white">Rookie Big Board ({draftYr})</h2>
            <div className="flex gap-1">
              {(["ALL", "QB", "RB", "WR", "TE"] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setPosFilter(pos)}
                  className={`px-2 py-1 rounded text-xs font-semibold cursor-pointer ${
                    posFilter === pos
                      ? "bg-emerald-500 text-slate-950"
                      : "bg-[#0B0F17] text-slate-400 border border-white/10"
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter prospect..."
            className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white mb-3"
          />
          <div className="divide-y divide-white/[0.06] max-h-[540px] overflow-y-auto pr-1">
            {availPool.map((p) => (
              <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 truncate">
                  <span className={`font-mono font-bold mr-2 ${POS_COLOR[p.pos]}`}>{p.pos}</span>
                  <span className="font-semibold text-white">{p.name}</span>
                  <span className="text-slate-500 ml-1.5">· {p.team}</span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-mono text-slate-300 font-semibold tabular-nums">
                    {p.val.toLocaleString()}
                  </span>
                  <button
                    type="button"
                    disabled={!curSlot}
                    onClick={() => makePick(p.id)}
                    className={`px-2.5 py-1 rounded font-semibold cursor-pointer disabled:opacity-40 ${
                      isUserClock
                        ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                        : "bg-slate-800 hover:bg-slate-700 text-slate-200"
                    }`}
                  >
                    Draft
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Draft Board with Interactive Trade-Up Popover */}
        <section className="lg:col-span-4 bg-[#111827] border border-white/10 rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-bold text-white">Draft Board &amp; Pick Ownership</h2>
            <span className="text-[11px] text-slate-400">Click CPU pick to trade up</span>
          </div>
          <div className="space-y-1.5 max-h-[590px] overflow-y-auto pr-1">
            {slots.map((s) => {
              const canTradeUp = !s.isMine && !s.player;
              const isPopoverOpen = popoverTargetIdx === s.index;

              return (
                <div key={s.index} className="space-y-1.5">
                  <div
                    onClick={() => {
                      if (!canTradeUp) return;
                      setTradeTargetIdx(s.index);
                      setPopoverTargetIdx(isPopoverOpen ? null : s.index);
                    }}
                    className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                      s.index === cursor
                        ? "border-emerald-500 bg-emerald-500/10"
                        : isPopoverOpen
                        ? "border-sky-400 bg-sky-500/10"
                        : s.isMine
                        ? "border-indigo-500/40 bg-indigo-950/20"
                        : "border-white/10 bg-[#0B0F17]"
                    } ${canTradeUp ? "cursor-pointer hover:border-sky-500/50" : ""}`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">
                        <span className="font-mono font-bold text-slate-300 mr-2 tabular-nums">{s.label}</span>
                        <span className={s.isMine ? "font-semibold text-indigo-300" : "font-medium text-slate-200"}>
                          {s.ownerName}
                        </span>
                        {s.isTraded && <span className="text-amber-300 ml-1.5">via {s.origName}</span>}
                      </div>
                      {s.player ? (
                        <div className="mt-0.5">
                          <span className={`font-mono font-bold mr-1.5 ${POS_COLOR[s.player.pos]}`}>
                            {s.player.pos}
                          </span>
                          <span className="font-semibold text-white">{s.player.name}</span>
                        </div>
                      ) : (
                        <div className="text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <span>
                            {s.index === cursor ? "On the clock" : s.isOfficialSlot ? "Official slot" : "Projected"}
                          </span>
                          {canTradeUp && (
                            <span className="inline-flex items-center gap-0.5 text-sky-400 font-medium">
                              · Trade Up <ArrowUpRight className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <span className="font-mono text-slate-400 tabular-nums shrink-0">
                      {(s.player ? s.player.val : s.pickVal).toLocaleString()}
                    </span>
                  </div>

                  {/* Interactive Inline Trade-Up Offer Popover */}
                  {isPopoverOpen && popoverSlot && (
                    <div className="rounded-lg border border-sky-500/40 bg-[#0B0F17] p-3 space-y-2.5 text-xs shadow-lg">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-sky-300">
                            Trade Up Offer for {popoverSlot.label} ({popoverSlot.ownerName})
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                            Target Value: {popoverSlot.pickVal.toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPopoverTargetIdx(null)}
                          aria-label="Close trade-up offer"
                          className="p-1 text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {fairTradePackages.length === 0 ? (
                        <div className="text-[11px] text-slate-400">
                          No single or 2-pick combo from your remaining picks closely matches{" "}
                          {popoverSlot.pickVal.toLocaleString()}. Use the manual Pick Swap below.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {fairTradePackages.map((pkg) => (
                            <div
                              key={pkg.label}
                              className="flex items-center justify-between gap-2 bg-[#111827] border border-white/10 rounded-md px-2.5 py-2"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-white truncate">Offer: {pkg.label}</div>
                                <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                                  {pkg.totalVal.toLocaleString()} (
                                  {pkg.delta >= 0 ? `+${pkg.delta}` : pkg.delta})
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => executeTradePackage(popoverSlot, pkg.picks)}
                                className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
                              >
                                Trade Up
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: My Haul & Manual Pick Swap */}
        <section className="lg:col-span-3 space-y-5">
          <div className="bg-[#111827] border border-white/10 rounded-xl p-4">
            <h2 className="text-sm font-bold text-white mb-2">Your Needs &amp; Haul</h2>
            {myTeam && (
              <div className="grid grid-cols-4 gap-1.5 mb-3 text-center">
                {POS.map((p) => {
                  const m = myTeam.needMult[p];
                  const lbl = m >= 1.12 ? "NEED" : m <= 0.92 ? "DEEP" : "OK";
                  return (
                    <div key={p} className="rounded border border-white/10 bg-[#0B0F17] p-1.5 text-[11px]">
                      <div className="font-bold text-white">{p}</div>
                      <div className={lbl === "NEED" ? "text-rose-400" : lbl === "DEEP" ? "text-emerald-400" : "text-slate-400"}>
                        {lbl}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="divide-y divide-white/[0.06] text-xs">
              {mySlots.length === 0 ? (
                <div className="text-slate-500 py-2">You own 0 picks in {draftYr}.</div>
              ) : (
                mySlots.map((s) => (
                  <div key={s.index} className="py-2 flex items-center justify-between gap-2">
                    <span className="truncate">
                      <span className="font-mono text-slate-400 mr-1.5 tabular-nums">{s.label}</span>
                      {s.player ? (
                        <span className="font-semibold text-white">{s.player.name}</span>
                      ) : (
                        <span className="text-slate-500 italic">Pending</span>
                      )}
                    </span>
                    <span className="font-mono text-emerald-400 tabular-nums shrink-0">
                      {(s.player ? s.player.val : s.pickVal).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-[#111827] border border-white/10 rounded-xl p-4 space-y-3 text-xs">
            <h2 className="text-sm font-bold text-white">Manual Pick Swap</h2>
            <label className="block text-slate-400">
              Your Pick
              <select
                value={effectiveTradeMyIdx}
                disabled={unmadeMine.length === 0}
                onChange={(e) => setTradeMyIdx(Number(e.target.value))}
                className="mt-1 w-full bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-white disabled:opacity-50"
              >
                {unmadeMine.length === 0 ? (
                  <option value={-1}>No unmade picks left</option>
                ) : (
                  unmadeMine.map((s) => (
                    <option key={s.index} value={s.index}>
                      {s.label} ({s.pickVal.toLocaleString()})
                    </option>
                  ))
                )}
              </select>
            </label>
            <label className="block text-slate-400">
              Target Pick
              <select
                value={effectiveTradeTargetIdx}
                disabled={unmadeOthers.length === 0}
                onChange={(e) => setTradeTargetIdx(Number(e.target.value))}
                className="mt-1 w-full bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5 text-white disabled:opacity-50"
              >
                {unmadeOthers.length === 0 ? (
                  <option value={-1}>No unmade rival picks left</option>
                ) : (
                  unmadeOthers.map((s) => (
                    <option key={s.index} value={s.index}>
                      {s.label} · {s.ownerName} ({s.pickVal.toLocaleString()})
                    </option>
                  ))
                )}
              </select>
            </label>
            {myPickObj && tgPickObj && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="font-mono text-slate-300 tabular-nums">
                  {swapGap <= 350
                    ? "Even Swap"
                    : tgPickObj.index < myPickObj.index
                    ? `Add ~${swapGap.toLocaleString()} to move up`
                    : `Ask for ~${swapGap.toLocaleString()} extra to move down`}
                </div>
                <button
                  type="button"
                  onClick={handleSwapEffectivePicks}
                  className="w-full bg-emerald-600/20 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 border border-emerald-500/40 py-1.5 rounded-lg font-semibold cursor-pointer"
                >
                  Simulate Pick Swap
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
