export type Position = "QB" | "RB" | "WR" | "TE";
export type AssetPos = Position | "PICK";

export type WorkspaceId =
  | "command"
  | "trade-market"
  | "power-audit"
  | "draft-central"
  | "mock-draft"
  | "history"
  | "draftkings";

export type CommandTabId =
  | "todo"
  | "trade"
  | "roster"
  | "lineup"
  | "waivers";

export interface SleeperUser {
  user_id: string;
  username: string;
  display_name?: string;
  avatar?: string | null;
}

export interface SleeperLeague {
  league_id: string;
  name: string;
  season: string;
  status?: string;
  total_rosters: number;
  roster_positions?: string[];
  previous_league_id?: string | null;
  scoring_settings?: Record<string, number>;
  settings?: {
    leg?: number;
    playoff_week_start?: number;
    playoff_teams?: number;
    taxi_slots?: number;
    taxi_years?: number;
    reserve_slots?: number;
    trade_deadline?: number;
    draft_rounds?: number;
    max_keepers?: number;
    [key: string]: number | undefined;
  };
}

export interface SleeperRoster {
  roster_id: number;
  owner_id: string | null;
  players?: string[];
  starters?: string[];
  taxi?: string[];
  reserve?: string[];
  settings: {
    wins?: number;
    losses?: number;
    ties?: number;
    fpts?: number;
    fpts_decimal?: number;
    ppts?: number;
    ppts_decimal?: number;
    [key: string]: number | undefined;
  };
}

export interface SleeperLeagueUser {
  user_id: string;
  display_name?: string;
  avatar?: string | null;
  metadata?: {
    team_name?: string;
    avatar?: string;
  };
}

export interface TradedPick {
  season: string;
  round: number;
  roster_id: number;
  owner_id: number;
  previous_owner_id?: number;
}

export interface SleeperDraft {
  draft_id: string;
  season: string;
  type: string;
  status: string;
  slot_to_roster_id?: Record<string, number>;
  settings?: {
    rounds?: number;
    teams?: number;
  };
}

export interface SlimPlayer {
  first_name: string;
  last_name: string;
  full_name: string;
  position: string;
  team: string;
  college: string;
  age: number | null;
  injury_status: string | null;
  depth_chart_order: number | null;
  years_exp: number | null;
  news_updated: number | null;
}

export interface LeagueFormat {
  numQbs: 1 | 2;
  ppr: number;
  teams: number;
  tep: number;
  bench: number;
  starterSlots: string[];
}

export interface MarketItem {
  sid: string;
  name: string;
  pos: AssetPos;
  age: number | null;
  team: string;
  fc: number;
  sgf: number | null;
  sc: number | null;
  dd: number | null;
  dp: number | null;
  ecr: number | null;
  ecrSd: number | null;
  adds48h: number;
  drops48h: number;
  pick: boolean;
  trend: number;
  rank: number;
  v: number;
}

export interface TeamAsset {
  id: string;
  name: string;
  pos: AssetPos;
  age: number | null;
  team: string;
  fc: number;
  sgf: number | null;
  sc: number | null;
  dd: number | null;
  dp: number | null;
  ecr: number | null;
  ecrSd: number | null;
  v: number;
  trend: number;
  pick: boolean;
  year?: number;
  round?: number;
  tier?: "Early" | "Mid" | "Late";
  viaName?: string;
  onTaxi?: boolean;
  onIR?: boolean;
  yearsExp?: number;
  injury?: string | null;
  newsUpdated?: number | null;
}

export interface TeamData {
  rid: number;
  ownerId: string | null;
  name: string;
  avatar: string | null;
  wins: number;
  losses: number;
  fpts: number;
  maxPf: number;
  raw: SleeperRoster;
  assets: TeamAsset[];
  playersOnly: TeamAsset[];
  picksOnly: TeamAsset[];
  totalV: number;
  starterV: number;
  picksV: number;
  wAge: number;
  cliffCount: number;
  y1: number;
  y2: number;
  y3: number;
  byPos: Record<Position, TeamAsset[]>;
}

export interface MarketEngineResult {
  fmt: LeagueFormat;
  pmap: Record<string, SlimPlayer>;
  cacheTs: number;
  snapshotUpdatedAt: string | null;
  sources: {
    fcCount: number;
    sgfOk: boolean;
    scOk: boolean;
    ddOk: boolean;
    dpOk: boolean;
  };
  all: MarketItem[];
  bySid: Map<string, MarketItem>;
  pickValue: (year: number | string, round: number, tier?: "Early" | "Mid" | "Late" | null) => number;
  getRookieBoard: () => Array<{ sid?: string; name: string; pos: Position; college: string; v: number }>;
}

export interface NewsPulseItem {
  id: string;
  count?: number;
  name: string;
  pos: string;
  team: string;
  age: number | null;
  injury: string | null;
  depthOrder?: number | null;
  newsUpdated: number | null;
}

export interface NewsPayload {
  ts: number;
  adds: NewsPulseItem[];
  drops: NewsPulseItem[];
  recentUpdates: NewsPulseItem[];
}

export interface PlayoffOddsRow {
  rid: number;
  name: string;
  actualWins: number;
  actualLosses: number;
  fpts: number;
  allPlayW: number;
  allPlayL: number;
  expectedWins: number;
  scheduleLuck: number;
  avgWeeklyPts: number;
  stdWeeklyPts: number;
  playoffPct: number;
  byePct: number;
  champPct: number;
  projSeedAvg: number;
  topPickPct: number;
}

export interface LeagueAnnotations {
  tradeBlockIds: string[];
  untouchableIds: string[];
  targetIds: string[];
}

export interface SavedPreferences {
  user: string;
  season: string;
  leagueId: string;
  viewRosterId: number | null;
  repo: string;
  weights: [number, number, number, number, number, number];
}

export interface SleeperNflState {
  week: number;
  leg: number;
  season: string;
  season_type: string;
  display_week: number;
}

export interface WeeklyProjectionEntry {
  playerId: string;
  pos: Position;
  team: string;
  opponent: string | null;
  injuryStatus: string | null;
  injuryBodyPart: string | null;
  injuryNotes: string | null;
  adpPpr: number | null;
  stats: Record<string, number>;
}

export interface PlayerRecentWeek {
  week: number;
  team: string;
  opponent: string | null;
  ptsPpr: number;
  ptsHalf: number;
  ptsStd: number;
  offSnaps: number;
  tmOffSnaps: number;
  snapPct: number | null;
  targets: number;
  receptions: number;
  recYds: number;
  recTds: number;
  rzTargets: number;
  airYards: number;
  rushAtt: number;
  rushYds: number;
  rushTds: number;
  rzRushAtt: number;
  passAtt: number;
  passYds: number;
  passTds: number;
  passInt: number;
  rawStats: Record<string, number>;
}

export interface DvpTeamEntry {
  avgAllowed: number;
  deltaVsLeague: number;
  rank: number; // 1 = softest matchup, 32 = toughest
  games: number;
}

export interface WeeklyContextPayload {
  cachedAt: number;
  season: string;
  week: number;
  nflState: SleeperNflState;
  projections: Record<string, WeeklyProjectionEntry>;
  recentStats: Record<string, PlayerRecentWeek[]>;
  dvp: Record<string, Record<Position, DvpTeamEntry>>;
}

export interface DismissedActionRecord {
  actionKey: string;
  dismissedDay: string;
  dismissedAt: number;
  convictionAtDismiss: number;
  hardSuppressCount: number;
  lastReasonHash: string;
}

export interface SleeperTransaction {
  transaction_id: string;
  type: string;
  status: string;
  status_updated: number;
  roster_ids?: number[];
  adds?: Record<string, number>;
  draft_picks?: Array<{ season: string; round: number; owner_id: number }>;
}

export type DkSlateMode = "classic" | "showdown";
export type DkPosition = "QB" | "RB" | "WR" | "TE" | "K" | "DST";
export type DkSlotLabel = "QB" | "RB" | "WR" | "TE" | "FLEX" | "DST" | "CPT";

export interface DkSlateSummary {
  draftGroupId: number;
  gameTypeId: number;
  mode: DkSlateMode;
  label: string;
  contestTitle: string;
  startTime: string;
  gameCount: number;
  playerCount: number;
  hasSalaries: boolean;
  salaryCap: number;
  contestCount: number;
}

export interface DkCompetition {
  competitionId: number;
  name: string;
  awayTeam: string;
  homeTeam: string;
  startTime: string;
  venue: string;
  isDome: boolean;
  weatherIcon: string | null;
}

export interface DkRawDraftable {
  draftableId: number;
  playerId: number;
  playerDkId: number;
  displayName: string;
  shortName: string;
  position: DkPosition;
  rosterSlotId: number;
  isCaptain: boolean;
  flexEligible: boolean;
  salary: number;
  flexBaseSalary: number;
  teamAbbreviation: string;
  opponentAbbreviation: string;
  isHome: boolean;
  competitionId: number;
  matchup: string;
  startTime: string;
  isDome: boolean;
  fppg: number;
  oprk: string;
  oprkRank: number | null;
  oprkQuality: "High" | "Medium" | "Low" | null;
  status: string;
  newsStatus: string;
  playerImage: string | null;
}

export interface DkSlatePayload {
  draftGroupId: number;
  mode: DkSlateMode;
  salaryCap: number;
  cachedAt: number;
  ttlMs: number;
  source: "draftkings-live" | "csv-import";
  competitions: DkCompetition[];
  players: DkRawDraftable[];
}

export interface DkLineupSlot {
  slotIndex: number;
  slotLabel: DkSlotLabel;
  acceptedPositions: DkPosition[];
  player: DkEnrichedPlayer | null;
}

export interface DkEnrichedPlayer extends DkRawDraftable {
  key: string; // unique key (`${playerId}|${isCaptain ? 'CPT' : 'FLEX'}`)
  sleeperId: string | null;
  sleeperProjPts: number | null;
  recentSnapPct: number | null;
  recentAvgPts: number | null;
  dvpRank: number | null;
  projPts: number;
  customProjPts: number | null;
  effectiveProj: number;
  floorPts: number;
  ceilingPts: number;
  valuePer1k: number;
  valueTier: "Core Value" | "Strong Value" | "Fair" | "Low Value";
  edgeNote: string;
}

export interface DkSavedLineup {
  id: string;
  name: string;
  draftGroupId: number;
  slateLabel: string;
  mode: DkSlateMode;
  strategy: string;
  stackMode: string;
  salaryUsed: number;
  salaryCap: number;
  projPts: number;
  ceilingPts: number;
  createdAt: number;
  slots: Array<{
    slotLabel: DkSlotLabel;
    playerKey: string;
    playerId: number;
    playerDkId: number;
    displayName: string;
    position: DkPosition;
    teamAbbreviation: string;
    isCaptain: boolean;
    salary: number;
    projPts: number;
  }>;
}

export interface DkEntrySlotValue {
  slotLabel: DkSlotLabel;
  rawText: string;
  playerName: string;
  playerDkId: number | null;
  locked: boolean;
}

export interface DkEntryRow {
  entryId: string;
  contestName: string;
  contestId: string;
  entryFee: string;
  mode: DkSlateMode;
  slots: DkEntrySlotValue[];
}
