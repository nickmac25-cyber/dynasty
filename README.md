# Dynasty Desk Pro

**Dynasty Desk Pro** is a unified Dynasty Fantasy Football analytics workbench and standalone Weekly DraftKings DFS Optimizer built on React 19, TypeScript, Tailwind CSS v4, Vite 8, and an Express 5 proxy/AI server—with automatic client-side fallback support for static deployments such as GitHub Pages and offline Progressive Web App (PWA) caching.

---

## Table of Contents

1. [Architecture & Dual-Runtime Design](#architecture--dual-runtime-design)
2. [Repository Structure](#repository-structure)
3. [Data Pipeline, API Routes & Caching](#data-pipeline-api-routes--caching)
4. [Core Dynasty Valuation & League Modeling Engine](#core-dynasty-valuation--league-modeling-engine)
   - [Format Detection](#format-detection)
   - [6-Source Blended Player Valuation](#6-source-blended-player-valuation)
   - [Draft Pick Valuation & Tiering](#draft-pick-valuation--tiering)
   - [Age Curves, Depreciation Cliffs & Flags](#age-curves-depreciation-cliffs--flags)
   - [Stud-Adjusted Trade Value Curve](#stud-adjusted-trade-value-curve)
   - [Greedy Optimal Lineup Solver](#greedy-optimal-lineup-solver)
   - [Positional Room Strength & Need Scoring](#positional-room-strength--need-scoring)
   - [2,500-Iteration Monte Carlo Playoff & Luck Simulator](#2500-iteration-monte-carlo-playoff--luck-simulator)
   - [Unified Team Posture & Archetype Classification](#unified-team-posture--archetype-classification)
5. [Weekly Intelligence Engines](#weekly-intelligence-engines)
   - [Expert Start / Sit Expected Value Engine](#expert-start--sit-expected-value-engine)
   - [Waiver Wire Lab & Rebuild Guardrails](#waiver-wire-lab--rebuild-guardrails)
   - [Smart Trade Finder, Trade Hub & Historical Trade Grades](#smart-trade-finder-trade-hub--historical-trade-grades)
   - [Daily Things To Do Engine & Conviction Escalation](#daily-things-to-do-engine--conviction-escalation)
   - [Rookie Mock Draft Simulator & Franchise History](#rookie-mock-draft-simulator--franchise-history)
6. [Standalone Weekly DraftKings DFS Optimizer](#standalone-weekly-draftkings-dfs-optimizer)
   - [Slate Discovery & Live Normalization](#slate-discovery--live-normalization)
   - [Projection Synthesis & Matchup Environment Multipliers](#projection-synthesis--matchup-environment-multipliers)
   - [Classic 9-Man Beam-Search & Showdown Branch-and-Bound Solvers](#classic-9-man-beam-search--showdown-branch-and-bound-solvers)
7. [Server-Side AI GM & Trade Pitch Endpoints](#server-side-ai-gm--trade-pitch-endpoints)
8. [Client Persistence (`localStorage` Schema)](#client-persistence-localstorage-schema)
9. [GitHub Actions & PWA Support](#github-actions--pwa-support)
10. [Local Development, Build & Deployment](#local-development-build--deployment)

---

## Architecture & Dual-Runtime Design

Dynasty Desk Pro runs seamlessly across both a full-stack Node/Express runtime and a zero-backend static bundle (`base: "./"`):

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    React 19 + Tailwind CSS v4 + PWA SPA                 │
│  Unified Navigation (Shell.tsx) · Global League Context (DynastyContext)│
└───────────────────────────────┬─────────────────────────┬───────────────┘
                                │                         │
             Full-Stack Runtime │                         │ Static / CORS Fallback
             (Express on :3000) ▼                         ▼ (staticFallback.ts / dkEngine.ts)
┌──────────────────────────────────────────┐  ┌────────────────────────────────────────────┐
│               server.ts                  │  │          Direct Browser Fetches            │
│  • /api/players          (24h TTL)       │  │  • Sleeper API (/v1/players, state, stats) │
│  • /api/market           (15m TTL)       │  │  • FantasyCalc + DynastyProcess CSVs       │
│  • /api/news             (10m TTL)       │  │  • SGF / SC / DD (when CORS permits)       │
│  • /api/nfl-state        (15m TTL)       │  │  • DraftKings DraftGroups API (CORS `*`)   │
│  • /api/weekly-context   (15m TTL)       │  │  • Local snapshot ./market-data.json       │
│  • /api/dk/slates        (5m TTL)        │  │                                            │
│  • /api/dk/slate/:id     (2m TTL)        │  │  Note: /api/ai/gm & /api/ai/pitch require  │
│  • /api/ai/gm & /api/ai/pitch (Gemini)   │  │  Express server + GEMINI_API_KEY; static UI  │
└──────────────────────────────────────────┘  │  provides "Copy Dossier" / "Copy Summary". │
                                              └────────────────────────────────────────────┘
```

- **Unified Single-Sidebar Navigation & Global Overlays**: `src/lib/navigation.ts` and `src/components/Shell.tsx` consolidate the workspace into **11 crisp destinations** across four sections plus three global topbar overlays:
  - **Weekly Prep**: *Today* (`Things To Do`), *Start / Sit Lineups*, *Waiver Wire Lab*
  - **Weekly DFS**: *DraftKings DFS* (accessible immediately without connecting a Sleeper account)
  - **Roster & Trades**: *Roster, Taxi & News*, *Trade Calculator*, *Trade Market* (`Recommended Deals` | `League Needs Matrix` | `Completed Grades`)
  - **League & Draft**: *League Power & Audit* (Monte Carlo odds, 3-yr trajectory & expandable positional rooms), *Draft Central* (3-yr pick war chests, Rookie Big Board & live Sleeper draft), *Mock Draft Sim*, *Franchise History*
  - **Global Overlays (Topbar)**: **`⌘K` / `Ctrl+K` Command Palette** (instant player lookup, 6-source consensus bar, continuous 3-yr age curve & 1-click Trade/Tag actions), **Weights Modal** (6-source sliders), and **Ask AI GM Slide-Over Drawer** (context-aware Gemini chat grounded with active view, inspected player, and active trade calculator deal).

---

## Repository Structure

```text
.
├── server.ts                              # Express 5 API server, TTL caches, DK/Sleeper proxies, Gemini AI routes, Vite middleware
├── market-data.json                       # Pre-synced snapshot (DP consensus, pick values, top rookies, ECR SD volatility, 48h trending)
├── package.json                           # Scripts (dev, start, build, lint) & React 19 / Vite 8 / Express 5 dependencies
├── vite.config.ts                         # Vite config (base: "./") + vite-plugin-pwa Workbox caching & manifest
├── scripts/
│   └── fetch_market.py                    # Daily Python job updating market-data.json from DynastyProcess, FPECR & Sleeper
├── .github/workflows/
│   ├── sync-market.yml                    # Daily 11:00 UTC cron running fetch_market.py & committing market-data.json
│   ├── matchups.yml                       # Tue/Thu 08:00 UTC cron building optional matchups.json scheme edges
│   └── deploy-pages.yml                   # Builds & deploys ./dist to GitHub Pages
└── src/
    ├── App.tsx                            # Root routing across Command Center, standalone views, and DraftKings gate bypass
    ├── context/DynastyContext.tsx         # Global Sleeper session, league bundle loader, weekly context, annotations, overlays & persistence
    ├── types/dynasty.ts                   # Shared TypeScript interfaces (Market, Roster, WeeklyContext, DraftKings, Todo)
    ├── hooks/useMediaQuery.ts             # Responsive breakpoint hook
    ├── components/
    │   ├── Shell.tsx                      # Unified responsive sidebar, topbar actions (Search ⌘K, Weights, DFS, Ask AI GM), & mobile nav
    │   ├── CommandCenter.tsx              # Header KPI bar, season/week controls & active command tab host
    │   ├── CommandPalette.tsx             # Global ⌘K / Ctrl+K Spotlight player search, consensus inspection & instant trade/tag actions
    │   ├── AiGmDrawer.tsx                 # Context-aware right slide-over Gemini AI GM drawer (page, inspected player & trade context)
    │   ├── WeightsModal.tsx               # 6-source market weight customization modal
    │   ├── ConsensusRangeBar.tsx          # Compact & full 6-source market consensus spread bar (min/max/blended)
    │   ├── OfflineIndicator.tsx           # Network connectivity indicator
    │   ├── PWAInstallButton.tsx           # Install prompt handler
    │   ├── command/
    │   │   ├── TodoTab.tsx                # Daily prioritized action feed + dismissal/strong-conviction escalation UI
    │   │   ├── LineupTab.tsx              # Expert Start/Sit worksheet, xFP Luck Delta pills, strategy toggle & matchup breakdown
    │   │   ├── WaiverTab.tsx              # Waiver Wire Lab (positional need bar, FAAB bids, add/drop pairs, IR/Taxi alerts)
    │   │   ├── RosterHubTab.tsx           # Full roster inventory, 6-source consensus bars, Trade Block/Hold/Target tags & 24h news
    │   │   └── TradeCalculatorTab.tsx     # Dual-side trade evaluator, normalized Cornerstone Index, Simulate Season Impact & AI pitch
    │   └── views/
    │       ├── DraftKingsView.tsx         # Standalone Classic & Showdown DFS optimizer, DKEntries.csv late-swap, pool & CSV tools
    │       ├── PowerAuditView.tsx         # Unified Monte Carlo playoff odds, 3-yr SVG trajectory chart & expandable positional room bars
    │       ├── TradeMarketView.tsx        # Unified Recommended Deals, Mutual Positional Needs Matrix & Graded Trade Ledger
    │       ├── DraftCentralView.tsx       # Unified 3-year pick war chest inventory, Rookie Big Board & live Sleeper draft tracker
    │       ├── MockDraftView.tsx          # Interactive multi-round rookie mock draft with CPU AI & inline Trade-Up Offer popover
    │       └── HistoryView.tsx            # Multi-season linked Sleeper league history & championship trophy case
    └── lib/
        ├── navigation.ts                  # Consolidated 11-view navigation hierarchy & active state helpers
        ├── persistence.ts                 # localStorage serialization for preferences, weights, tags, dismissals & DK lineups
        ├── staticFallback.ts              # Client-side API fallback & market-data.json synthesis when Express isn't running
        ├── dynastyEngine.ts               # 6-source market blender, pick curve, continuous age curves, normalized cornerstone & Monte Carlo sim
        ├── leagueAnalysis.ts              # Shared Team Posture & Archetype evaluator + Positional Room Need scorer
        ├── startSitEngine.ts              # Expected Usage (xFP) Start/Sit model, continuous DvP Z-curve, luck deltas & H2H spread strategy
        ├── waiverEngine.ts                # Posture-aware waiver scorer, Real Ball Volume gate, rebuild filter & FAAB calculator
        ├── tradeEngine.ts                 # Trade deadline tracker & multi-angle league trade generator
        ├── todoEngine.ts                  # Daily priority aggregator, rebuild guards & dismissal/escalation state machine
        └── dkEngine.ts                    # DraftKings slate normalizer, implied game-total stacking, beam/DFS cap solvers & DKEntries late-swap CSV I/O
```

---

## Data Pipeline, API Routes & Caching

When running behind Express (`server.ts`), backend endpoints normalize, filter, and cache upstream feeds with explicit timeouts (`10s–20s`) and stale-cache fallback on upstream errors. On static hosts (where `./api/*` returns HTML instead of JSON), `src/lib/staticFallback.ts` and `src/lib/dkEngine.ts` transparently execute client-side fetches and merge with `./market-data.json`.

| Endpoint | Cache TTL & Key | Upstream Sources & Transformations | Static Fallback |
| :--- | :--- | :--- | :--- |
| `GET /api/players` | **24 hours** (singleton) | Fetches `https://api.sleeper.app/v1/players/nfl`, filters to `QB, RB, WR, TE`, and strips records to slim metadata (`full_name`, `position`, `team`, `college`, `age`, `injury_status`, `depth_chart_order`, `years_exp`, `news_updated`). | Direct Sleeper `/v1/players/nfl` slimmed client-side in `staticFallback.ts`. |
| `GET /api/market` | **15 minutes** (`numQbs\|teams\|ppr\|tep`) | Concurrently fetches **FantasyCalc** (`isDynasty=true`), **StatsGuyFantasy** (`std` / `tep` if `>0` / `bigtep` if `>=0.75`), **StatChasers** (`1qb`/`sf`, nearest `tep` in `[0, 0.25, 0.5, 0.75, 1]`, `std`/`half`/`ppr`), **DynastyDealer**, and **DynastyProcess** CSVs (6h sub-cache). Merges `rookies`, `volatility` (`ecr_sd`), and `trending` from local `market-data.json`. | Direct FantasyCalc + DP CSVs + `./market-data.json` merge (`fetchStaticMarket`). |
| `GET /api/news` | **10 minutes** (singleton) | Fetches Sleeper 24h `trending/add` (`limit=40`) and `trending/drop` (`limit=40`), enriches IDs with player metadata, and extracts the 40 most recently updated `news_updated` injured or depth-chart-1 players. | Direct Sleeper trending add/drop enrichment (`fetchStaticNews`). |
| `GET /api/nfl-state` | **15 minutes** (singleton) | Fetches `https://api.sleeper.app/v1/state/nfl` (`week`, `leg`, `season`, `season_type`, `display_week`). | Direct Sleeper `/v1/state/nfl` call. |
| `GET /api/weekly-context` | **15 minutes** (`season\|week`) | Fetches `api.sleeper.com/projections/nfl/{season}/{week}` plus up to **4 most recent completed regular-season stat weeks** (`api.sleeper.com/stats/nfl/{season}/{w}`), strips `idp_*`/zero keys, computes snap share `off_snp / tm_off_snp * 100`, and builds an empirical **Defense vs. Position (DvP)** table ranked `1` (softest, highest fantasy points allowed) to `32` (toughest). | Direct Sleeper projections + 4-week stats + client-side DvP aggregation (`fetchStaticWeeklyContext`). |
| `GET /api/dk/slates` | **5 minutes** (singleton) | Queries `draftkings.com/lobby/getcontests?sport=NFL` (with `api.draftkings.com/draftgroups/v1/?format=json` fallback), keeps salary-cap `GameTypeId` `1` (Classic), `96` (Showdown CPT), and `108` (In-Game Showdown), probes top 14 slates for live salaries, and sorts priced Classic multi-game slates first. | Direct `https://api.draftkings.com/draftgroups/v1/?format=json` (`Access-Control-Allow-Origin: *`). |
| `GET /api/dk/slate/:draftGroupId` | **2 minutes** (`draftGroupId`) | Fetches `api.draftkings.com/draftgroups/v1/draftgroups/{id}/draftables`, parses `competitions` (home/away, dome weather), deduplicates Classic FLEX slot (`rosterSlotId === 70`) copies while preserving `flexEligible`, and pairs Showdown `CPT` (`511`, `1.5x`) and `FLEX` (`512`, `1x`). | Direct `api.draftkings.com/.../draftables` (`Access-Control-Allow-Origin: *`) or `DKSalaries.csv` import. |
| `POST /api/ai/gm` & `POST /api/ai/pitch` | Uncached | Calls `@google/genai` (`gemini-4-hydrogen`) using `GEMINI_API_KEY`. | Clipboard export (`Copy Dossier` / `Copy Summary`). |

---

## Core Dynasty Valuation & League Modeling Engine

Implemented primarily in `src/lib/dynastyEngine.ts` and `src/lib/leagueAnalysis.ts`.

### Format Detection

`detectFormat(league)` inspects Sleeper `roster_positions` and `scoring_settings`:
- **QB Format (`numQbs`)**: `2` (Superflex) if `SUPER_FLEX` count `> 0` or `QB` starter count `> 1`; otherwise `1` (1QB).
- **Reception & TEP Scoring**: Reads `scoring_settings.rec` (default `1`) and `scoring_settings.bonus_rec_te` (default `0`).
- **Bench Depth**: `max(4, roster_positions.length - starterSlots.length)`.

### 6-Source Blended Player Valuation

Every player's value `v` (0–10,000+ scale) is computed in `blendValues(item, weights)` using configurable global weights defaulting to **`[25, 25, 15, 15, 10, 10]`**:

1. **FantasyCalc (25%)**: Live format-matched (`isDynasty=true`, `numQbs`, `numTeams`, `ppr`) trade-implied market value, plus `trend30Day` and `overallRank`.
2. **StatsGuyFantasy (25%)**: Pulled for `sf_dynasty` or `1qb_dynasty` in `std`, `tep`, or `bigtep`.
3. **StatChasers (15%)**: Pulled for league team count, `sf`/`1qb`, `std`/`half`/`ppr`, and nearest TEP bucket (`0, 0.25, 0.5, 0.75, 1`).
4. **DynastyDealer (15%)**: Normalized by `name|pos`; in Superflex leagues (`numQbs === 2`), QBs receive a `min(10000, value * 1.45)` adjustment to align 1QB-skewed baselines with SF economics.
5. **DynastyProcess (10%)**: Crowdsourced CSV values (`value_2qb` in SF, `value_1qb` in 1QB) matched by `norm(name)|pos`.
6. **FantasyPros Dynasty ECR Curve (10%)**: Maps DynastyProcess `ecr_sf` / `ecr_1qb` ordinal rank onto FantasyCalc's sorted value distribution (`curve[round(ecr) - 1]`).

**Missing-source renormalization**:
$$v = \operatorname{round}\!\left(\frac{\sum_{i=1}^{6} \mathbb{I}(s_i > 0 \land w_i > 0) \cdot s_i \cdot w_i}{\sum_{i=1}^{6} \mathbb{I}(s_i > 0 \land w_i > 0) \cdot w_i}\right)$$
Players missing from FantasyCalc are resolved across Sleeper IDs (`bySid`) or normalized `name|pos` (`byKey`), falling back to DynastyProcess entries if needed.

### Draft Pick Valuation & Tiering

1. **Original Owner Standings Tiering**: League rosters are sorted ascending by `(wins, fpts)`:
   - Bottom third (`idx / (N - 1) <= 0.33`) $\rightarrow$ **Early**
   - Middle third (`<= 0.67`) $\rightarrow$ **Mid**
   - Top third $\rightarrow$ **Late**
2. **Market Pick Blend**: `pickValue(year, round, tier)` averages matching year/round/tier entries from FantasyCalc's pick market and DynastyProcess `values-picks.csv`.
3. **Geometric Fallback Curve** (for distant years or missing tiers):
   $$\text{PickValue} = \operatorname{round}\!\left(\text{Anchor}_{1\text{st}} \cdot 0.52^{(\text{round}-1)} \cdot M_{\text{tier}} \cdot 0.88^{(\text{year} - \text{baseYear})}\right)$$
   where $M_{\text{Early}} = 1.32$, $M_{\text{Mid}} = 1.00$, $M_{\text{Late}} = 0.78$, and $\text{Anchor}_{1\text{st}}$ is the average market 1st (or `curve[18] || 4200`).
4. **Specific Slot Interpolation (Mock Draft)**: Inside `MockDraftView.tsx`, pick `i` of `N` in a round scales its tier value by $\text{slotFactor} = 1.08 - \frac{i}{N - 1} \cdot 0.16$ (from `1.08x` at `.01` to `0.92x` at the end of the round).

### Age Curves, Depreciation Cliffs & Flags

`projV(asset, yearsOut, weekProgress)` evaluates a **smooth piecewise-linear continuous aging curve** (`AGE_F`) anchored at positional breakpoints starting from fractional age `age + weekProgress * 0.45` (incorporating current NFL week progress so players never suffer abrupt overnight birthday cliffs; picks do not depreciate over time):

| Position | Age Cliff (`CLIFF`) | Continuous Piecewise Anchor Curve (`AGE_F`) |
| :--- | :--- | :--- |
| **QB** | `34` | `(22→1.02), (26→1.01), (32→1.00), (34→0.92), (36→0.85), (38→0.72), (41→0.58)` |
| **RB** | `26` | `(21→1.05), (23→1.03), (24.5→1.00), (26→0.91), (27→0.81), (28.5→0.68), (31→0.52)` |
| **WR** | `29` | `(21→1.04), (24→1.02), (27→1.00), (29→0.91), (30.5→0.82), (32→0.70), (34→0.56)` |
| **TE** | `30` | `(22→1.04), (25→1.02), (28→1.00), (30→0.94), (31.5→0.86), (33→0.74), (35→0.60)` |

- **Portfolio Weighted Age (`wAge`)**: Player age weighted by `max(500, v)` so deep bench scrubs don't skew core timeline age.
- **Core Cliff Count (`cliffCount`)**: Count of players with `v >= 2000` and `age >= CLIFF[pos]`.
- **Action Flags (`ageFlag`)**:
  - `Past Age Cliff` (`sell`): `age >= cliff && v > 2500`
  - `Sell Window` (`sell`): `age >= cliff - 2 && v > 4000`
  - `Rising Youth` (`buy`): `age <= 23 && trend30d > 150`
  - `Buy Dip` (`buy`): `trend30d < -400 && age < cliff - 2`
  - `Polarizing` (`vol`): DynastyProcess FantasyPros `ecr_sd >= 16`

### Stud-Adjusted Trade Value Curve & Normalized Cornerstone Index

To stop multi-player bench packages (e.g., 3-for-1 depth swaps) from falsely grading equal to an elite cornerstone, `studAdj(list)` applies a super-linear exponent (`1.8`):

$$\text{studAdj}(S) = \sum_{a \in S} \left(\frac{a.v}{100}\right)^{1.8}$$

For example, a `9,000`-value cornerstone scores `(90)^1.8 = 3,294`, whereas three `3,000`-value depth pieces (`9,000` raw total) score `3 * (30)^1.8 = 1,368`. `cornerstoneIndex(list)` normalizes this output onto an intuitive **`0–10,000`** display scale anchored against a `10,000`-value elite player (`min(10000, round((studAdj / 100^1.8) * 10000))`) and renders a **Cornerstone Concentration Bar** inside `TradeCalculatorTab`.

`TradeCalculatorTab` also includes an interactive **Simulate Season Impact** toggle that clones the league rosters with the proposed swap applied, recalculates optimal starters, and runs a 500-iteration `runMonteCarloOdds` delta showing exact **Playoff Odds (`+/- %`)**, **First-Round Bye Odds**, and **3-Year Roster Value** changes.

Trade fairness verdicts classify raw percentage gaps (`|rawB - rawA| / max(rawA, rawB)`):
- `<= 7%`: **Fair Deal** (with Stud-Adjusted Edge tiebreaker)
- `> 7%` positive: **Value Win**
- `> 7%` negative: **Overpay Alert**

### Greedy Optimal Lineup Solver

`calcOptimalStarters` sorts active starting slots strictly by fewest eligible positions first (`QB [1]`, `RB [1]`, `WR [1]`, `TE [1]` $\rightarrow$ `WRRB_FLEX / REC_FLEX [2]` $\rightarrow$ `FLEX [3]` $\rightarrow$ `SUPER_FLEX [4]`), then fills each slot greedily from the player pool sorted by descending value `v` (or `expertScore` in Start/Sit). Solving constrained slots before multi-position flexes ensures an elite QB isn't wasted in `SUPER_FLEX` ahead of a `QB` slot, or an elite RB isn't locked into `FLEX` ahead of an `RB` slot.

### Positional Room Strength & Need Scoring

`analyzeTeamPositionalRooms` evaluates every `QB, RB, WR, TE` room on two dimensions:
1. **Top-2 Market Ratio (`ratioToMedian`)**: Team's top-2 values at `pos` divided by the league median top-2 sum:
   - `>= 1.15` $\rightarrow$ **`SURPLUS`**
   - `<= 0.85` $\rightarrow$ **`NEED`**
   - Otherwise $\rightarrow$ **`NEUTRAL`**
2. **Depth & Injury Need Score (`needScore`, clamped `12–98`)**: Starting from `35`, adds:
   - `+30` if active healthy players (excluding Taxi, IR, PUP, OUT, DOUBTFUL, QUESTIONABLE) `< coreCount + 1` (where `coreCount = 2` for SF QBs, else positional starter count)
   - `+25` if active top-`coreCount` value `< 85%` of league core average
   - `+15` if at least 1 rostered player at `pos` carries an injury/IR flag
   - `+20` in Superflex (`numQbs === 2`) if fewer than 3 healthy QBs are rostered
   - Grades: `>= 65` **Thin**, `42–64` **Average**, `< 42` **Strong**.
   - Also outputs `mockNeedMult` (`1.26` if ratio `< 0.72`, `1.12` if `< 0.92`, `0.88` if `> 1.20`, else `1.0`) consumed by the Mock Draft CPU AI.

### 2,500-Iteration Monte Carlo Playoff & Luck Simulator

`runMonteCarloOdds` simulates the remainder of the regular season and single-elimination playoffs **2,500 times**:
1. **Empirical Weekly Scoring Distributions**: For each roster with $\ge 2$ completed regular-season games (`points > 0`), computes empirical $\mu$ and $\sigma = \max(12, \text{stddev})$. Pre-season or `< 2` weeks falls back to $\mu = 95 + \frac{\text{starterV}}{\max(\text{starterV})} \cdot 45$ and $\sigma = 19$.
2. **All-Play & Schedule Luck**: Tallies pairwise All-Play wins (`allPlayW - allPlayL`) across completed weeks, computes $\text{expectedWins} = \frac{\text{allPlayW}}{\text{allPlayW} + \text{allPlayL}} \cdot \text{weeks}$, and derives $\text{scheduleLuck} = \text{actualWins} - \text{expectedWins}$.
3. **Simulation Loop**: Preserves actual completed wins/FPTS, simulates every remaining scheduled H2H pairing (or synthetic round-robin pairings if future matchups aren't published) via **Box-Muller Gaussian** draws clamped at `>= 40` points, seeds top `playoff_teams`, records playoff/bye/1.01 odds (`seed === N`), and simulates single-elimination playoff rounds (supporting 6-team top-2 bye brackets as well as standard power-of-2 brackets).

### Unified Team Posture & Archetype Classification

`evaluateTeamPosture` provides one single source of truth shared across **Team Audit**, **Power Matrix**, **Waiver Lab**, **Trade Finder**, **Trade Hub**, and **Things To Do**:

| Mode | Auto-Detection Criteria | Strategic Behavior Across Engines |
| :--- | :--- | :--- |
| **`win-now`** | `playoffPct >= 62%`, OR top-34% optimal starters with `.500+` record (`wins >= losses`) | Prioritizes weekly EV, starter upgrades, RB handcuffs, healthy FA starters, and spending draft picks for difference-makers. |
| **`rebuild`** | (`playoffPct <= 38%` OR `wins + 2 < losses` OR `firstRdPicks >= 2`) **AND** bottom-half optimal starters (`starterRank > ceil(N / 2)`) | Suppresses short-term older plugs/backup TEs, protects `<=24yo` bench/taxi assets, targets youth pivots & future picks, and limits lineup alerts to inactive/bye starters. |
| **`retool`** | All middle-pack rosters between Win-Now and Rebuild | Balances current weekly ceiling with age-window pivots (`<=24yo`) and 2-for-1 consolidations. |

Plus manual posture overrides (`auto` / `win-now` / `retool` / `rebuild`) persisted per league in `localStorage`, and 5 league archetypes:
- **Dynasty Juggernaut**: Top-33% starters (`max(2, floor(N/3))`) and `wAge < 26.2`
- **Win-Now Contender**: `win-now` mode or above-median starters
- **Young Rebuilder**: Below-median starters and `wAge < 26.2`
- **Retooling**: `retool` mode (neither contender nor young rebuilder)
- **Aging Pretender**: Below-median starters and `wAge >= 26.2` without `retool` status

---

## Weekly Intelligence Engines

### Expert Start / Sit Expected Value Engine

Implemented in `src/lib/startSitEngine.ts`. Crucially, **Sleeper projections are never used as the primary driver** when recent game data is available—they are surfaced purely as `expertVsSleeper` contrast (or a `35%` secondary prior during Week 1 / 0-game IR returns).

1. **Exact League Scoring (`scoreLeagueStats`)**: Replays granular stats (`pass_yd`, `pass_td`, `pass_int`, `pass_2pt`, `pass_cmp`, `pass_fd`, `rush_yd`, `rush_td`, `rush_att`, `rush_2pt`, `rush_fd`, `rec`, `rec_yd`, `rec_td`, `rec_2pt`, `rec_fd`, `bonus_rec_te/rb/wr`, `fum_lost`, `bonus_rush_yd_100`, `bonus_rec_yd_100`, `bonus_pass_yd_300`) directly against the Sleeper league's `scoring_settings`.
2. **Expected Game Points from Opportunity (`expectedGamePtsFromUsage`)**: Strips volatile actual TDs from recent game totals and replaces them with opportunity-implied expected TDs & repeatable volume:
   - **QB**: `expPassTd = passAtt * 0.044`, `expRushTd = rzRushAtt * 0.16 + rushAtt * 0.015`
   - **RB**: `expTd = rzRushAtt * 0.20 + rzTargets * 0.16 + rushAtt * 0.018 + targets * 0.018`, plus catch-rate regression boost `max(0, targets * 0.76 - receptions)`
   - **WR / TE**: Blends `55%` non-TD actual yards/receptions + `45%` opportunity baseline (`targets * (catchRate * (ppr + tep) + 0.55) + airYards * 0.045`) where catch rate is `0.72` (TE) / `0.65` (WR), plus `expRecTd = rzTargets * 0.19 + targets * 0.032 + airYards * 0.0022`.
3. **Recency Weighting**: Weights the last 4 active games `[0.42, 0.28, 0.18, 0.12]`.
4. **Expert Baseline Synthesis**:
   - **$\ge 2$ Active Games**: `0.54 * weightedExpectedUsage + 0.31 * weightedActual + 0.15 * talentAnchor + snapRoleAdj + highSnapBonus`
   - **1 Active Game**: `0.38 * weightedExpectedUsage + 0.27 * weightedActual + 0.35 * talentAnchor + snapRoleAdj`
   - **0 Active Games**: `0.65 * talentAnchor + 0.35 * sleeperProj` (or `talentAnchor` alone), where `talentAnchor` maps dynasty value `v` on concave `0.62–0.65` power curves adjusted for PPR/TEP/PassTD settings.
5. **Role, Pace & Continuous DvP Modifiers**:
   - **Snap Trend (`snapRoleAdj`)**: `clamp(-1.6, 2.0, snapDelta * 0.06)`, plus `+0.6` for `>=80%` snap share and `-0.7` for `<35%`.
   - **Offensive Pace (`paceAdj`)**: Derived from average team offensive snaps/game across recent logs (`>=66: +0.55`, `<=57: -0.45`).
   - **Continuous DvP Curve**: Replaces discrete rank buckets with a smooth linear Z-curve `clamp(-2.0, 2.0, (16.5 - dvpRank) * 0.13)` (still labeled `Smash` for ranks `<=6`, `Favorable` `<=12`, `Tough` `>=27`), plus optional `matchups.json` scheme modifier clamped to `[-1.2, +1.2]`.
   - **Injury Penalties**: `OUT/IR/PUP/SUS/NA` or Bye = `0`; `DOUBTFUL` = `0.25x` EV (`-3.0` penalty, `0.25x` floor); `QUESTIONABLE` = `-1.0` EV (`0.76x` floor).
   - **xFP Luck Delta (`xfpDelta = xfpAvg - recentAvg`)**: Tracked per player across recent games and surfaced in `LineupTab.tsx` as emerald **`+X.X Unlucky`** (positive regression candidate) or amber **`-X.X TD Dep`** pills to explain why Expected Usage overrides raw box-score luck or Sleeper projections.
6. **Empirical Floor, Ceiling & Strategy Modes**:
   - Empirical standard deviation clamped to `[0.18 * proj, 0.62 * proj]`: `floor = (proj - 0.78 * std) * injFloorPenalty`, `ceiling = proj + 1.15 * std + max(0, matchupAdj) * 0.8 + (airYards/g >= 75 ? 1.1 : 0)`.
   - **`auto` Strategy Selector**: Computes base H2H spread (`myOptimalProj - oppProj`): spreads `>= +10` automatically switch to **`floor`** mode (`0.52 * proj + 0.42 * floor + 1.3 * highSnapBonus + 1.4 * qPenalty`); spreads `<= -10` switch to **`ceiling`** mode (`0.52 * proj + 0.42 * ceil + 0.5 * max(0, matchupAdj) + 0.6 * qPenalty`); spreads inside `(-10, +10)` run **`balanced`**.
   - Surfaces **Recommended Lineup Swaps** and **Close Start/Sit Battles** (`evDiff <= 3.8`) with plain-English factor breakdowns.

### Waiver Wire Lab & Rebuild Guardrails

Implemented in `src/lib/waiverEngine.ts`. Evaluates all unrostered NFL skill players across Sleeper:

1. **Real Ball Volume Gate (`hasRealBallVolume`)**: Prevents blocking backup tight ends or decoy wide receivers with high snap percentages from scoring as breakout pickups unless they clear minimum ball-handling/target volume:
   - **QB**: `passAtt/g >= 15` or `projPts >= 10`
   - **RB**: `touches/g >= 5.5` or `latestTouches >= 7` or `rzLooks3w >= 2` or `handcuffToMyRb`
   - **WR / TE**: `targets/g >= 3.2` or `latestTargets >= 4` or `rzLooks3w >= 2`
   Players failing this gate receive **zero** snap-share and snap-delta points in `usageScore`.
2. **Posture-Adaptive Composite Waiver Score**:
   $$\text{waiverScore} = \max\Big(0,\; (\text{valPts} + \text{projScore} + \text{usageScore} + \text{trendScore} + \text{modeBonus}) \cdot \text{needMult}\Big)$$
   - `valPts`: `min(44, dynastyVal / 90)`
   - `projScore`: `projPts * 2.45` (`win-now`), `* 1.60` (`retool`), `* 0.25` (`rebuild`)
   - `needMult`: `0.88 + (posNeedScore / 100) * 0.28`
   - **Rebuild Guardrails**: Applies `-28` penalty if `age >= 26 && dynastyVal < 1800`, `-25` penalty to low-value TEs (`age >= 25` or unknown, `dynastyVal < 1500`), and `-16` if lacking real ball volume (`dynastyVal < 1100`, non-IR). Concrete `topMoves` on rebuilders additionally require `age <= 24 || dynastyVal >= 1200`, block low-target TEs (`< 3.5 targets/g && dynastyVal < 1500`), and protect `<=24yo` bench stashes from being dropped (`d.age <= 24 && valDiff < 250` disallowed).
3. **FAAB Bid Sizing & Drop Candidates**: Computes tiered FAAB bids (`1%–45%` of budget), identifies optimal expendable bench drops (`dropScore`), detects RB handcuff fits to your rostered RB1s/2s (`handcuffToMyRb`), and emits free **IR / Taxi Slot Optimization** moves.

### Trade Market (Smart Deals, Needs Matrix & Historical Grades)

Consolidated inside `src/components/views/TradeMarketView.tsx` using segmented views (`Recommended Deals` | `League Needs Matrix` | `Completed Grades`):

- **Trade Finder (`src/lib/tradeEngine.ts`)**: Checks Sleeper `trade_deadline` (`passed`, `final-week`, `approaching <= 2 wks`, `open`, `no-deadline`), skips untouchable assets (`annotations.untouchableIds`), boosts Trade Block & Target tags (`annotations.tradeBlockIds`, `targetIds`), and evaluates partners across four deal archetypes verified via `calcOptimalStarters`:
  1. **Rebuilder / Retooler Vet-for-Pick(s)**: Sells near-cliff vets (`age >= cliff - 2`, `v >= 1800`) to contending teams for 1st/2nd round picks (`<= 16%` gap) or 2-pick packages (`vet.v >= 2800`, `<= 14%` gap) where the contender gains `>= +150` optimal starter value.
  2. **Age-Window Vet-to-Youth Pivot**: Flips an aging vet for a `<=24yo` player (`v >= 88%` of vet, `<= 14%` gap) when the contender gains `>= +100` starter value.
  3. **Contender Pick(s)-for-Starter**: Spends 1 or 2 picks (`<= 14%` / `<= 12%` gap) from non-contenders for difference-makers yielding `>= +450` starter value.
  4. **Positional 1-for-1 Arbitrage & 2-for-1 Stud Consolidation**: Cross-position 1-for-1s (`<= 12%` gap, `>= +200` starter gain for you, `>= 0` for partner; strictly youth-preserving on rebuilders) and 2-for-1 consolidations (`<= 11%` gap, `>= +400` starter gain, non-rebuilders only).
- **League Needs Matrix & Completed Grades**: Pairs surplus positional rooms (`ratioToMedian >= 1.08`) against rival needs (`<= 0.92`) with one-click handoff into `TradeCalculatorTab`, alongside a **Manager Trade Savvy Leaderboard** and **Completed Trade Ledger** grading past league trades at live 6-source values:
  - `> +1800`: **A+** | `+701..1800`: **A** | `-700..+700`: **B (Fair)** | `-1800..-701`: **C** | `< -1800`: **D**

### Daily Things To Do Engine & Conviction Escalation

Implemented in `src/lib/todoEngine.ts`. Refreshes daily (`YYYY-MM-DD` local day key in `getLocalDayKey`) by synthesizing prioritized recommendations across all four engines (`Lineup`, `Roster`, `Waivers`, `Trade`):

- **Posture-Aware Suppression**:
  - **Lineup**: Rebuilders only receive critical alerts when an active starter is `OUT/IR/Bye` (`conviction 90`); contenders/retoolers also receive swaps for any `>= +2.0 EV` upgrade.
  - **IR / Taxi**: Rebuilders keep IR opens focused on preserving bench flexibility rather than attaching low-upside waiver adds, and are never nagged to promote Taxi prospects.
  - **Waivers**: Rebuilders must pass `isRebuildWorthyAdd` (`waiverScore >= 60`, `netDynastyGain >= 100`, not a low-volume TE, and either `v >= 1200`, `<=24yo` high-volume breakout, young direct RB handcuff, or `v >= 1100` IR stash), capped at top 2 moves (3 for contenders).
  - **Trades**: Pauses automatically once the league trade deadline passes; adds `+5` (`approaching`) or `+10` (`final-week`) conviction boost before the deadline.
- **"I Don't Want To Do That" Dismissal & Strong Conviction Escalation**:
  - Dismissing an action stores `{ dismissedAt, dismissedDay, convictionAtDismiss, lastReasonHash, hardSuppressCount }` in `localStorage`.
  - Dismissed suggestions stay hidden across sessions unless **strong conviction criteria** trigger a data-driven re-alert:
    - **First dismissal (`hardSuppressCount < 2`)**: Escalates if `conviction >= 82 && (conviction - convictionAtDismiss) >= 8`, OR on a new calendar day (`dismissedDay !== dayKey`) if `conviction >= 86 && reasonHash !== lastReasonHash`.
    - **Repeated dismissal (`hardSuppressCount >= 2`)**: Strictly suppressed unless a new day hits `conviction >= 94` AND `+14` conviction jump.

### Rookie Mock Draft Simulator & Franchise History

- **`MockDraftView.tsx`**: Supports official Sleeper `slot_to_roster_id` order or projected ordering (`Standings + MaxPF`, `Record & PF`, `Roster Value`), traded pick ownership across 3–5 rounds, `PROSPECT_CLASSES` (`2027` / `2028`), 3 CPU AI drafting modes (**BPA** `100%` value, **Balanced** `70/30` using `mockNeedMult`, **Team Need** `50/50`), auto-sim / sim-to-pick / undo, and clicking any unmade CPU pick opens an inline **Trade Up Offer** popover pre-populated with fair 1-pick and 2-pick packages from your draft inventory.
- **`HistoryView.tsx`**: Walks `previous_league_id` up to 12 linked Sleeper seasons, reading `winners_bracket` (`p === 1`) and cumulative owner stats for career W-L, Win %, Championships, and Total Points.

---

## Standalone Weekly DraftKings DFS Optimizer

Implemented in `src/lib/dkEngine.ts` and `src/components/views/DraftKingsView.tsx`, and directly accessible from the unified sidebar without connecting a Sleeper league.

### Slate Discovery, Live Normalization & Post-Lock Late Swap

- Automatically polls DraftKings live salaries every **120 seconds** (`DK_SLATES_TTL = 5m`, `DK_SLATE_TTL = 2m`) with manual **Refresh Prices**, **Import DK CSV** (`DKSalaries.csv` or post-lock `DKEntries.csv`), and **Export DK CSV** (`"Name (playerDkId)"`).
- **`DKEntries.csv` Late-Swap Support (`parseDraftKingsCsvBundle` & `exportEntriesToDkCsv`)**: Automatically detects `Entry ID`, `Contest Name`, `Contest ID`, `Entry Fee`, and pre-filled `(LOCKED)` / started player slots from DraftKings `DKEntries.csv` exports, imports the embedded salary pool, locks any already-started slots in place, re-optimizes only remaining unlocked slots around the `$50,000` cap, and exports a compliant `DKEntries.csv` ready for DraftKings bulk upload.
- Supports both **Classic 9-Man (`$50,000` cap)** (`QB, RB, RB, WR, WR, WR, TE, FLEX, DST`) and **Showdown Captain Mode (`$50,000` cap)** (`CPT` at `1.5x` salary/points + `5 FLEX`).
- Maps DraftKings team aliases (`JAC -> JAX`, `WSH -> WAS`, `LA -> LAR`) to Sleeper IDs for live stat enrichment.

### Projection Synthesis & Matchup Environment Multipliers

1. **Sleeper Stat-to-DK Scoring (`calcSleeperDkProjection`)**: Converts projected Sleeper stats to DraftKings full-PPR scoring (`0.04/passYd`, `4/passTD`, `-1/INT`, `0.1/rush&recYd`, `6/rush&recTD`, `1/rec`, `-1/fumLost`) plus smooth tail modeling for DraftKings `+3 pt` **300-yd passing** and **100-yd rushing/receiving** bonuses.
2. **Baseline Blend**:
   - When both Sleeper DK projection and DK live FPPG exist: `0.52 * sleeperProj + 0.33 * dkFppg + 0.15 * recentAvgPts`
   - When FPPG is `0` (e.g., Week 1 or rookie): `0.72 * sleeperProj + 0.28 * recentAvgPts`
   - Fallback when projections are absent (DST/K/deep pool): salary-implied positional curve.
3. **Environment, Status & Captain Adjustments**:
   - **Matchup**: `OPRK High: +5.5%`, `OPRK Low: -4.5%`; otherwise Sleeper DvP `<= 8: +4.5%`, `>= 25: -4.0%`.
   - **Stadium**: Dome games `+2.5%` (non-DST).
   - **Injury Status**: `OUT/IR/SUSP/NA: 0x`, `DOUBTFUL: 0.35x`, `QUESTIONABLE: 0.94x`.
   - **Showdown Captain**: Multiplies projected points by `1.5x`.
   - **Inline Custom Projections**: Any player's projection can be edited directly in the player table and persisted locally.
4. **DK Volatility Bounds & Value Tiers**: Computes position-specific `ceilingPts` (`WR 1.52x`, `TE 1.56x`, `DST/K 1.48x`, `RB 1.44x`, `QB 1.38x`) and `floorPts` (`QB 0.64x`, `RB 0.56x`, `WR 0.45x`, `TE 0.42x`, `DST/K 0.35x`), plus `valuePer1k` (`>= 3.1x` *Core Value*, `>= 2.55x` *Strong Value*, `>= 2.0x` *Fair*).

### Classic 9-Man Beam-Search & Showdown Branch-and-Bound Solvers

`optimizeDkLineup` enforces strict `$50,000` cap, user **Locks** (including post-lock `DKEntries.csv` locked slots), **Exclusions**, objective (`Cash / Median Proj` vs `GPP Ceiling`), and an optional **90% Salary Floor (`$45,000+`)**:

- **Classic Beam-Search (`optimizeClassic`)**:
  - Enumerates valid `FLEX` positional assignments (`RB / WR / TE`), builds Pareto-bucketed positional combinations (top 10 per `$800` salary bucket), merges `(RB+TE)` pairs (top 18 per `$700` bucket), pairs `QB + DST` (applying a `-1.5` correlation penalty if your DST faces your QB), and joins with `WR` combos.
  - **Dynamic Game-Environment Stacking (`computeImpliedGameTotals`)**: Sums projected team points per matchup (`~XX.X` implied game total surfaced in slate matchup chips) and scales `game_stack` correlation bonuses dynamically by `clamp(0.75, 1.45, 0.85 + max(0, total - 41) * 0.045)` so shootouts receive stronger bring-back boosts than low-total slates:
    - `qb_stack` (**QB + Pass Catcher**): Requires $\ge 1$ same-team `WR/TE` (`+2.5`, `+1.2` per additional catcher up to 2).
    - `game_stack` (**Game Stack + Bring-Back**): Requires $\ge 1$ same-team `WR/TE` AND $\ge 1$ opposing `RB/WR/TE`, scaled by implied game total (`+4.0 * envScale` base + bring-back + double-stack bonus).
- **Showdown Branch-and-Bound (`optimizeShowdown`)**:
  - Evaluates top Captain candidates against value+projection pruned FLEX pools, forbids selecting the same `playerId` as both `CPT` and `FLEX`, applies optimistic upper-bound pruning, and supports **Balanced** vs **Onslaught (4-2 / 5-1)** (`+4.5` bonus when `>= 4` players share the CPT's NFL team).

---

## Server-Side AI GM & Trade Pitch Endpoints

Implemented in `server.ts` using `@google/genai` (`gemini-4-hydrogen`):

- **`POST /api/ai/gm`**: Multi-turn AI Dynasty GM chat grounded with a live snapshot generated by `AiGmDrawer.tsx` (league format, active workspace context, inspected player details, active Trade Calculator deal, posture & archetype, ranks, weighted age, Monte Carlo playoff/title odds, Trade Block / Untouchable lists, positional rooms, draft picks, and top 11 rivals).
- **`POST /api/ai/pitch`**: Generates a ready-to-paste 3–4 sentence Sleeper DM pitch tailored to the trade partner's record, weighted age, thinnest positional room, raw value gap, and stud-adjusted edge.

---

## Client Persistence (`localStorage` Schema)

All state persists locally per browser and per league ID via `src/lib/persistence.ts`:

| Key | Contents |
| :--- | :--- |
| `dd_user`, `dd_season`, `dd_league_id`, `sleeper_league_id`, `dd_view_rid`, `dd_repo` | Last loaded Sleeper username, season, league ID, active roster ID, and GitHub repo hint. |
| `dd_weights_v2` | Custom 6-source valuation weights array `[fc, sgf, sc, dd, dp, ecr]`. |
| `dd_tags_${leagueId}` | League-specific `{ tradeBlockIds, untouchableIds, targetIds }`. |
| `dd_posture_${leagueId}` | Manual team posture override (`"auto" \| "win-now" \| "retool" \| "rebuild"`). |
| `dd_todo_dismiss_${leagueId}` | Per-action dismissal map tracking `dismissedDay`, `convictionAtDismiss`, `lastReasonHash`, and `hardSuppressCount`. |
| `dd_todo_daily_${leagueId}` | Last local day key (`YYYY-MM-DD`) and refresh timestamp for Things To Do. |
| `dd_dk_prefs_v1` | Last selected DraftKings `draftGroupId` and inline `customProjections` map. |
| `dd_dk_saved_lineups_v1` | Up to 40 saved DraftKings lineups for exposure tracking and multi-lineup CSV export. |

---

## GitHub Actions & PWA Support

- **`.github/workflows/sync-market.yml`**: Runs daily at `11:00 UTC` via `scripts/fetch_market.py` to refresh `market-data.json` with DynastyProcess 1QB/SF values, pick curves, top 75 rookies, FantasyPros ECR standard deviations (`db_fpecr.csv.gz`), and 48-hour Sleeper trending adds/drops.
- **`.github/workflows/matchups.yml`**: Runs Tuesdays & Thursdays at `08:00 UTC` to update optional `matchups.json` scheme edges consumed by the Start/Sit engine.
- **`.github/workflows/deploy-pages.yml`**: Copies `market-data.json` into `public/`, runs `npm run build`, and deploys `./dist` to GitHub Pages.
- **PWA (`vite-plugin-pwa`)**: Configures Workbox `generateSW` with `NetworkOnly` for `/api/*` and `StaleWhileRevalidate` / `NetworkFirst` caching for external Sleeper/Market JSON APIs and Google Fonts, plus installable manifest icons (`pwa-192x192.png`, `pwa-512x512.png`).

---

## Local Development, Build & Deployment

### Prerequisites

- Node.js `22+`
- Optional: Gemini API key in `.env` (see `.env.example`) for `/api/ai/gm` and `/api/ai/pitch`:

```bash
GEMINI_API_KEY=your_gemini_api_key_here
```

### Commands

```bash
# Install dependencies
npm install

# Run full-stack Express + Vite dev server on http://0.0.0.0:3000
npm run dev

# Type-check with TypeScript
npm run lint

# Build production static client bundle into ./dist
npm run build

# Run Express production server serving ./dist + live API proxies on port 3000
npm start
```
