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
  getLeagueAnnotations,
  getSavedPreferences,
  saveLeagueAnnotations,
  savePreferences,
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
  SleeperRoster,
  SlimPlayer,
  TeamAsset,
  TeamData,
  TradedPick,
  WorkspaceId,
} from "../types/dynasty";

interface ToastMessage {
  id: number;
  text: string;
  tone: "success" | "error" | "info";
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
  news: NewsPayload | null;
  weights: [number, number, number, number, number, number];
  updateWeights: (w: [number, number, number, number, number, number]) => void;
  annotations: LeagueAnnotations;
  toggleAnnotation: (kind: keyof LeagueAnnotations, assetId: string) => void;
  workspace: WorkspaceId;
  setWorkspace: (w: WorkspaceId) => void;
  commandTab: CommandTabId;
  setCommandTab: (t: CommandTabId) => void;
  sideA: TeamAsset[];
  setSideA: React.Dispatch<React.SetStateAction<TeamAsset[]>>;
  sideB: TeamAsset[];
  setSideB: React.Dispatch<React.SetStateAction<TeamAsset[]>>;
  partnerRid: number | null;
  setPartnerRid: (rid: number | null) => void;
  loadTradeIntoCalculator: (giveAssets: TeamAsset[], getAssets: TeamAsset[], oppRid?: number) => void;
  loading: boolean;
  statusText: string;
  errorText: string | null;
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
  const [commandTab, setCommandTab] = useState<CommandTabId>("trade");

  const [sideA, setSideA] = useState<TeamAsset[]>([]);
  const [sideB, setSideB] = useState<TeamAsset[]>([]);
  const [partnerRid, setPartnerRid] = useState<number | null>(null);

  const [loading, setLoading] = useState<boolean>(false);
  const [statusText, setStatusText] = useState<string>(
    "Enter your Sleeper username to sync your live dynasty league."
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, tone: "success" | "error" | "info" = "info") => {
    setToast({ id: Date.now(), text, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3400);
    return () => clearTimeout(timer);
  }, [toast]);

  const market = useMemo(() => {
    if (!rawMarket || !pmapData || !activeLeague) return null;
    return buildMarketEngine(rawMarket, pmapData.players, pmapData.ts, activeLeague, weights);
  }, [rawMarket, pmapData, activeLeague, weights]);

  const teams = useMemo(() => {
    if (!activeLeague || !market || !rosters.length) return [];
    return buildTeamsFromSleeper(activeLeague, rosters, users, tradedPicks, market);
  }, [activeLeague, market, rosters, users, tradedPicks]);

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
        // Ensure a player isn't simultaneously on Trade Block and Untouchable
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

        const [marketRes, playersRes, newsRes, rostersRes, usersRes, tradedRes, draftsRes, allWeeks] =
          await Promise.all([
            fetchJson<RawMarketPayload>(
              `/api/market?numQbs=${numQbs}&teams=${teamsCount}&ppr=${ppr}&tep=${tep}${forceMarket ? "&force=1" : ""}`
            ),
            fetchJson<{ ts: number; players: Record<string, SlimPlayer> }>(`/api/players`),
            fetchJson<NewsPayload>(`/api/news`).catch(() => null),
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
        setRosters(rostersRes);
        setUsers(usersRes);
        setTradedPicks(tradedRes);
        setDrafts(draftsRes);

        const meRoster = rostersRes.find((r) => r.owner_id === uid) || rostersRes[0];
        const savedPrefs = getSavedPreferences();
        const savedViewValid =
          savedPrefs.viewRosterId && rostersRes.some((r) => r.roster_id === savedPrefs.viewRosterId);
        setMyRid(meRoster?.roster_id ?? null);
        setViewRidState(savedViewValid ? savedPrefs.viewRosterId : meRoster?.roster_id ?? null);

        const tempEngine = buildMarketEngine(marketRes, playersRes.players, playersRes.ts, lg, weights);
        const builtTeams = buildTeamsFromSleeper(lg, rostersRes, usersRes, tradedRes, tempEngine);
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
      const playersRes = await fetchJson<{ ts: number; players: Record<string, SlimPlayer> }>(
        `/api/players?force=1`
      );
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
      const newsRes = await fetchJson<NewsPayload>(`/api/news?force=1`);
      setNews(newsRes);
      showToast("Updated live Sleeper player news and trending pulse.", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to refresh news.";
      showToast(msg, "error");
    }
  }, [showToast]);

  // Auto-resume saved Sleeper user once on initial mount
  const didAutoSync = useRef(false);
  useEffect(() => {
    if (!didAutoSync.current && initialPrefs.user) {
      didAutoSync.current = true;
      void syncByUsername(initialPrefs.user, initialPrefs.season);
    }
  }, [initialPrefs.user, initialPrefs.season, syncByUsername]);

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
    news,
    weights,
    updateWeights,
    annotations,
    toggleAnnotation,
    workspace,
    setWorkspace,
    commandTab,
    setCommandTab,
    sideA,
    setSideA,
    sideB,
    setSideB,
    partnerRid,
    setPartnerRid,
    loadTradeIntoCalculator,
    loading,
    statusText,
    errorText,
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
