import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { POS } from "../../lib/dynastyEngine";
import { analyzeTeamPositionalRooms, evaluateTeamPosture } from "../../lib/leagueAnalysis";
import { findSmartTrades, type TradeScanFilter } from "../../lib/tradeEngine";

interface GradedTrade {
  id: string;
  date: string;
  rids: number[];
  sides: Array<{
    rid: number;
    name: string;
    gained: Array<{ name: string; v: number }>;
    total: number;
  }>;
}

export function TradeMarketView() {
  const {
    activeLeague,
    teams,
    viewRid,
    market,
    playoffOdds,
    annotations,
    nflState,
    selectedWeek,
    postureOverride,
    leagueTransactions,
    transactionsLoading,
    loadLeagueTransactions,
    loadTradeIntoCalculator,
  } = useDynasty();

  const [segment, setSegment] = useState<"deals" | "needs" | "grades">("deals");
  const [mode, setMode] = useState<TradeScanFilter>("all");
  const [respectBlock, setRespectBlock] = useState<boolean>(true);
  const [teamFilter, setTeamFilter] = useState<string>("ALL");

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  useEffect(() => {
    if (!activeLeague) return;
    void loadLeagueTransactions(false);
  }, [activeLeague, loadLeagueTransactions]);

  const myPosture = useMemo(
    () => (me ? evaluateTeamPosture(me, teams, playoffOdds, postureOverride) : null),
    [me, teams, playoffOdds, postureOverride]
  );

  const scanResult = useMemo(() => {
    if (!me || !activeLeague) return null;
    return findSmartTrades({
      me,
      teams,
      league: activeLeague,
      playoffOdds,
      annotations,
      nflState,
      selectedWeek,
      postureOverride,
      filter: mode,
      respectUntouchables: respectBlock,
      ignoreDeadline: true,
    });
  }, [me, activeLeague, teams, playoffOdds, annotations, nflState, selectedWeek, postureOverride, mode, respectBlock]);

  const matchAnalysis = useMemo(() => {
    if (!me || !teams.length) return null;
    const numQbs = (market?.fmt.numQbs === 2 ? 2 : 1) as 1 | 2;
    const myRooms = analyzeTeamPositionalRooms(me, teams, activeLeague, numQbs);

    const myStatus = POS.map((p) => {
      const m = myRooms[p];
      return { pos: p, score: m.top2Score, ratio: m.ratioToMedian, tag: m.tag };
    });

    const surplusPos = myStatus.filter((s) => s.tag === "SURPLUS").map((s) => s.pos);
    const needPos = myStatus.filter((s) => s.tag === "NEED").map((s) => s.pos);
    const fallbackNeed = [...myStatus].sort((a, b) => a.ratio - b.ratio)[0].pos;
    const fallbackSurplus = [...myStatus].sort((a, b) => b.ratio - a.ratio)[0].pos;
    const activeNeeds = needPos.length ? needPos : [fallbackNeed];
    const activeSurplus = surplusPos.length ? surplusPos : [fallbackSurplus];

    const matches = teams
      .filter((t) => t.rid !== me.rid)
      .map((opp) => {
        const oppRooms = analyzeTeamPositionalRooms(opp, teams, activeLeague, numQbs);
        const oppNeeds = POS.filter((p) => oppRooms[p].ratioToMedian <= 0.92);
        const oppSurplus = POS.filter((p) => oppRooms[p].ratioToMedian >= 1.08);
        const fitGet = activeNeeds.find((p) => oppSurplus.includes(p)) || activeNeeds[0];
        const fitGive = activeSurplus.find((p) => oppNeeds.includes(p)) || activeSurplus[0];

        const targetPlayer = opp.byPos[fitGet]?.[1] || opp.byPos[fitGet]?.[0];
        const sendPlayer = me.byPos[fitGive]?.[1] || me.byPos[fitGive]?.[0];
        if (!targetPlayer || !sendPlayer) return null;
        return {
          opp,
          sendPlayer,
          targetPlayer,
          fitGive,
          fitGet,
          mutual: oppNeeds.includes(fitGive) && oppSurplus.includes(fitGet),
        };
      })
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .sort((a, b) => Number(b.mutual) - Number(a.mutual));

    return { myStatus, matches };
  }, [me, teams, activeLeague, market?.fmt.numQbs]);

  const { gradedTrades, savvyBoard } = useMemo(() => {
    if (!market) {
      return {
        gradedTrades: [] as GradedTrade[],
        savvyBoard: [] as Array<{ name: string; net: number; count: number }>,
      };
    }
    const tname = (rid: number) => teams.find((t) => t.rid === rid)?.name || `Team ${rid}`;
    const netByRid: Record<number, { name: string; net: number; count: number }> = {};
    teams.forEach((t) => {
      netByRid[t.rid] = { name: t.name, net: 0, count: 0 };
    });

    const graded: GradedTrade[] = leagueTransactions.map((tx) => {
      const sides = (tx.roster_ids || []).map((rid) => {
        const gained: Array<{ name: string; v: number }> = [];
        Object.entries(tx.adds || {}).forEach(([sid, toRid]) => {
          if (toRid === rid) {
            const m = market.bySid.get(sid);
            const sp = market.pmap[sid];
            gained.push({ name: m?.name || sp?.full_name || sid, v: m?.v || 0 });
          }
        });
        (tx.draft_picks || []).forEach((pk) => {
          if (pk.owner_id === rid) {
            const pv = market.pickValue(pk.season, pk.round);
            gained.push({ name: `${pk.season} Rd ${pk.round}`, v: pv });
          }
        });
        const total = gained.reduce((s, x) => s + x.v, 0);
        return { rid, name: tname(rid), gained, total };
      });

      if (sides.length === 2) {
        const d0 = sides[0].total - sides[1].total;
        if (netByRid[sides[0].rid]) {
          netByRid[sides[0].rid].net += d0;
          netByRid[sides[0].rid].count++;
        }
        if (netByRid[sides[1].rid]) {
          netByRid[sides[1].rid].net -= d0;
          netByRid[sides[1].rid].count++;
        }
      }

      return {
        id: tx.transaction_id,
        date: new Date(tx.status_updated).toLocaleDateString(),
        rids: tx.roster_ids || [],
        sides,
      };
    });

    const savvy = Object.values(netByRid)
      .filter((x) => x.count > 0)
      .sort((a, b) => b.net - a.net);

    return { gradedTrades: graded, savvyBoard: savvy };
  }, [leagueTransactions, market, teams]);

  const filteredTrades = useMemo(() => {
    if (teamFilter === "ALL") return gradedTrades;
    const rid = Number(teamFilter);
    return gradedTrades.filter((tr) => tr.rids.includes(rid));
  }, [gradedTrades, teamFilter]);

  if (!me || !matchAnalysis) return null;

  const deals = scanResult?.deals || [];

  return (
    <div className="space-y-6">
      {/* Header & Segmented View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h1 className="text-xl font-bold text-white">Trade Market &amp; League Ledger</h1>
          <p className="text-xs text-slate-400">
            Posture-fit offers, positional surplus matchmaking, and historical trade grades
            {myPosture ? ` · Posture: ${myPosture.activeMode.toUpperCase()}` : ""}
            {scanResult ? ` · ${scanResult.deadline.label}` : ""}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#111827] border border-white/10 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => setSegment("deals")}
            className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
              segment === "deals" ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-white"
            }`}
          >
            Recommended Deals ({deals.length})
          </button>
          <button
            type="button"
            onClick={() => setSegment("needs")}
            className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
              segment === "needs" ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-white"
            }`}
          >
            League Needs Matrix
          </button>
          <button
            type="button"
            onClick={() => setSegment("grades")}
            className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
              segment === "grades" ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-white"
            }`}
          >
            Completed Grades ({gradedTrades.length})
          </button>
        </div>
      </div>

      {segment === "deals" && (
        <div className="space-y-5">
          <section className="bg-[#111827] border border-white/10 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Search className="w-4 h-4 text-emerald-400" />
              <span>
                Showing fair-market deals tailored to your{" "}
                <span className="font-semibold text-white">
                  {scanResult?.posture.toUpperCase() || "AUTO"}
                </span>{" "}
                roster timeline.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={respectBlock}
                  onChange={(e) => setRespectBlock(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>Exclude Holds ({annotations.untouchableIds.length})</span>
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as TradeScanFilter)}
                className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white"
              >
                <option value="all">All Posture-Fit Deals</option>
                <option value="picks">Draft Pick Deals</option>
                <option value="youth">Youth Pivots (&le;24y)</option>
                <option value="2for1">2-for-1 Consolidations</option>
                <option value="1for1">1-for-1 Starter Swaps</option>
              </select>
            </div>
          </section>

          {scanResult?.deadline.state === "passed" && (
            <div className="bg-[#111827] border border-amber-500/40 rounded-xl px-4 py-3 text-xs text-amber-300">
              Your league&apos;s regular-season trade deadline (Week {scanResult.deadline.tradeDeadlineWeek}) has passed. Showing scenarios for offseason / prep planning.
            </div>
          )}

          {deals.length === 0 ? (
            <div className="bg-[#111827] border border-white/10 rounded-xl p-8 text-center text-sm text-slate-400">
              No fair-market deals matched your active posture and filter settings.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {deals.slice(0, 14).map((d, idx) => (
                <div
                  key={`${d.opp.rid}-${idx}`}
                  className="bg-[#111827] border border-white/10 rounded-xl p-4 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white truncate">
                        {d.tag} · {d.opp.name}
                        {d.blockBoost ? " · Block Match" : ""}
                      </span>
                      <span className="font-mono font-bold text-emerald-400 tabular-nums shrink-0">
                        {d.starterGain > 0
                          ? `+${d.starterGain.toLocaleString()} Starter Gain`
                          : `+${d.oppStarterGain.toLocaleString()} Opp Fit`}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400">{d.angle}</div>
                    <div className="text-xs text-rose-300 tabular-nums">
                      Send:{" "}
                      <span className="font-semibold text-white">
                        {d.give.map((x) => `${x.name} (${x.v.toLocaleString()})`).join(" + ")}
                      </span>
                    </div>
                    <div className="text-xs text-emerald-300 tabular-nums">
                      Receive:{" "}
                      <span className="font-semibold text-white">
                        {d.get.map((x) => `${x.name} (${x.v.toLocaleString()})`).join(" + ")}
                      </span>
                    </div>
                    {d.proof[0] && (
                      <p className="text-xs text-slate-400 leading-relaxed pt-1">{d.proof[1] || d.proof[0]}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => loadTradeIntoCalculator(d.give, d.get, d.opp.rid)}
                    className="w-full bg-white/[0.06] hover:bg-emerald-500 text-slate-100 hover:text-slate-950 border border-white/10 text-xs font-semibold py-2 rounded-lg transition-colors cursor-pointer"
                  >
                    Open in Trade Calculator
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {segment === "needs" && (
        <div className="space-y-6">
          <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
            <h2 className="text-sm font-bold text-white mb-1">Your Positional Surplus vs. Holes</h2>
            <p className="text-xs text-slate-400 mb-4">
              Top-2 starter room strength compared against league median.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {matchAnalysis.myStatus.map((st) => (
                <div
                  key={st.pos}
                  className={`rounded-lg border p-3.5 ${
                    st.tag === "SURPLUS"
                      ? "border-emerald-500/40 bg-emerald-500/10"
                      : st.tag === "NEED"
                      ? "border-rose-500/40 bg-rose-500/10"
                      : "border-white/10 bg-[#0B0F17]"
                  }`}
                >
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span className="text-white">{st.pos}</span>
                    <span
                      className={
                        st.tag === "SURPLUS"
                          ? "text-emerald-400"
                          : st.tag === "NEED"
                          ? "text-rose-400"
                          : "text-slate-400"
                      }
                    >
                      {st.tag}
                    </span>
                  </div>
                  <div className="text-lg font-mono font-bold text-white tabular-nums mt-1">
                    {st.score.toLocaleString()}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                    {Math.round(st.ratio * 100)}% of median
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
            <h2 className="text-sm font-bold text-white mb-1">Best Mutual Trade Partners</h2>
            <p className="text-xs text-slate-400 mb-4">
              Pairs your surplus depth with league mates carrying surplus where you are thin.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {matchAnalysis.matches.map((m) => (
                <div
                  key={m.opp.rid}
                  className={`bg-[#0B0F17] border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                    m.mutual ? "border-emerald-500/40" : "border-white/10"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white text-sm">{m.opp.name}</span>
                      <span className={m.mutual ? "text-emerald-400 font-semibold" : "text-slate-500"}>
                        {m.mutual ? "Mutual Fit" : "Positional Fit"}
                      </span>
                    </div>
                    <div className="text-xs text-rose-300 tabular-nums">
                      Offer ({m.fitGive} Surplus):{" "}
                      <span className="font-semibold text-white">{m.sendPlayer.name}</span>{" "}
                      <span className="font-mono text-slate-400">({m.sendPlayer.v.toLocaleString()})</span>
                    </div>
                    <div className="text-xs text-emerald-300 tabular-nums">
                      Target ({m.fitGet} Need):{" "}
                      <span className="font-semibold text-white">{m.targetPlayer.name}</span>{" "}
                      <span className="font-mono text-slate-400">({m.targetPlayer.v.toLocaleString()})</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadTradeIntoCalculator([m.sendPlayer], [m.targetPlayer], m.opp.rid)}
                    className="w-full bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 border border-emerald-500/40 text-xs font-semibold py-2 rounded-lg transition-colors cursor-pointer"
                  >
                    Load in Trade Calculator
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {segment === "grades" && (
        <div className="space-y-6">
          <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-sm font-bold text-white mb-0.5">Manager Trade Savvy Leaderboard</h2>
                <p className="text-xs text-slate-400">
                  Evaluates every completed trade this season using today&apos;s live 6-source values.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadLeagueTransactions(true)}
                disabled={transactionsLoading}
                className="inline-flex items-center gap-1.5 text-xs bg-[#0B0F17] hover:bg-slate-800 border border-white/10 text-slate-300 px-3 py-1.5 rounded-lg cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${transactionsLoading ? "animate-spin" : ""}`} />
                <span>{transactionsLoading ? "Syncing..." : "Refresh Trades"}</span>
              </button>
            </div>
            {transactionsLoading && gradedTrades.length === 0 ? (
              <div className="text-xs text-slate-400">Loading league transaction history...</div>
            ) : savvyBoard.length === 0 ? (
              <div className="text-xs text-slate-500">No completed trades logged yet this season.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {savvyBoard.map((x) => (
                  <div
                    key={x.name}
                    className="bg-[#0B0F17] border border-white/10 rounded-lg p-3.5 flex justify-between items-center text-xs"
                  >
                    <div>
                      <div className="font-bold text-white text-sm">{x.name}</div>
                      <div className="text-slate-500">{x.count} trade(s)</div>
                    </div>
                    <span
                      className={`font-mono font-bold text-sm tabular-nums ${
                        x.net >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {x.net >= 0 ? "+" : ""}
                      {x.net.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-bold text-white">Completed Trade Ledger</h2>
              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white"
              >
                <option value="ALL">All Teams ({gradedTrades.length} Trades)</option>
                {teams.map((t) => (
                  <option key={t.rid} value={t.rid}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-3">
              {filteredTrades.length === 0 ? (
                <div className="text-xs text-slate-500">No completed trades match this filter.</div>
              ) : (
                filteredTrades.map((tr) => (
                  <div key={tr.id} className="bg-[#0B0F17] border border-white/10 rounded-xl p-4">
                    <div className="text-xs text-slate-500 mb-2">Completed {tr.date}</div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {tr.sides.map((s, idx) => {
                        const other = tr.sides[1 - idx];
                        const diff = other ? s.total - other.total : 0;
                        const grade = !other
                          ? "—"
                          : diff > 1800
                          ? "A+"
                          : diff > 700
                          ? "A"
                          : diff >= -700
                          ? "B (Fair)"
                          : diff >= -1800
                          ? "C"
                          : "D";
                        return (
                          <div key={s.rid} className="bg-[#111827] border border-white/10 rounded-lg p-3 text-xs">
                            <div className="flex justify-between items-center mb-1.5">
                              <span className="font-bold text-white">{s.name} Received</span>
                              <span
                                className={`font-mono font-bold tabular-nums ${
                                  diff >= 0 ? "text-emerald-400" : "text-rose-400"
                                }`}
                              >
                                {s.total.toLocaleString()} · Grade {grade}
                              </span>
                            </div>
                            <div className="text-slate-300 space-y-0.5">
                              {s.gained.length > 0
                                ? s.gained.map((g, gi) => (
                                    <div key={gi}>
                                      + {g.name}{" "}
                                      <span className="font-mono text-slate-500 tabular-nums">
                                        ({g.v.toLocaleString()})
                                      </span>
                                    </div>
                                  ))
                                : "Nothing"}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
