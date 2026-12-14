import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownUp,
  Ban,
  Check,
  Download,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Unlock,
  Upload,
  Zap,
} from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import {
  computeImpliedGameTotals,
  createEmptyLineupSlots,
  enrichDkPlayers,
  exportEntriesToDkCsv,
  exportLineupsToDkCsv,
  fetchDkSlate,
  fetchDkSlates,
  optimizeDkLineup,
  parseDraftKingsCsvBundle,
  type DkOptimizeObjective,
  type DkStackStrategy,
} from "../../lib/dkEngine";
import { norm } from "../../lib/dynastyEngine";
import {
  getDkPrefs,
  getDkSavedLineups,
  saveDkPrefs,
  saveDkSavedLineups,
} from "../../lib/persistence";
import {
  fetchNflStateWithFallback,
  fetchPlayersWithFallback,
  fetchWeeklyContextWithFallback,
} from "../../lib/staticFallback";
import type {
  DkEnrichedPlayer,
  DkEntryRow,
  DkLineupSlot,
  DkPosition,
  DkSavedLineup,
  DkSlatePayload,
  DkSlateSummary,
  SlimPlayer,
  WeeklyContextPayload,
} from "../../types/dynasty";

const PRICE_REFRESH_INTERVAL_MS = 120_000;

const POS_COLORS: Record<DkPosition, string> = {
  QB: "text-rose-400",
  RB: "text-emerald-400",
  WR: "text-sky-400",
  TE: "text-amber-400",
  K: "text-violet-400",
  DST: "text-slate-300",
};

const OPRK_COLORS: Record<string, string> = {
  High: "text-emerald-400",
  Medium: "text-slate-300",
  Low: "text-rose-400",
};

type SortCol = "proj" | "salary" | "value" | "ceiling" | "fppg";

function formatTimeShort(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatClock(ts: number): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function DraftKingsView() {
  const { weeklyContext: ctxWeekly, showToast } = useDynasty();

  const [standalonePmap, setStandalonePmap] = useState<Record<string, SlimPlayer> | null>(null);
  const [standaloneWeekly, setStandaloneWeekly] = useState<WeeklyContextPayload | null>(null);
  const effectiveWeekly = ctxWeekly || standaloneWeekly;

  const initialPrefs = useMemo(() => getDkPrefs(), []);
  const [slates, setSlates] = useState<DkSlateSummary[]>([]);
  const [selectedDgId, setSelectedDgId] = useState<number | null>(initialPrefs.lastDraftGroupId);
  const [slateData, setSlateData] = useState<DkSlatePayload | null>(null);
  const [loadingSlates, setLoadingSlates] = useState<boolean>(true);
  const [loadingSlate, setLoadingSlate] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastPriceSyncAt, setLastPriceSyncAt] = useState<number>(0);
  const [nextPollSec, setNextPollSec] = useState<number>(120);

  // Filters & table sort
  const [search, setSearch] = useState<string>("");
  const [posFilter, setPosFilter] = useState<string>("ALL");
  const [gameFilter, setGameFilter] = useState<number | "ALL">("ALL");
  const [maxSalary, setMaxSalary] = useState<number>(18000);
  const [hideOut, setHideOut] = useState<boolean>(true);
  const [showExcludedOnly, setShowExcludedOnly] = useState<boolean>(false);
  const [sortCol, setSortCol] = useState<SortCol>("proj");
  const [sortDesc, setSortDesc] = useState<boolean>(true);

  // User customization & optimizer controls
  const [customProjections, setCustomProjections] = useState<Record<string, number>>(
    initialPrefs.customProjections
  );
  const [editingProjKey, setEditingProjKey] = useState<string | null>(null);
  const [editingProjVal, setEditingProjVal] = useState<string>("");
  const [lockedKeys, setLockedKeys] = useState<string[]>([]);
  const [excludedKeys, setExcludedKeys] = useState<string[]>([]);
  const [objective, setObjective] = useState<DkOptimizeObjective>("projection");
  const [stackStrategy, setStackStrategy] = useState<DkStackStrategy>("qb_stack");
  const [enforceMinCap, setEnforceMinCap] = useState<boolean>(true);

  // Active lineup, late-swap imported entries & saved lineups
  const [lineupSlots, setLineupSlots] = useState<DkLineupSlot[]>(() =>
    createEmptyLineupSlots("classic")
  );
  const [dkEntries, setDkEntries] = useState<DkEntryRow[]>([]);
  const [selectedEntryIdx, setSelectedEntryIdx] = useState<number>(0);
  const [lastStackSummary, setLastStackSummary] = useState<string>("");
  const [savedLineups, setSavedLineups] = useState<DkSavedLineup[]>(() => getDkSavedLineups());

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const lastSlateKeyRef = useRef<string>("");

  // Fetch optional Sleeper weekly projections + player DB silently on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [pRes, stateRes] = await Promise.all([
          fetchPlayersWithFallback(false).catch(() => null),
          fetchNflStateWithFallback(false).catch(() => null),
        ]);
        if (!active) return;
        if (pRes?.players) setStandalonePmap(pRes.players);
        if (!ctxWeekly && stateRes) {
          const wkCtx = await fetchWeeklyContextWithFallback(
            stateRes.season,
            stateRes.display_week || stateRes.week || 1,
            false
          ).catch(() => null);
          if (active && wkCtx) setStandaloneWeekly(wkCtx);
        }
      } catch {
        // Non-blocking
      }
    })();
    return () => {
      active = false;
    };
  }, [ctxWeekly]);

  // Load available DraftKings NFL slates on mount
  const loadSlates = useCallback(async (force = false) => {
    setLoadingSlates(true);
    setErrorMsg(null);
    try {
      const res = await fetchDkSlates(force);
      setSlates(res.slates);
      setSelectedDgId((prev) => {
        if (prev && res.slates.some((s) => s.draftGroupId === prev && s.hasSalaries)) {
          return prev;
        }
        return res.defaultDraftGroupId ?? res.slates[0]?.draftGroupId ?? null;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load DraftKings slates.");
    } finally {
      setLoadingSlates(false);
    }
  }, []);

  useEffect(() => {
    void loadSlates(false);
  }, [loadSlates]);

  const loadSlatePrices = useCallback(
    async (dgId: number, force = false, silent = false) => {
      if (!silent) setLoadingSlate(true);
      setErrorMsg(null);
      try {
        const payload = await fetchDkSlate(dgId, force);
        const nextKey = `${payload.draftGroupId}|${payload.mode}`;
        if (lastSlateKeyRef.current !== nextKey) {
          lastSlateKeyRef.current = nextKey;
          setLineupSlots(createEmptyLineupSlots(payload.mode));
          setLockedKeys([]);
          setExcludedKeys([]);
          setPosFilter("ALL");
          setGameFilter("ALL");
          setLastStackSummary("");
          setStackStrategy(payload.mode === "showdown" ? "none" : "qb_stack");
        }
        setSlateData(payload);
        setLastPriceSyncAt(payload.cachedAt || Date.now());
        setNextPollSec(120);
        saveDkPrefs({
          lastDraftGroupId: dgId,
          customProjections,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to load DraftKings salaries.");
      } finally {
        if (!silent) setLoadingSlate(false);
      }
    },
    [customProjections]
  );

  useEffect(() => {
    if (!selectedDgId) return;
    if (slateData?.source === "csv-import" && slateData.draftGroupId === selectedDgId) return;
    void loadSlatePrices(selectedDgId, false, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDgId]);

  useEffect(() => {
    if (!selectedDgId || slateData?.source === "csv-import") return;
    const pollTimer = setInterval(() => {
      void loadSlatePrices(selectedDgId, true, true);
    }, PRICE_REFRESH_INTERVAL_MS);

    const tickTimer = setInterval(() => {
      setNextPollSec((s) => (s <= 1 ? 120 : s - 1));
    }, 1000);

    return () => {
      clearInterval(pollTimer);
      clearInterval(tickTimer);
    };
  }, [selectedDgId, slateData?.source, loadSlatePrices]);

  const enrichedPlayers = useMemo(() => {
    if (!slateData) return [];
    return enrichDkPlayers(slateData, standalonePmap, effectiveWeekly, customProjections);
  }, [slateData, standalonePmap, effectiveWeekly, customProjections]);

  const impliedTotals = useMemo(
    () => computeImpliedGameTotals(enrichedPlayers),
    [enrichedPlayers]
  );

  const playerByKey = useMemo(
    () => new Map(enrichedPlayers.map((p) => [p.key, p])),
    [enrichedPlayers]
  );

  const syncedSlots = useMemo(
    () =>
      lineupSlots.map((slot) => ({
        ...slot,
        player: slot.player ? playerByKey.get(slot.player.key) ?? slot.player : null,
      })),
    [lineupSlots, playerByKey]
  );

  const selectedSlateMeta = useMemo(
    () => slates.find((s) => s.draftGroupId === selectedDgId) || null,
    [slates, selectedDgId]
  );

  const mode = slateData?.mode || selectedSlateMeta?.mode || "classic";
  const salaryCap = slateData?.salaryCap || 50000;

  const lineupKeys = useMemo(
    () => new Set(syncedSlots.map((s) => s.player?.key).filter((k): k is string => Boolean(k))),
    [syncedSlots]
  );

  const lockedSet = useMemo(() => new Set(lockedKeys), [lockedKeys]);
  const excludedSet = useMemo(() => new Set(excludedKeys), [excludedKeys]);

  // Helper to apply a DKEntries row into lineupSlots and auto-lock started/locked slots
  const applyEntryToLineup = useCallback(
    (entry: DkEntryRow, pool: DkEnrichedPlayer[]) => {
      const byDkId = new Map<number, DkEnrichedPlayer[]>();
      const byNormName = new Map<string, DkEnrichedPlayer[]>();
      for (const p of pool) {
        if (p.playerDkId) {
          const arr = byDkId.get(p.playerDkId) || [];
          arr.push(p);
          byDkId.set(p.playerDkId, arr);
        }
        const nn = norm(p.displayName);
        if (nn) {
          const arr = byNormName.get(nn) || [];
          arr.push(p);
          byNormName.set(nn, arr);
        }
      }

      const nextSlots = createEmptyLineupSlots(entry.mode);
      const nextLocks: string[] = [];
      const nowMs = Date.now();

      entry.slots.forEach((es, idx) => {
        if (!nextSlots[idx]) return;
        const wantCpt = es.slotLabel === "CPT";
        let match: DkEnrichedPlayer | undefined;

        if (es.playerDkId) {
          const cands = byDkId.get(es.playerDkId) || [];
          match = cands.find((p) => (entry.mode === "showdown" ? p.isCaptain === wantCpt : true)) || cands[0];
        }
        if (!match && es.playerName) {
          const cands = byNormName.get(norm(es.playerName)) || [];
          match = cands.find((p) => (entry.mode === "showdown" ? p.isCaptain === wantCpt : true)) || cands[0];
        }

        if (match) {
          nextSlots[idx].player = match;
          const startMs = match.startTime ? Date.parse(match.startTime) : NaN;
          const gameStarted = Number.isFinite(startMs) && startMs <= nowMs;
          if (es.locked || gameStarted) {
            nextLocks.push(match.key);
          }
        }
      });

      setLineupSlots(nextSlots);
      setLockedKeys(Array.from(new Set(nextLocks)));
      setLastStackSummary(
        nextLocks.length > 0
          ? `Late-Swap Entry #${entry.entryId} (${nextLocks.length} locked)`
          : `Loaded Entry #${entry.entryId}`
      );
    },
    []
  );

  // Filtered & sorted player pool
  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enrichedPlayers.filter((p) => {
      if (showExcludedOnly) {
        if (!excludedSet.has(p.key)) return false;
      } else if (excludedSet.has(p.key)) {
        return false;
      }
      if (hideOut && ["OUT", "O", "IR", "SUSP", "NA"].includes(p.status.toUpperCase())) {
        return false;
      }
      if (gameFilter !== "ALL" && p.competitionId !== gameFilter) return false;
      if (p.salary > maxSalary) return false;

      if (posFilter === "CPT") {
        if (!p.isCaptain) return false;
      } else if (posFilter === "FLEX") {
        if (mode === "showdown" ? p.isCaptain : !p.flexEligible) return false;
      } else if (posFilter !== "ALL") {
        if (p.position !== posFilter) return false;
      }

      if (q) {
        const hay = `${p.displayName} ${p.teamAbbreviation} ${p.opponentAbbreviation} ${p.matchup}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const mul = sortDesc ? -1 : 1;
      if (sortCol === "salary") return (a.salary - b.salary) * mul;
      if (sortCol === "value") return (a.valuePer1k - b.valuePer1k) * mul;
      if (sortCol === "ceiling") return (a.ceilingPts - b.ceilingPts) * mul;
      if (sortCol === "fppg") return (a.fppg - b.fppg) * mul;
      return (a.effectiveProj - b.effectiveProj) * mul;
    });
    return list;
  }, [
    enrichedPlayers,
    search,
    posFilter,
    gameFilter,
    maxSalary,
    hideOut,
    showExcludedOnly,
    excludedSet,
    mode,
    sortCol,
    sortDesc,
  ]);

  const toggleSort = (col: SortCol) => {
    if (sortCol === col) setSortDesc((d) => !d);
    else {
      setSortCol(col);
      setSortDesc(true);
    }
  };

  // Lineup math
  const salaryUsed = useMemo(
    () => syncedSlots.reduce((s, slot) => s + (slot.player?.salary || 0), 0),
    [syncedSlots]
  );
  const salaryRemaining = salaryCap - salaryUsed;
  const filledCount = syncedSlots.filter((s) => Boolean(s.player)).length;
  const openCount = syncedSlots.length - filledCount;
  const avgPerOpen = openCount > 0 ? Math.floor(salaryRemaining / openCount) : 0;
  const totalProj = useMemo(
    () => Math.round(syncedSlots.reduce((s, slot) => s + (slot.player?.effectiveProj || 0), 0) * 10) / 10,
    [syncedSlots]
  );
  const totalCeiling = useMemo(
    () => Math.round(syncedSlots.reduce((s, slot) => s + (slot.player?.ceilingPts || 0), 0) * 10) / 10,
    [syncedSlots]
  );

  const addPlayerToLineup = (player: DkEnrichedPlayer) => {
    if (lineupKeys.has(player.key)) return;

    if (mode === "showdown" && syncedSlots.some((s) => s.player?.playerId === player.playerId)) {
      showToast(`${player.shortName} is already in your Showdown lineup.`, "info");
      return;
    }

    let targetIdx = -1;
    if (mode === "showdown") {
      if (player.isCaptain) {
        if (!syncedSlots[0].player) targetIdx = 0;
      } else {
        targetIdx = syncedSlots.findIndex((s, i) => i > 0 && !s.player);
      }
    } else {
      targetIdx = syncedSlots.findIndex(
        (s) => !s.player && s.slotLabel !== "FLEX" && s.acceptedPositions.includes(player.position)
      );
      if (targetIdx === -1) {
        targetIdx = syncedSlots.findIndex(
          (s) => !s.player && s.slotLabel === "FLEX" && s.acceptedPositions.includes(player.position)
        );
      }
    }

    if (targetIdx === -1) {
      showToast(`No open ${player.isCaptain ? "CPT" : player.position} slot left. Remove a player first.`, "info");
      return;
    }

    setLineupSlots((prev) =>
      prev.map((s, idx) => (idx === targetIdx ? { ...s, player } : s))
    );
    setExcludedKeys((prev) => prev.filter((k) => k !== player.key));
  };

  const removeSlotPlayer = (slotIndex: number) => {
    const removed = syncedSlots[slotIndex]?.player;
    setLineupSlots((prev) => prev.map((s, idx) => (idx === slotIndex ? { ...s, player: null } : s)));
    if (removed) {
      setLockedKeys((prev) => prev.filter((k) => k !== removed.key));
    }
  };

  const toggleLock = (player: DkEnrichedPlayer) => {
    setExcludedKeys((prev) => prev.filter((k) => k !== player.key));
    setLockedKeys((prev) => {
      const exists = prev.includes(player.key);
      if (exists) return prev.filter((k) => k !== player.key);
      return [...prev, player.key];
    });
  };

  const toggleExclude = (player: DkEnrichedPlayer) => {
    setLockedKeys((prev) => prev.filter((k) => k !== player.key));
    setExcludedKeys((prev) =>
      prev.includes(player.key) ? prev.filter((k) => k !== player.key) : [...prev, player.key]
    );
    if (lineupKeys.has(player.key)) {
      setLineupSlots((prev) =>
        prev.map((s) => (s.player?.key === player.key ? { ...s, player: null } : s))
      );
    }
  };

  const handleOptimize = () => {
    if (!enrichedPlayers.length) return;
    const mappedStack: DkStackStrategy =
      mode === "showdown"
        ? stackStrategy === "onslaught"
          ? "onslaught"
          : "none"
        : stackStrategy === "onslaught"
        ? "none"
        : stackStrategy;

    const result = optimizeDkLineup({
      mode,
      salaryCap,
      players: enrichedPlayers,
      lockedKeys,
      excludedKeys,
      objective,
      stackStrategy: mappedStack,
      minSalaryPct: enforceMinCap ? 0.9 : 0,
    });

    if (!result.ok) {
      showToast(result.error || "Could not build a valid lineup.", "error");
      return;
    }

    setLineupSlots(result.slots);
    setLastStackSummary(result.stackSummary);
    showToast(
      `${lockedKeys.length > 0 ? "Late-swapped" : "Built"} optimal $${result.salaryUsed.toLocaleString()} lineup (${result.projPts.toFixed(1)} proj pts).`,
      "success"
    );
  };

  const handleClearLineup = () => {
    setLineupSlots(createEmptyLineupSlots(mode));
    setLockedKeys([]);
    setLastStackSummary("");
  };

  const handleSaveLineup = () => {
    const missing = syncedSlots.some((s) => !s.player);
    if (missing) {
      showToast("Fill all roster slots (or run Build Optimal) before saving.", "info");
      return;
    }
    if (salaryRemaining < 0) {
      showToast("Lineup exceeds the $50,000 salary cap.", "error");
      return;
    }

    const entry: DkSavedLineup = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${mode === "showdown" ? "Showdown" : "Classic"} #${savedLineups.length + 1}`,
      draftGroupId: slateData?.draftGroupId || selectedDgId || 0,
      slateLabel: selectedSlateMeta?.label || (slateData?.source === "csv-import" ? "CSV Slate" : "NFL Slate"),
      mode,
      strategy: objective === "ceiling" ? "GPP Ceiling" : "Max Projection",
      stackMode: lastStackSummary || "Manual Build",
      salaryUsed,
      salaryCap,
      projPts: totalProj,
      ceilingPts: totalCeiling,
      createdAt: Date.now(),
      slots: syncedSlots.map((s) => ({
        slotLabel: s.slotLabel,
        playerKey: s.player!.key,
        playerId: s.player!.playerId,
        playerDkId: s.player!.playerDkId,
        displayName: s.player!.displayName,
        position: s.player!.position,
        teamAbbreviation: s.player!.teamAbbreviation,
        isCaptain: s.player!.isCaptain,
        salary: s.player!.salary,
        projPts: s.player!.effectiveProj,
      })),
    };

    const next = [entry, ...savedLineups];
    setSavedLineups(next);
    saveDkSavedLineups(next);
    showToast(`Saved ${entry.name} (${totalProj.toFixed(1)} pts).`, "success");
  };

  const loadSavedLineup = (lu: DkSavedLineup) => {
    const template = createEmptyLineupSlots(lu.mode);
    lu.slots.forEach((savedSlot, idx) => {
      if (!template[idx]) return;
      const livePlayer = playerByKey.get(savedSlot.playerKey);
      if (livePlayer) {
        template[idx].player = livePlayer;
      }
    });
    setLineupSlots(template);
    setLastStackSummary(lu.stackMode);
    showToast(`Loaded ${lu.name} with current live projections.`, "info");
  };

  const deleteSavedLineup = (id: string) => {
    const next = savedLineups.filter((l) => l.id !== id);
    setSavedLineups(next);
    saveDkSavedLineups(next);
  };

  const triggerCsvDownload = (csv: string, filename: string) => {
    if (!csv) return;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const downloadCsv = (rows: DkSavedLineup[], filename: string) => {
    triggerCsvDownload(exportLineupsToDkCsv(rows), filename);
  };

  const exportCurrentCsv = () => {
    if (syncedSlots.some((s) => !s.player)) {
      showToast("Fill all slots before exporting to DraftKings CSV.", "info");
      return;
    }

    // If imported DKEntries rows exist, preserve Entry ID / Contest Name / Contest ID metadata!
    if (dkEntries.length > 0 && dkEntries[selectedEntryIdx]) {
      const target = dkEntries[selectedEntryIdx];
      const csv = exportEntriesToDkCsv([
        {
          entryId: target.entryId,
          contestName: target.contestName,
          contestId: target.contestId,
          entryFee: target.entryFee,
          slots: syncedSlots,
        },
      ]);
      triggerCsvDownload(csv, `DKEntries_LateSwap_${target.entryId}.csv`);
      showToast(`Exported late-swap upload CSV for Entry #${target.entryId}.`, "success");
      return;
    }

    const temp: DkSavedLineup = {
      id: "current",
      name: "Current",
      draftGroupId: slateData?.draftGroupId || 0,
      slateLabel: selectedSlateMeta?.label || "NFL",
      mode,
      strategy: objective,
      stackMode: lastStackSummary,
      salaryUsed,
      salaryCap,
      projPts: totalProj,
      ceilingPts: totalCeiling,
      createdAt: Date.now(),
      slots: syncedSlots.map((s) => ({
        slotLabel: s.slotLabel,
        playerKey: s.player!.key,
        playerId: s.player!.playerId,
        playerDkId: s.player!.playerDkId,
        displayName: s.player!.displayName,
        position: s.player!.position,
        teamAbbreviation: s.player!.teamAbbreviation,
        isCaptain: s.player!.isCaptain,
        salary: s.player!.salary,
        projPts: s.player!.effectiveProj,
      })),
    };
    downloadCsv([temp], `DKEntries_${mode}_${temp.draftGroupId || "week"}.csv`);
    showToast("Exported DraftKings CSV upload file.", "success");
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = parseDraftKingsCsvBundle(text, file.name);
      let activePool = enrichedPlayers;

      if (bundle.slate) {
        lastSlateKeyRef.current = `${bundle.slate.draftGroupId}|${bundle.slate.mode}`;
        setSlateData(bundle.slate);
        setLineupSlots(createEmptyLineupSlots(bundle.slate.mode));
        setLockedKeys([]);
        setExcludedKeys([]);
        setPosFilter("ALL");
        setGameFilter("ALL");
        setLastStackSummary("");
        setStackStrategy(bundle.slate.mode === "showdown" ? "none" : "qb_stack");
        setLastPriceSyncAt(Date.now());
        activePool = enrichDkPlayers(bundle.slate, standalonePmap, effectiveWeekly, customProjections);
      }

      if (bundle.entries.length > 0) {
        setDkEntries(bundle.entries);
        setSelectedEntryIdx(0);
        applyEntryToLineup(bundle.entries[0], activePool);
        showToast(
          `Imported ${bundle.entries.length} contest entr${bundle.entries.length === 1 ? "y" : "ies"}${
            bundle.slate ? ` & ${bundle.slate.players.length} salaries` : ""
          } for late swap.`,
          "success"
        );
      } else if (bundle.slate) {
        setDkEntries([]);
        showToast(`Imported ${bundle.slate.players.length} players from ${file.name}.`, "success");
      }

      setErrorMsg(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to parse CSV.", "error");
    } finally {
      e.target.value = "";
    }
  };

  const commitCustomProjection = (player: DkEnrichedPlayer) => {
    const parsed = Number(editingProjVal);
    if (Number.isFinite(parsed) && parsed >= 0) {
      const next = { ...customProjections, [player.key]: Math.round(parsed * 10) / 10 };
      setCustomProjections(next);
      saveDkPrefs({ lastDraftGroupId: selectedDgId, customProjections: next });
    }
    setEditingProjKey(null);
  };

  const resetCustomProjection = (key: string) => {
    const next = { ...customProjections };
    delete next[key];
    setCustomProjections(next);
    saveDkPrefs({ lastDraftGroupId: selectedDgId, customProjections: next });
  };

  const posTabs =
    mode === "showdown"
      ? ["ALL", "CPT", "FLEX", "QB", "RB", "WR", "TE", "K", "DST"]
      : ["ALL", "QB", "RB", "WR", "TE", "FLEX", "DST"];

  return (
    <div className="space-y-4">
      {/* Header & Live Slate Picker */}
      <section className="bg-[#111827] border border-white/10 rounded-xl p-4 lg:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-lg lg:text-xl font-bold text-white tracking-tight">
                Weekly DraftKings DFS Optimizer
              </h1>
              <span className="text-xs font-medium text-emerald-400 tabular-nums">
                · {mode === "showdown" ? "Showdown CPT (1.5x)" : "Classic 9-Man"} · $50,000 Cap
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Live DraftKings NFL salaries &amp; OPRK blended with weekly projections, dynamic game-total stacking, and post-lock DKEntries.csv late swap.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleCsvImport(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="min-h-[40px] px-3 rounded-lg border border-white/10 bg-[#0B0F17] hover:border-slate-600 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import DK / Entries CSV</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (selectedDgId) void loadSlatePrices(selectedDgId, true, false);
                else void loadSlates(true);
              }}
              disabled={loadingSlates || loadingSlate}
              className="min-h-[40px] px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSlates || loadingSlate ? "animate-spin" : ""}`} />
              <span>Refresh Prices</span>
            </button>
          </div>
        </div>

        {/* Slate selector & live telemetry strip */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center pt-2 border-t border-white/10">
          <div className="lg:col-span-6">
            <label htmlFor="dk-slate-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
              Active NFL DraftKings Slate
            </label>
            <select
              id="dk-slate-select"
              value={selectedDgId ?? ""}
              onChange={(e) => setSelectedDgId(Number(e.target.value))}
              disabled={loadingSlates || !slates.length}
              className="w-full min-h-[40px] bg-[#0B0F17] border border-white/10 rounded-lg px-3 text-sm text-white focus:outline-none focus:border-emerald-500"
            >
              {!slates.length && <option value="">Loading DraftKings NFL slates...</option>}
              {slates.map((s) => (
                <option key={s.draftGroupId} value={s.draftGroupId}>
                  {s.hasSalaries ? s.label : `${s.label} — Salaries Pending`}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-[11px] text-slate-500 uppercase tracking-wider">Priced Pool</div>
              <div className="text-sm font-semibold text-white tabular-nums mt-0.5">
                {enrichedPlayers.length} players
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 uppercase tracking-wider">Slate Games</div>
              <div className="text-sm font-semibold text-white tabular-nums mt-0.5">
                {slateData?.competitions.length ?? selectedSlateMeta?.gameCount ?? 0} matchups
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 uppercase tracking-wider">Price Sync</div>
              <div className="text-sm font-semibold text-emerald-400 tabular-nums mt-0.5">
                {formatClock(lastPriceSyncAt)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 uppercase tracking-wider">Next Poll</div>
              <div className="text-sm font-semibold text-slate-300 tabular-nums mt-0.5">
                {slateData?.source === "csv-import" ? "CSV Mode" : `${nextPollSec}s`}
              </div>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="text-xs text-rose-400 bg-rose-950/30 border border-rose-900/50 rounded-lg px-3 py-2">
            {errorMsg}
          </div>
        )}

        {/* Matchup Environment Strip with Dynamic Implied Game Totals */}
        {slateData && slateData.competitions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => setGameFilter("ALL")}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                gameFilter === "ALL"
                  ? "bg-[#151e2e] border-emerald-500/50 text-emerald-400"
                  : "bg-[#0B0F17] border-white/10 text-slate-400 hover:text-white"
              }`}
            >
              All Games ({slateData.competitions.length})
            </button>
            {slateData.competitions.map((comp) => {
              const active = gameFilter === comp.competitionId;
              const implied = impliedTotals.get(comp.competitionId);
              return (
                <button
                  key={comp.competitionId}
                  type="button"
                  onClick={() => setGameFilter(active ? "ALL" : comp.competitionId)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs border transition-colors cursor-pointer text-left tabular-nums ${
                    active
                      ? "bg-[#151e2e] border-emerald-500/50 text-white"
                      : "bg-[#0B0F17] border-white/10 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  <span className="font-semibold">{comp.name}</span>
                  {implied ? (
                    <>
                      <span className="text-slate-600 mx-1.5">·</span>
                      <span className={implied >= 47 ? "text-emerald-400 font-semibold" : "text-slate-400"}>
                        ~{implied.toFixed(1)}
                      </span>
                    </>
                  ) : null}
                  {comp.startTime && (
                    <>
                      <span className="text-slate-600 mx-1.5">·</span>
                      <span className="text-slate-400">{formatTimeShort(comp.startTime)}</span>
                    </>
                  )}
                  {comp.isDome && (
                    <>
                      <span className="text-slate-600 mx-1.5">·</span>
                      <span className="text-sky-400">Dome</span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Main 2-Column Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: Player Pool & Value Scanner */}
        <section className="lg:col-span-7 bg-[#111827] border border-white/10 rounded-xl overflow-hidden">
          <div className="p-3.5 lg:p-4 border-b border-white/10 space-y-3">
            {/* Position Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {posTabs.map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => {
                      setShowExcludedOnly(false);
                      setPosFilter(pos);
                    }}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      posFilter === pos && !showExcludedOnly
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-[#0B0F17] text-slate-400 hover:text-white border border-white/10"
                    }`}
                  >
                    {pos}
                  </button>
                ))}
              </div>

              {excludedKeys.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowExcludedOnly((v) => !v)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    showExcludedOnly
                      ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                      : "bg-[#0B0F17] border-white/10 text-slate-400 hover:text-white"
                  }`}
                >
                  Excluded ({excludedKeys.length})
                </button>
              )}
            </div>

            {/* Search & Filters */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search player, team, or matchup..."
                  aria-label="Search DraftKings players"
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-white/10 rounded-lg pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <select
                value={maxSalary}
                onChange={(e) => setMaxSalary(Number(e.target.value))}
                aria-label="Max salary filter"
                className="min-h-[38px] bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              >
                <option value={18000}>All Salaries</option>
                <option value={8000}>Max $8,000</option>
                <option value={6500}>Max $6,500</option>
                <option value={5000}>Value &le; $5,000</option>
                <option value={4000}>Punt &le; $4,000</option>
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer min-h-[38px] px-2">
                <input
                  type="checkbox"
                  checked={hideOut}
                  onChange={(e) => setHideOut(e.target.checked)}
                  className="accent-emerald-500 rounded"
                />
                <span>Hide OUT / IR</span>
              </label>
            </div>
          </div>

          {/* Player Pool Table */}
          <div className="overflow-x-auto max-h-[680px] overflow-y-auto">
            {loadingSlate && !enrichedPlayers.length ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Loading live DraftKings player salaries...
              </div>
            ) : filteredPlayers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                {slateData && slateData.players.length === 0
                  ? "DraftKings has not released salaries for this upcoming slate yet. Pick another priced slate above or import a DKSalaries.csv."
                  : "No players match your current filters."}
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-[#0d1320] border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-2.5 pl-3.5 pr-2 font-semibold">Player</th>
                    <th className="py-2.5 px-2 font-semibold">Matchup</th>
                    <th className="py-2.5 px-2 font-semibold text-right">
                      <button type="button" onClick={() => toggleSort("salary")} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                        <span>Salary</span>
                        {sortCol === "salary" && <ArrowDownUp className="w-3 h-3 text-emerald-400" />}
                      </button>
                    </th>
                    <th className="py-2.5 px-2 font-semibold text-right hidden sm:table-cell">
                      <button type="button" onClick={() => toggleSort("fppg")} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                        <span>FPPG</span>
                        {sortCol === "fppg" && <ArrowDownUp className="w-3 h-3 text-emerald-400" />}
                      </button>
                    </th>
                    <th className="py-2.5 px-2 font-semibold text-right">
                      <button type="button" onClick={() => toggleSort("proj")} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                        <span>Proj</span>
                        {sortCol === "proj" && <ArrowDownUp className="w-3 h-3 text-emerald-400" />}
                      </button>
                    </th>
                    <th className="py-2.5 px-2 font-semibold text-right hidden md:table-cell">
                      <button type="button" onClick={() => toggleSort("ceiling")} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                        <span>Ceil</span>
                        {sortCol === "ceiling" && <ArrowDownUp className="w-3 h-3 text-emerald-400" />}
                      </button>
                    </th>
                    <th className="py-2.5 px-2 font-semibold text-right">
                      <button type="button" onClick={() => toggleSort("value")} className="inline-flex items-center gap-1 hover:text-white cursor-pointer">
                        <span>Val</span>
                        {sortCol === "value" && <ArrowDownUp className="w-3 h-3 text-emerald-400" />}
                      </button>
                    </th>
                    <th className="py-2.5 pl-2 pr-3.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredPlayers.slice(0, 160).map((p) => {
                    const inLineup = lineupKeys.has(p.key);
                    const isLocked = lockedSet.has(p.key);
                    const isExcluded = excludedSet.has(p.key);
                    const isEditing = editingProjKey === p.key;

                    return (
                      <tr
                        key={p.key}
                        className={`transition-colors ${
                          inLineup
                            ? "bg-emerald-950/20"
                            : isLocked
                            ? "bg-sky-950/20"
                            : "hover:bg-white/[0.03]"
                        }`}
                      >
                        <td className="py-2.5 pl-3.5 pr-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`font-bold w-8 shrink-0 ${POS_COLORS[p.position]}`}>
                              {p.isCaptain ? "CPT" : p.position}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-100 truncate">
                                {p.displayName}
                                {p.status && p.status !== "None" && (
                                  <span className="ml-1.5 text-[11px] font-bold text-amber-400">
                                    {p.status}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {p.teamAbbreviation}
                                {p.isCaptain ? ` · ${p.position} 1.5x` : ""}
                                {" · "}
                                {p.edgeNote}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <div className="text-slate-300">
                            {p.isHome ? "vs" : "@"} {p.opponentAbbreviation || "—"}
                          </div>
                          <div className={`text-[11px] ${OPRK_COLORS[p.oprkQuality || "Medium"]}`}>
                            OPRK {p.oprk}
                          </div>
                        </td>

                        <td className="py-2.5 px-2 text-right font-semibold text-slate-100 tabular-nums whitespace-nowrap">
                          ${p.salary.toLocaleString()}
                        </td>

                        <td className="py-2.5 px-2 text-right text-slate-400 tabular-nums hidden sm:table-cell">
                          {p.fppg > 0 ? p.fppg.toFixed(1) : "—"}
                        </td>

                        <td className="py-2.5 px-2 text-right tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              step="0.1"
                              autoFocus
                              value={editingProjVal}
                              onChange={(e) => setEditingProjVal(e.target.value)}
                              onBlur={() => commitCustomProjection(p)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") commitCustomProjection(p);
                                if (e.key === "Escape") setEditingProjKey(null);
                              }}
                              className="w-14 bg-[#0B0F17] border border-emerald-500 rounded px-1 py-0.5 text-right text-xs text-white"
                            />
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="Click to customize projection"
                                onClick={() => {
                                  setEditingProjKey(p.key);
                                  setEditingProjVal(String(p.effectiveProj));
                                }}
                                className={`font-semibold hover:underline cursor-pointer ${
                                  p.customProjPts !== null ? "text-amber-300" : "text-white"
                                }`}
                              >
                                {p.effectiveProj.toFixed(1)}
                              </button>
                              {p.customProjPts !== null && (
                                <button
                                  type="button"
                                  title="Reset custom projection"
                                  onClick={() => resetCustomProjection(p.key)}
                                  className="text-slate-500 hover:text-white cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-2 text-right text-slate-300 tabular-nums hidden md:table-cell">
                          {p.ceilingPts.toFixed(1)}
                        </td>

                        <td
                          className={`py-2.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap ${
                            p.valuePer1k >= 3.0
                              ? "text-emerald-400"
                              : p.valuePer1k >= 2.4
                              ? "text-sky-400"
                              : "text-slate-400"
                          }`}
                        >
                          {p.valuePer1k.toFixed(2)}x
                        </td>

                        <td className="py-2.5 pl-2 pr-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => addPlayerToLineup(p)}
                              disabled={inLineup}
                              title={inLineup ? "Already in lineup" : "Add to lineup"}
                              className={`min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded border transition-colors cursor-pointer ${
                                inLineup
                                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400 cursor-default"
                                  : "border-white/10 bg-[#0B0F17] text-slate-200 hover:border-emerald-500 hover:text-emerald-400"
                              }`}
                            >
                              {inLineup ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleLock(p)}
                              title={isLocked ? "Unlock player" : "Lock into optimizer"}
                              className={`min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded border transition-colors cursor-pointer ${
                                isLocked
                                  ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                                  : "border-white/10 bg-[#0B0F17] text-slate-500 hover:text-slate-200"
                              }`}
                            >
                              {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleExclude(p)}
                              title={isExcluded ? "Un-exclude player" : "Exclude from optimizer"}
                              className={`min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded border transition-colors cursor-pointer ${
                                isExcluded
                                  ? "border-rose-500/50 bg-rose-500/15 text-rose-400"
                                  : "border-white/10 bg-[#0B0F17] text-slate-500 hover:text-rose-400"
                              }`}
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* RIGHT: Lineup Builder, Late-Swap Entries, Optimizer & Saved Lineups */}
        <section className="lg:col-span-5 space-y-4">
          <div className="bg-[#111827] border border-white/10 rounded-xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">Lineup Optimizer &amp; Sheet</h2>
                <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                  Locks: <span className="text-sky-400 font-semibold">{lockedKeys.length}</span>
                  {" · "}
                  Excludes: <span className="text-rose-400 font-semibold">{excludedKeys.length}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleOptimize}
                disabled={!enrichedPlayers.length}
                className="min-h-[40px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{lockedKeys.length > 0 ? "Optimize Late Swap" : "Build Optimal"}</span>
              </button>
            </div>

            {/* Imported DKEntries Late-Swap Selector */}
            {dkEntries.length > 0 && (
              <div className="bg-[#0B0F17] border border-sky-500/30 rounded-lg p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-sky-400">
                    Imported DKEntries.csv ({dkEntries.length} entr{dkEntries.length === 1 ? "y" : "ies"})
                  </span>
                  <button
                    type="button"
                    onClick={() => setDkEntries([])}
                    className="text-slate-500 hover:text-white cursor-pointer"
                  >
                    Clear Entries
                  </button>
                </div>
                <select
                  value={selectedEntryIdx}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    setSelectedEntryIdx(idx);
                    if (dkEntries[idx]) {
                      applyEntryToLineup(dkEntries[idx], enrichedPlayers);
                    }
                  }}
                  aria-label="Select imported DraftKings contest entry"
                  className="w-full bg-[#111827] border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-white"
                >
                  {dkEntries.map((ent, idx) => (
                    <option key={`${ent.entryId}-${idx}`} value={idx}>
                      #{ent.entryId} · {ent.contestName} ({ent.entryFee})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="dk-obj" className="block text-[11px] text-slate-500 mb-1">
                  Target Objective
                </label>
                <select
                  id="dk-obj"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value as DkOptimizeObjective)}
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="projection">Cash / Median Proj</option>
                  <option value="ceiling">GPP Ceiling Upside</option>
                </select>
              </div>

              <div>
                <label htmlFor="dk-stack" className="block text-[11px] text-slate-500 mb-1">
                  Stack Strategy
                </label>
                <select
                  id="dk-stack"
                  value={stackStrategy}
                  onChange={(e) => setStackStrategy(e.target.value as DkStackStrategy)}
                  className="w-full min-h-[38px] bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  {mode === "classic" ? (
                    <>
                      <option value="qb_stack">QB + Pass Catcher</option>
                      <option value="game_stack">Game Stack + Bring-Back</option>
                      <option value="none">No Forced Stack</option>
                    </>
                  ) : (
                    <>
                      <option value="none">Balanced Correlation</option>
                      <option value="onslaught">Onslaught (4-2+ Team Skew)</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={enforceMinCap}
                onChange={(e) => setEnforceMinCap(e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>Spend at least 90% of $50,000 salary cap ($45,000+)</span>
            </label>

            {/* Salary & Projection Summary Strip */}
            <div className="grid grid-cols-4 gap-2 pt-2.5 border-t border-white/10 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Remaining</div>
                <div
                  className={`text-sm font-bold tabular-nums ${
                    salaryRemaining < 0 ? "text-rose-400" : "text-emerald-400"
                  }`}
                >
                  ${salaryRemaining.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Avg / Left</div>
                <div className="text-sm font-semibold text-slate-200 tabular-nums">
                  {openCount > 0 ? `$${avgPerOpen.toLocaleString()}` : "Full"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Proj Pts</div>
                <div className="text-sm font-bold text-white tabular-nums">
                  {totalProj.toFixed(1)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">GPP Ceil</div>
                <div className="text-sm font-semibold text-sky-400 tabular-nums">
                  {totalCeiling.toFixed(1)}
                </div>
              </div>
            </div>

            {lastStackSummary && (
              <div className="text-[11px] text-slate-300 bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1.5">
                <span className="text-slate-500">Stack:</span> {lastStackSummary}
              </div>
            )}

            {/* Roster Slots Sheet */}
            <div className="divide-y divide-white/[0.06] border border-white/10 rounded-lg overflow-hidden bg-[#0B0F17]">
              {syncedSlots.map((slot) => {
                const p = slot.player;
                const isLocked = p ? lockedSet.has(p.key) : false;
                return (
                  <div
                    key={slot.slotIndex}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs min-h-[44px]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-10 shrink-0 font-bold text-[11px] ${
                          slot.slotLabel === "CPT" ? "text-amber-400" : "text-slate-400"
                        }`}
                      >
                        {slot.slotLabel}
                      </span>

                      {p ? (
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {p.displayName}
                            {isLocked && (
                              <span className="ml-1.5 text-[10px] font-mono text-sky-400">LOCKED</span>
                            )}
                            {p.status && p.status !== "None" && (
                              <span className="ml-1.5 text-[10px] text-amber-400">{p.status}</span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate tabular-nums">
                            {p.teamAbbreviation} {p.isHome ? "vs" : "@"} {p.opponentAbbreviation}
                            {" · "}
                            {p.valuePer1k.toFixed(2)}x
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-600">Select {slot.slotLabel} from pool</span>
                      )}
                    </div>

                    {p && (
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <div className="text-right">
                          <div className="font-semibold text-slate-200">${p.salary.toLocaleString()}</div>
                          <div className="text-[11px] text-emerald-400">{p.effectiveProj.toFixed(1)} pts</div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleLock(p)}
                          title={isLocked ? "Unlock" : "Lock"}
                          className={`p-1.5 rounded cursor-pointer ${
                            isLocked ? "text-sky-400" : "text-slate-600 hover:text-slate-300"
                          }`}
                        >
                          {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>

                        <button
                          type="button"
                          onClick={() => removeSlotPlayer(slot.slotIndex)}
                          title="Remove from slot"
                          className="p-1.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={handleClearLineup}
                className="min-h-[38px] rounded-lg border border-white/10 bg-[#0B0F17] hover:border-slate-600 text-xs font-medium text-slate-300 cursor-pointer"
              >
                Clear Sheet
              </button>
              <button
                type="button"
                onClick={handleSaveLineup}
                className="min-h-[38px] rounded-lg border border-white/10 bg-[#151e2e] hover:bg-slate-800 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={exportCurrentCsv}
                className="min-h-[38px] rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-300 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{dkEntries.length > 0 ? "Export Swap" : "DK CSV"}</span>
              </button>
            </div>
          </div>

          {/* Saved Lineups Card */}
          <div className="bg-[#111827] border border-white/10 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">
                Saved Lineups ({savedLineups.length})
              </h3>
              {savedLineups.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const sameMode = savedLineups.filter((l) => l.mode === mode);
                    if (!sameMode.length) {
                      showToast(`No saved ${mode} lineups to export yet.`, "info");
                      return;
                    }
                    downloadCsv(sameMode, `DKEntries_${mode}_batch.csv`);
                    showToast(`Exported ${sameMode.length} ${mode} lineups to CSV.`, "success");
                  }}
                  className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export All ({mode})</span>
                </button>
              )}
            </div>

            {savedLineups.length === 0 ? (
              <p className="text-xs text-slate-500">
                Save builds above to compare exposures or batch-export multiple DraftKings lineups to CSV.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {savedLineups.map((lu) => (
                  <div
                    key={lu.id}
                    className="bg-[#0B0F17] border border-white/10 rounded-lg p-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">
                        {lu.name}
                        <span className="text-slate-500 font-normal"> · {lu.strategy}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                        ${lu.salaryUsed.toLocaleString()} · {lu.projPts.toFixed(1)} proj · {lu.ceilingPts.toFixed(1)} ceil
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {lu.slots.map((s) => s.displayName.split(" ").slice(-1)[0]).join(", ")}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => loadSavedLineup(lu)}
                        className="min-h-[32px] px-2.5 rounded border border-white/10 hover:border-emerald-500 text-slate-200 font-medium cursor-pointer"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSavedLineup(lu.id)}
                        aria-label="Delete saved lineup"
                        className="min-h-[32px] px-2 rounded border border-white/10 hover:border-rose-500 text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
