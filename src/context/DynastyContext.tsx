import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  buildMarketEngine,
  buildTeamsFromSleeper,
  fetchJson,
  RawMarketPayload,
  runMonteCarloOdds,
  SL,
  SleeperMatchupEntry,
} from "../lib/dynastyEngine";
import {
  fetchMarketWithFallback,
  fetchNewsWithFallback,
  fetchNflStateWithFallback,
  fetchPlayersWithFallback,
  fetchWeeklyContextWithFallback,
} from "../lib/staticFallback";
import {
  getLeagueAnnotations,
  getLeaguePostureOverride,
  getSavedPreferences,
  saveLeagueAnnotations,
  saveLeaguePostureOverride,
  savePreferences,
  type PersistedPosture,
} from "../lib/persistence";
import type {
  CommandTabId,
  LeagueAnnotations,
  MarketEngineResult,
  NewsPayload,
  PlayoffOddsRow,
  SleeperDraft,
  SleeperLeague,
  SleeperLeagueUser,
  SleeperNflState,
  SleeperRoster,
  SleeperTransaction,
  SlimPlayer,
  TeamAsset,
  TeamData,
  TradedPick,
  WeeklyContextPayload,
  WorkspaceId,
} from "../types/dynasty";

interface ToastMessage {
  id: number;
  text: string;
  tone: "success" | "error" | "info";
}

export interface InspectedPlayerRef {
  sid?: string;
  name: string;
}

interface DynastyContextValue {
  usernameInput: string;
  setUsernameInput: (v: string) => void;
  season: string;
  setSeason: (v: string) => void;
  leagues: SleeperLeague[];
  activeLeague: SleeperLeague | null;
  teams: TeamData[];
  myRid: number | null;
  viewRid: number | null;
  setViewRid: (rid: number) => void;
  market: MarketEngineResult | null;
  rosters: SleeperRoster[];
  users: SleeperLeagueUser[];
  tradedPicks: TradedPick[];
  drafts: SleeperDraft[];
  playoffOdds: PlayoffOddsRow[];
  seasonWeeks: SleeperMatchupEntry[][];
  weekProgress: number;
  news: NewsPayload | null;
  weights: [number, number, number, number, number, number];
  updateWeights: (w: [number, number, number, number, number, number]) => void;
  annotations: LeagueAnnotations;
  toggleAnnotation: (kind: keyof LeagueAnnotations, assetId: string) => void;
  workspace: WorkspaceId;
  setWorkspace: (w: WorkspaceId) => void;
  commandTab: CommandTabId;
  setCommandTab: (t: CommandTabId) => void;
  navigateTo: (w: WorkspaceId, tab?: CommandTabId) => void;
  postureOverride: PersistedPosture;
  setPostureOverride: (mode: PersistedPosture) => void;
  leagueTransactions: SleeperTransaction[];
  transactionsLoading: boolean;
  loadLeagueTransactions: (force?: boolean) => Promise<void>;
  sideA: TeamAsset[];
  setSideA: React.Dispatch<React.SetStateAction<TeamAsset[]>>;
  sideB: TeamAsset[];
  setSideB: React.Dispatch<React.SetStateAction<TeamAsset[]>>;
  partnerRid: number | null;
  setPartnerRid: (rid: number | null) => void;
  loadTradeIntoCalculator: (giveAssets: TeamAsset[], getAssets: TeamAsset[], oppRid?: number) => void;
  aiDrawerOpen: boolean;
  setAiDrawerOpen: (open: boolean) => void;
  weightsModalOpen: boolean;
  setWeightsModalOpen: (open: boolean) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  inspectedPlayer: InspectedPlayerRef | null;
  setInspectedPlayer: (p: InspectedPlayerRef | null) => void;
  loading: boolean;
  statusText: string;
  errorText: string | null;
  nflState: SleeperNflState | null;
  selectedWeek: number;
  setSelectedWeek: (w: number) => void;
  weeklyContext: WeeklyContextPayload | null;
  weeklyLoading: boolean;
  weeklyError: string | null;
  weekMatchups: SleeperMatchupEntry[];
  refreshWeeklyContext: (force?: boolean) => Promise<void>;
  syncByUsername: (overrideUser?: string, overrideSeason?: string) => Promise<void>;
  selectLeagueById: (leagueId: string) => Promise<void>;
  refreshPlayerDatabase: () => Promise<void>;
  refreshNews: () => Promise<void>;
  toast: ToastMessage | null;
  showToast: (text: string, tone?: "success" | "error" | "info") => void;
}

const DynastyContext = createContext<DynastyContextValue | null>(null);

export function DynastyProvider({ children }: { children: React.ReactNode }) {
  const initialPrefs = useMemo(() => getSavedPreferences(), []);

  const [usernameInput, setUsernameInput] = useState<string>(initialPrefs.user);
  const [season, setSeason] = useState<string>(initialPrefs.season);
  const [weights, setWeights] = useState<[number, number, number, number, number, number]>(initialPrefs.weights);

  const [leagues, setLeagues] = useState<SleeperLeague[]>([]);
  const [activeLeague, setActiveLeague] = useState<SleeperLeague | null>(null);
  const [sleeperUid, setSleeperUid] = useState<string | null>(null);
  const [rosters, setRosters] = useState<SleeperRoster[]>([]);
  const [users, setUsers] = useState<SleeperLeagueUser[]>([]);
  const [tradedPicks, setTradedPicks] = useState<TradedPick[]>([]);
  const [drafts, setDrafts] = useState<SleeperDraft[]>([]);
  const [playoffOdds, setPlayoffOdds] = useState<PlayoffOddsRow[]>([]);
  const [seasonWeeks, setSeasonWeeks] = useState<SleeperMatchupEntry[][]>([]);
  const [news, setNews] = useState<NewsPayload | null>(null);

  const [rawMarket, setRawMarket] = useState<RawMarketPayload | null>(null);
  const [pmapData, setPmapData] = useState<{ ts: number; players: Record<string, SlimPlayer> } | null>(null);

  const [myRid, setMyRid] = useState<number | null>(null);
  const [viewRid, setViewRidState] = useState<number | null>(initialPrefs.viewRosterId);
  const [annotations, setAnnotations] = useState<LeagueAnnotations>({
    tradeBlockIds: [],
    untouchableIds: [],
    targetIds: [],
  });

  const [workspace, setWorkspace] = useState<WorkspaceId>("command");
  const [commandTab, setCommandTab] = useState<CommandTabId>("todo");
  const [postureOverride, setPostureOverrideState] = useState<PersistedPosture>("auto");
  const [transactionsByLeague, setTransactionsByLeague] = useState<Record<string, SleeperTransaction[]>>({});
  const [transactionsLoading, setTransactionsLoading] = useState<boolean>(false);

  const [sideA, setSideA] = useState<TeamAsset[]>([]);
  const [sideB, setSideB] = useState<TeamAsset[]>([]);
  const [partnerRid, setPartnerRid] = useState<number | null>(null);

  const [aiDrawerOpen, setAiDrawerOpen] = useState<boolean>(false);
  const [weightsModalOpen, setWeightsModalOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [inspectedPlayer, setInspectedPlayer] = useState<InspectedPlayerRef | null>(null);

  const [loading, setLoading] = useState<boolean>(false);
  const [statusText, setStatusText] = useState<string>(
    "Enter your Sleeper username to sync your live dynasty league."
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [nflState, setNflState] = useState<SleeperNflState | null>(null);
  const [selectedWeek, setSelectedWeekState] = useState<number>(13);
  const [weeklyContext, setWeeklyContext] = useState<WeeklyContextPayload | null>(null);
  const [weeklyLoading, setWeeklyLoading] = useState<boolean>(false);
  const [weeklyError, setWeeklyError] = useState<string | null>(null);
  const [matchupsByWeek, setMatchupsByWeek] = useState<Record<number, SleeperMatchupEntry[]>>({});

  const showToast = useCallback((text: string, tone: "success" | "error" | "info" = "info") => {
    setToast({ id: Date.now(), text, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3400);
    return () => clearTimeout(timer);
  }, [toast]);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const weekProgress = useMemo(() => {
    if (!activeLeague) return 0;
    const inSeason =
      activeLeague.status === "in_season" ||
      (nflState && String(nflState.season) === String(activeLeague.season) && nflState.season_type === "regular");
    if (!inSeason) return 0;
    const curWk = nflState?.display_week || nflState?.week || activeLeague.settings?.leg || 1;
    return Math.max(0, Math.min(1, (curWk - 1) / 18));
  }, [activeLeague, nflState]);

  const market = useMemo(() => {
    if (!rawMarket || !pmapData || !activeLeague) return null;
    return buildMarketEngine(rawMarket, pmapData.players, pmapData.ts, activeLeague, weights);
  }, [rawMarket, pmapData, activeLeague, weights]);

  const teams = useMemo(() => {
    if (!activeLeague || !market || !rosters.length) return [];
    return buildTeamsFromSleeper(activeLeague, rosters, users, tradedPicks, market, weekProgress);
  }, [activeLeague, market, rosters, users, tradedPicks, weekProgress]);

  const setViewRid = useCallback(
    (rid: number) => {
      setViewRidState(rid);
      setSideA([]);
      setSideB([]);
      savePreferences({ viewRosterId: rid });
    },
    []
  );

  const updateWeights = useCallback((next: [number, number, number, number, number, number]) => {
    setWeights(next);
    savePreferences({ weights: next });
  }, []);

  const toggleAnnotation = useCallback(
    (kind: keyof LeagueAnnotations, assetId: string) => {
      if (!activeLeague) return;
      setAnnotations((prev) => {
        const exists = prev[kind].includes(assetId);
        const nextList = exists ? prev[kind].filter((id) => id !== assetId) : [...prev[kind], assetId];
        const next: LeagueAnnotations = { ...prev, [kind]: nextList };
        if (kind === "tradeBlockIds" && !exists) {
          next.untouchableIds = next.untouchableIds.filter((id) => id !== assetId);
        } else if (kind === "untouchableIds" && !exists) {
          next.tradeBlockIds = next.tradeBlockIds.filter((id) => id !== assetId);
        }
        saveLeagueAnnotations(activeLeague.league_id, next);
        return next;
      });
    },
    [activeLeague]
  );

  const navigateTo = useCallback((w: WorkspaceId, tab?: CommandTabId) => {
    setWorkspace(w);
    if (w === "command" && tab) setCommandTab(tab);
  }, []);

  const setPostureOverride = useCallback(
    (mode: PersistedPosture) => {
      setPostureOverrideState(mode);
      if (activeLeague?.league_id) {
        saveLeaguePostureOverride(activeLeague.league_id, mode);
      }
    },
    [activeLeague?.league_id]
  );

  const loadTradeIntoCalculator = useCallback(
    (giveAssets: TeamAsset[], getAssets: TeamAsset[], oppRid?: number) => {
      setSideA(giveAssets);
      setSideB(getAssets);
      if (oppRid) setPartnerRid(oppRid);
      setWorkspace("command");
      setCommandTab("trade");
    },
    []
  );

  const loadLeagueData = useCallback(
    async (lg: SleeperLeague, uid: string | null, forceMarket = false) => {
      setLoading(true);
      setErrorText(null);
      setStatusText(`Syncing ${lg.name} rosters, traded picks, market feeds & schedule odds...`);
      savePreferences({ leagueId: lg.league_id });
      setAnnotations(getLeagueAnnotations(lg.league_id));
      setPostureOverrideState(getLeaguePostureOverride(lg.league_id));

      try {
        const rosterPos = lg.roster_positions || [];
        const sf = rosterPos.filter((p) => p === "SUPER_FLEX").length;
        const qb = rosterPos.filter((p) => p === "QB").length;
        const numQbs = sf > 0 || qb > 1 ? 2 : 1;
        const ppr = lg.scoring_settings?.rec ?? 1;
        const tep = lg.scoring_settings?.bonus_rec_te || 0;
        const teamsCount = lg.total_rosters || 12;

        const playoffStart = lg.settings?.playoff_week_start || 15;
        const regWeeks = Math.min(17, Math.max(1, playoffStart - 1));
        const wkPromises: Promise<SleeperMatchupEntry[]>[] = [];
        for (let w = 1; w <= regWeeks; w++) {
          wkPromises.push(
            fetchJson<SleeperMatchupEntry[]>(`${SL}/league/${lg.league_id}/matchups/${w}`).catch(() => [])
          );
        }

        const playersRes = await fetchPlayersWithFallback(forceMarket);
        const [marketRes, newsRes, nflSt, rostersRes, usersRes, tradedRes, draftsRes, allWeeks] =
          await Promise.all([
            fetchMarketWithFallback(numQbs, teamsCount, ppr, tep, forceMarket),
            fetchNewsWithFallback(playersRes.players, forceMarket).catch(() => null),
            fetchNflStateWithFallback(forceMarket).catch(() => null),
            fetchJson<SleeperRoster[]>(`${SL}/league/${lg.league_id}/rosters`),
            fetchJson<SleeperLeagueUser[]>(`${SL}/league/${lg.league_id}/users`),
            fetchJson<TradedPick[]>(`${SL}/league/${lg.league_id}/traded_picks`),
            fetchJson<SleeperDraft[]>(`${SL}/league/${lg.league_id}/drafts`).catch(() => []),
            Promise.all(wkPromises),
          ]);

        setActiveLeague(lg);
        setRawMarket(marketRes);
        setPmapData(playersRes);
        if (newsRes) setNews(newsRes);
        if (nflSt) setNflState(nflSt);
        setRosters(rostersRes);
        setUsers(usersRes);
        setTradedPicks(tradedRes);
        setDrafts(draftsRes);
        setSeasonWeeks(allWeeks);

        const weekMap: Record<number, SleeperMatchupEntry[]> = {};
        allWeeks.forEach((arr, idx) => {
          weekMap[idx + 1] = arr;
        });
        setMatchupsByWeek(weekMap);

        const initialWeek =
          nflSt && String(lg.season) === String(nflSt.season)
            ? nflSt.display_week || nflSt.week || lg.settings?.leg || 13
            : lg.settings?.leg || nflSt?.display_week || 13;
        const cleanInitialWeek = Math.min(18, Math.max(1, Number(initialWeek) || 13));
        setSelectedWeekState(cleanInitialWeek);

        const meRoster = rostersRes.find((r) => r.owner_id === uid) || rostersRes[0];
        const savedPrefs = getSavedPreferences();
        const savedViewValid =
          savedPrefs.viewRosterId && rostersRes.some((r) => r.roster_id === savedPrefs.viewRosterId);
        setMyRid(meRoster?.roster_id ?? null);
        setViewRidState(savedViewValid ? savedPrefs.viewRosterId : meRoster?.roster_id ?? null);

        const inSeason =
          lg.status === "in_season" ||
          (nflSt && String(nflSt.season) === String(lg.season) && nflSt.season_type === "regular");
        const curWk = nflSt?.display_week || nflSt?.week || lg.settings?.leg || 1;
        const wkProg = inSeason ? Math.max(0, Math.min(1, (curWk - 1) / 18)) : 0;

        const tempEngine = buildMarketEngine(marketRes, playersRes.players, playersRes.ts, lg, weights);
        const builtTeams = buildTeamsFromSleeper(lg, rostersRes, usersRes, tradedRes, tempEngine, wkProg);
        setPlayoffOdds(runMonteCarloOdds(builtTeams, allWeeks, lg));

        setSideA([]);
        setSideB([]);
        const defaultPartner = builtTeams.find((t) => t.rid !== (meRoster?.roster_id ?? null));
        setPartnerRid(defaultPartner?.rid ?? null);
        setStatusText(`Synced ${lg.name} · ${builtTeams.length} franchises · ${tempEngine.all.length} valued assets`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load league data.";
        setErrorText(msg);
        setStatusText(`Sync error: ${msg}`);
      } finally {
        setLoading(false);
      }
    },
    [weights]
  );

  const syncByUsername = useCallback(
    async (overrideUser?: string, overrideSeason?: string) => {
      const uname = (overrideUser ?? usernameInput).trim();
      const yr = overrideSeason ?? season;
      if (!uname) {
        setErrorText("Enter a Sleeper username to load your leagues.");
        return;
      }

      setLoading(true);
      setErrorText(null);
      setStatusText(`Looking up Sleeper profile for ${uname}...`);
      savePreferences({ user: uname, season: yr });

      try {
        const userObj = await fetchJson<{ user_id?: string }>(`${SL}/user/${encodeURIComponent(uname)}`);
        if (!userObj?.user_id) {
          throw new Error(`Sleeper username "${uname}" was not found.`);
        }
        setSleeperUid(userObj.user_id);

        const userLeagues = await fetchJson<SleeperLeague[]>(
          `${SL}/user/${userObj.user_id}/leagues/nfl/${yr}`
        );
        if (!userLeagues || !userLeagues.length) {
          throw new Error(`No ${yr} NFL leagues found for ${uname}.`);
        }

        setLeagues(userLeagues);
        const savedId = getSavedPreferences().leagueId;
        const chosen =
          userLeagues.find((l) => String(l.league_id) === String(savedId)) || userLeagues[0];
        await loadLeagueData(chosen, userObj.user_id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unable to sync Sleeper account.";
        setErrorText(msg);
        setStatusText(`Error: ${msg}`);
        setLoading(false);
      }
    },
    [usernameInput, season, loadLeagueData]
  );

  const selectLeagueById = useCallback(
    async (leagueId: string) => {
      const found = leagues.find((l) => String(l.league_id) === String(leagueId));
      if (!found) return;
      savePreferences({ viewRosterId: null });
      await loadLeagueData(found, sleeperUid);
    },
    [leagues, sleeperUid, loadLeagueData]
  );

  const refreshPlayerDatabase = useCallback(async () => {
    setLoading(true);
    setStatusText("Refreshing 24h Sleeper NFL player database & market feeds...");
    try {
      const playersRes = await fetchPlayersWithFallback(true);
      setPmapData(playersRes);
      if (activeLeague) {
        await loadLeagueData(activeLeague, sleeperUid, true);
      }
      showToast("Refreshed Sleeper player database and market feeds.", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Refresh failed.";
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [activeLeague, sleeperUid, loadLeagueData, showToast]);

  const refreshNews = useCallback(async () => {
    try {
      const newsRes = await fetchNewsWithFallback(pmapData?.players || {}, true);
      if (newsRes) setNews(newsRes);
      showToast("Updated live Sleeper player news and trending pulse.", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to refresh news.";
      showToast(msg, "error");
    }
  }, [pmapData, showToast]);

  const matchupsRef = useRef<Record<number, SleeperMatchupEntry[]>>({});
  useEffect(() => {
    matchupsRef.current = matchupsByWeek;
  }, [matchupsByWeek]);

  const loadWeeklyForWeek = useCallback(
    async (wk: number, force = false) => {
      if (!activeLeague) return;
      setWeeklyLoading(true);
      setWeeklyError(null);
      try {
        const targetSeason =
          nflState && Number(activeLeague.season) > Number(nflState.season)
            ? nflState.season
            : activeLeague.season;
        const [ctx, extraMatch] = await Promise.all([
          fetchWeeklyContextWithFallback(targetSeason, wk, force),
          !matchupsRef.current[wk] || force
            ? fetchJson<SleeperMatchupEntry[]>(`${SL}/league/${activeLeague.league_id}/matchups/${wk}`).catch(
                () => []
              )
            : Promise.resolve(null),
        ]);
        setWeeklyContext(ctx);
        if (extraMatch) {
          setMatchupsByWeek((prev) => ({ ...prev, [wk]: extraMatch }));
        }
      } catch (err) {
        setWeeklyError(err instanceof Error ? err.message : "Failed to load weekly NFL stats.");
      } finally {
        setWeeklyLoading(false);
      }
    },
    [activeLeague, nflState]
  );

  const setSelectedWeek = useCallback((w: number) => {
    setSelectedWeekState(Math.min(18, Math.max(1, w)));
  }, []);

  const refreshWeeklyContext = useCallback(
    async (force = true) => {
      await loadWeeklyForWeek(selectedWeek, force);
    },
    [loadWeeklyForWeek, selectedWeek]
  );

  useEffect(() => {
    if (!activeLeague) return;
    void loadWeeklyForWeek(selectedWeek, false);
  }, [activeLeague, selectedWeek, loadWeeklyForWeek]);

  const txCacheRef = useRef<Record<string, SleeperTransaction[]>>({});
  useEffect(() => {
    txCacheRef.current = transactionsByLeague;
  }, [transactionsByLeague]);

  const loadLeagueTransactions = useCallback(
    async (force = false) => {
      if (!activeLeague) return;
      const lid = activeLeague.league_id;
      if (!force && txCacheRef.current[lid]) return;
      setTransactionsLoading(true);
      try {
        const reqs: Promise<SleeperTransaction[]>[] = [];
        for (let w = 1; w <= 18; w++) {
          reqs.push(
            fetchJson<SleeperTransaction[]>(`${SL}/league/${lid}/transactions/${w}`).catch(() => [])
          );
        }
        const weeks = await Promise.all(reqs);
        const completed = weeks
          .flat()
          .filter((tx) => tx.type === "trade" && tx.status === "complete")
          .sort((a, b) => b.status_updated - a.status_updated);
        setTransactionsByLeague((prev) => ({ ...prev, [lid]: completed }));
      } finally {
        setTransactionsLoading(false);
      }
    },
    [activeLeague]
  );

  // Auto-resume saved Sleeper user once on initial mount
  const didAutoSync = useRef(false);
  useEffect(() => {
    if (!didAutoSync.current && initialPrefs.user) {
      didAutoSync.current = true;
      void syncByUsername(initialPrefs.user, initialPrefs.season);
    }
  }, [initialPrefs.user, initialPrefs.season, syncByUsername]);

  const leagueTransactions = activeLeague ? transactionsByLeague[activeLeague.league_id] || [] : [];

  const value: DynastyContextValue = {
    usernameInput,
    setUsernameInput,
    season,
    setSeason,
    leagues,
    activeLeague,
    teams,
    myRid,
    viewRid,
    setViewRid,
    market,
    rosters,
    users,
    tradedPicks,
    drafts,
    playoffOdds,
    seasonWeeks,
    weekProgress,
    news,
    weights,
    updateWeights,
    annotations,
    toggleAnnotation,
    workspace,
    setWorkspace,
    commandTab,
    setCommandTab,
    navigateTo,
    postureOverride,
    setPostureOverride,
    leagueTransactions,
    transactionsLoading,
    loadLeagueTransactions,
    sideA,
    setSideA,
    sideB,
    setSideB,
    partnerRid,
    setPartnerRid,
    loadTradeIntoCalculator,
    aiDrawerOpen,
    setAiDrawerOpen,
    weightsModalOpen,
    setWeightsModalOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    inspectedPlayer,
    setInspectedPlayer,
    loading,
    statusText,
    errorText,
    nflState,
    selectedWeek,
    setSelectedWeek,
    weeklyContext,
    weeklyLoading,
    weeklyError,
    weekMatchups: matchupsByWeek[selectedWeek] || [],
    refreshWeeklyContext,
    syncByUsername,
    selectLeagueById,
    refreshPlayerDatabase,
    refreshNews,
    toast,
    showToast,
  };

  return <DynastyContext.Provider value={value}>{children}</DynastyContext.Provider>;
}

export function useDynasty() {
  const ctx = useContext(DynastyContext);
  if (!ctx) throw new Error("useDynasty must be used inside DynastyProvider");
  return ctx;
}
