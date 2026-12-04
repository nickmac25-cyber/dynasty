import { useEffect, useMemo, useState } from "react";
import { useDynasty } from "../../context/DynastyContext";
import { fetchJson, POS, SL } from "../../lib/dynastyEngine";
import type { Position } from "../../types/dynasty";

interface SleeperTransaction {
  transaction_id: string;
  type: string;
  status: string;
  status_updated: number;
  roster_ids?: number[];
  adds?: Record<string, number>;
  draft_picks?: Array<{ season: string; round: number; owner_id: number }>;
}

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

export function TradeHubView() {
  const { activeLeague, teams, viewRid, market, loadTradeIntoCalculator } = useDynasty();
  const [tab, setTab] = useState<"match" | "grades">("match");
  const [teamFilter, setTeamFilter] = useState<string>("ALL");
  const [tradesRaw, setTradesRaw] = useState<SleeperTransaction[]>([]);
  const [loadingTrades, setLoadingTrades] = useState<boolean>(false);

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  useEffect(() => {
    if (!activeLeague) return;
    let cancelled = false;
    setLoadingTrades(true);
    const reqs: Promise<SleeperTransaction[]>[] = [];
    for (let w = 1; w <= 18; w++) {
      reqs.push(
        fetchJson<SleeperTransaction[]>(`${SL}/league/${activeLeague.league_id}/transactions/${w}`).catch(
          () => []
        )
      );
    }
    Promise.all(reqs)
      .then((weeks) => {
        if (cancelled) return;
        const completed = weeks
          .flat()
          .filter((tx) => tx.type === "trade" && tx.status === "complete")
          .sort((a, b) => b.status_updated - a.status_updated);
        setTradesRaw(completed);
      })
      .finally(() => {
        if (!cancelled) setLoadingTrades(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeLeague]);

  const matchAnalysis = useMemo(() => {
    if (!me || !teams.length) return null;
    const med: Record<Position, number> = { QB: 1, RB: 1, WR: 1, TE: 1 };
    POS.forEach((p) => {
      const scores = teams
        .map((t) => t.byPos[p].slice(0, 2).reduce((s, x) => s + x.v, 0))
        .sort((a, b) => a - b);
      med[p] = scores[Math.floor(scores.length / 2)] || 1;
    });

    const myStatus = POS.map((p) => {
      const score = me.byPos[p].slice(0, 2).reduce((s, x) => s + x.v, 0);
      const ratio = score / med[p];
      const tag = ratio >= 1.15 ? "SURPLUS" : ratio <= 0.85 ? "NEED" : "NEUTRAL";
      return { pos: p, score, ratio, tag };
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
        const oppNeeds = POS.filter(
          (p) => opp.byPos[p].slice(0, 2).reduce((s, x) => s + x.v, 0) / med[p] <= 0.92
        );
        const oppSurplus = POS.filter(
          (p) => opp.byPos[p].slice(0, 2).reduce((s, x) => s + x.v, 0) / med[p] >= 1.08
        );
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
  }, [me, teams]);

  const { gradedTrades, savvyBoard } = useMemo(() => {
    if (!market) return { gradedTrades: [] as GradedTrade[], savvyBoard: [] as Array<{ name: string; net: number; count: number }> };
    const tname = (rid: number) => teams.find((t) => t.rid === rid)?.name || `Team ${rid}`;
    const netByRid: Record<number, { name: string; net: number; count: number }> = {};
    teams.forEach((t) => {
      netByRid[t.rid] = { name: t.name, net: 0, count: 0 };
    });

    const graded: GradedTrade[] = tradesRaw.map((tx) => {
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
  }, [tradesRaw, market, teams]);

  const filteredTrades = useMemo(() => {
    if (teamFilter === "ALL") return gradedTrades;
    const rid = Number(teamFilter);
    return gradedTrades.filter((tr) => tr.rids.includes(rid));
  }, [gradedTrades, teamFilter]);

  if (!me || !matchAnalysis) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <h1 className="text-xl font-bold text-white">Trade Hub &amp; Historical Grades</h1>
          <p className="text-xs text-slate-400">
            Positional surplus matchmaking with one-click calculator handoff and hindsight trade ledger.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("match")}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              tab === "match"
                ? "bg-emerald-600 text-white"
                : "bg-[#111827] text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            Needs &amp; Surplus Matchmaker
          </button>
          <button
            type="button"
            onClick={() => setTab("grades")}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              tab === "grades"
                ? "bg-emerald-600 text-white"
                : "bg-[#111827] text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            Past Trade Grades ({gradedTrades.length})
          </button>
        </div>
      </div>

      {tab === "match" ? (
        <div className="space-y-6">
          <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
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
                      : "border-slate-800 bg-[#0f172a]"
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
                  <div className="text-lg font-mono font-bold text-white mt-1">
                    {st.score.toLocaleString()}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5 font-mono">
                    {Math.round(st.ratio * 100)}% of median
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-bold text-white mb-1">Best Mutual Trade Partners</h2>
            <p className="text-xs text-slate-400 mb-4">
              Pairs your surplus depth with league mates carrying surplus where you are thin.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {matchAnalysis.matches.map((m) => (
                <div
                  key={m.opp.rid}
                  className={`bg-[#0f172a] border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                    m.mutual ? "border-emerald-500/40" : "border-slate-800"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white text-sm">{m.opp.name}</span>
                      <span className={m.mutual ? "text-emerald-400 font-semibold" : "text-slate-500"}>
                        {m.mutual ? "Mutual Fit" : "Positional Fit"}
                      </span>
                    </div>
                    <div className="text-xs text-rose-300">
                      Offer ({m.fitGive} Surplus):{" "}
                      <span className="font-semibold text-white">{m.sendPlayer.name}</span>{" "}
                      <span className="font-mono text-slate-400">({m.sendPlayer.v.toLocaleString()})</span>
                    </div>
                    <div className="text-xs text-emerald-300">
                      Target ({m.fitGet} Need):{" "}
                      <span className="font-semibold text-white">{m.targetPlayer.name}</span>{" "}
                      <span className="font-mono text-slate-400">({m.targetPlayer.v.toLocaleString()})</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      loadTradeIntoCalculator([m.sendPlayer], [m.targetPlayer], m.opp.rid)
                    }
                    className="w-full bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 text-xs font-semibold py-2 rounded-lg transition-colors cursor-pointer"
                  >
                    Load in Trade Calculator
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-bold text-white mb-1">Manager Trade Savvy Leaderboard</h2>
            <p className="text-xs text-slate-400 mb-4">
              Evaluates every completed trade this season using today&apos;s live 6-source values.
            </p>
            {loadingTrades ? (
              <div className="text-xs text-slate-400">Loading league transaction history...</div>
            ) : savvyBoard.length === 0 ? (
              <div className="text-xs text-slate-500">No completed trades logged yet this season.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {savvyBoard.map((x) => (
                  <div
                    key={x.name}
                    className="bg-[#0f172a] border border-slate-800 rounded-lg p-3.5 flex justify-between items-center text-xs"
                  >
                    <div>
                      <div className="font-bold text-white text-sm">{x.name}</div>
                      <div className="text-slate-500">{x.count} trade(s)</div>
                    </div>
                    <span
                      className={`font-mono font-bold text-sm ${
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

          <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-bold text-white">Completed Trade Ledger</h2>
              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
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
                  <div key={tr.id} className="bg-[#0f172a] border border-slate-800 rounded-xl p-4">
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
                          <div key={s.rid} className="bg-[#111827] border border-slate-800 rounded-lg p-3 text-xs">
                            <div className="flex justify-between items-center mb-1.5">
                              <span className="font-bold text-white">{s.name} Received</span>
                              <span
                                className={`font-mono font-bold ${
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
                                      <span className="font-mono text-slate-500">({g.v.toLocaleString()})</span>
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
