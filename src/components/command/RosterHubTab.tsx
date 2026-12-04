import { useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { ageFlag, CLIFF, POS, projV } from "../../lib/dynastyEngine";
import type { Position } from "../../types/dynasty";

const POS_TEXT: Record<string, string> = {
  QB: "text-rose-400",
  RB: "text-emerald-400",
  WR: "text-sky-400",
  TE: "text-amber-400",
  PICK: "text-purple-400",
};

export function RosterHubTab() {
  const {
    teams,
    viewRid,
    activeLeague,
    rosters,
    market,
    news,
    refreshNews,
    annotations,
    toggleAnnotation,
    setCommandTab,
  } = useDynasty();

  const [posFilter, setPosFilter] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<"v" | "trend" | "proj" | "age">("v");
  const [stashAngle, setStashAngle] = useState<string>("ALL");
  const [stashPos, setStashPos] = useState<string>("ALL");

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const sortedAssets = useMemo(() => {
    if (!me) return [];
    const list = me.assets.filter((a) => posFilter === "ALL" || a.pos === posFilter);
    return [...list].sort((a, b) => {
      if (sortBy === "trend") return b.trend - a.trend;
      if (sortBy === "proj") return (b.pick ? b.v : projV(b, 3)) - (a.pick ? a.v : projV(a, 3));
      if (sortBy === "age") return (a.age || 99) - (b.age || 99);
      return b.v - a.v;
    });
  }, [me, posFilter, sortBy]);

  const taxiAudit = useMemo(() => {
    if (!me || !activeLeague) return { slots: 0, taxiCount: 0, items: [] as Array<{ tone: string; text: string; val?: number }>, poach: [] as Array<{ team: string; name: string; pos: string; v: number }> };
    const taxiSlots = activeLeague.settings?.taxi_slots || 0;
    const maxYears = activeLeague.settings?.taxi_years ?? 2;
    const taxiPlayers = me.playersOnly.filter((p) => p.onTaxi);
    const starterCutoff = me.playersOnly.filter((p) => !p.onTaxi)[8]?.v || 2500;

    const items: Array<{ tone: string; text: string; val?: number }> = [];
    taxiPlayers.forEach((p) => {
      if (p.v >= starterCutoff) {
        items.push({
          tone: "promote",
          text: `Promote ${p.name} — Starter-grade asset sitting on taxi`,
          val: p.v,
        });
      } else {
        items.push({
          tone: "neutral",
          text: `${p.name} (${p.pos} · Yr ${p.yearsExp ?? "?"})`,
          val: p.v,
        });
      }
    });

    me.playersOnly
      .filter((p) => !p.onTaxi && !p.onIR && (p.yearsExp ?? 99) <= maxYears && p.v < 2200)
      .slice(0, 3)
      .forEach((p) => {
        items.push({
          tone: "stash",
          text: `Stash candidate: ${p.name} (${p.pos}) — Eligible for taxi`,
          val: p.v,
        });
      });

    const poach: Array<{ team: string; name: string; pos: string; v: number }> = [];
    teams
      .filter((t) => t.rid !== me.rid)
      .forEach((t) => {
        t.playersOnly
          .filter((p) => p.onTaxi && p.v >= 900)
          .forEach((p) => poach.push({ team: t.name, name: p.name, pos: p.pos, v: p.v }));
      });
    poach.sort((a, b) => b.v - a.v);

    return { slots: taxiSlots, taxiCount: taxiPlayers.length, items, poach: poach.slice(0, 10) };
  }, [me, activeLeague, teams]);

  const waiverStashes = useMemo(() => {
    if (!me || !market) return [];
    const rostered = new Set(
      rosters.flatMap((r) => [...(r.players || []), ...(r.taxi || []), ...(r.reserve || [])])
    );
    const injSet = new Set(["IR", "PUP", "OUT", "DOUBTFUL", "QUESTIONABLE"]);
    const myRbTeams = new Set<string>();
    me.playersOnly.forEach((p) => {
      if (p.pos === "RB" && p.team && (p.v >= 2200 || market.pmap[p.id]?.depth_chart_order === 1)) {
        myRbTeams.add(p.team);
      }
    });

    const roomMap = new Map<string, { rosteredCount: number; injuredCount: number; fragileStarter: boolean }>();
    teams.forEach((t) => {
      t.playersOnly.forEach((p) => {
        if (!p.team || p.team === "FA" || !POS.includes(p.pos as Position)) return;
        const key = `${p.team}_${p.pos}`;
        const cur = roomMap.get(key) || { rosteredCount: 0, injuredCount: 0, fragileStarter: false };
        cur.rosteredCount += 1;
        const injCode = String(p.injury || market.pmap[p.id]?.injury_status || "").toUpperCase();
        if (injSet.has(injCode)) cur.injuredCount += 1;
        const cliff = CLIFF[p.pos as Position] || 30;
        if (injSet.has(injCode) || (p.age && p.age >= cliff - (p.pos === "QB" ? 0 : 1))) {
          cur.fragileStarter = true;
        }
        roomMap.set(key, cur);
      });
    });

    const stashes: Array<{
      sid: string;
      name: string;
      pos: string;
      team: string;
      age: number | null;
      val: number;
      yr3: number;
      score: number;
      tags: string[];
    }> = [];

    for (const [sid, sp] of Object.entries(market.pmap)) {
      if (rostered.has(sid) || !POS.includes(sp.position as Position)) continue;
      if (stashPos !== "ALL" && sp.position !== stashPos) continue;
      const m = market.bySid.get(sid);
      const val = m?.v || 0;
      const trend = m?.trend || 0;
      const age = sp.age || 27;
      const yearsExp = sp.years_exp ?? 99;
      const yr3 = projV({ pos: sp.position as Position, age: sp.age || 26, v: val }, 3);
      const team = sp.team || "FA";
      const room =
        team && team !== "FA"
          ? roomMap.get(`${team}_${sp.position}`) || { rosteredCount: 0, injuredCount: 0, fragileStarter: false }
          : { rosteredCount: 0, injuredCount: 0, fragileStarter: false };

      let score = val;
      const tags: string[] = [];
      const angles = new Set<string>();

      if (age <= 23) {
        score += 350;
        tags.push(`Age ${Math.floor(age)}`);
        angles.add("youth");
      }
      if (yearsExp <= 1 && trend > 0) {
        score += 150;
        tags.push(`Yr ${yearsExp} +Trend`);
        angles.add("youth");
      }
      if (team && team !== "FA") {
        if (room.rosteredCount <= 1) {
          score += 300;
          tags.push(`${room.rosteredCount} Ahead`);
          angles.add("opp");
        }
        if (room.fragileStarter || room.injuredCount > 0) {
          score += 275;
          tags.push("Room Cliff/Inj");
          angles.add("opp");
        }
      }
      if (sp.position === "RB" && (sp.depth_chart_order === 2 || room.rosteredCount === 0)) {
        if (team && myRbTeams.has(team)) {
          score += 650;
          tags.push("Your RB Handcuff");
          angles.add("handcuff");
          angles.add("opp");
        } else if (sp.depth_chart_order === 2) {
          score += 400;
          tags.push("RB2 Depth");
          angles.add("opp");
        }
      }
      const pInj = String(sp.injury_status || "").toUpperCase();
      if (injSet.has(pInj)) {
        score += pInj === "IR" || pInj === "PUP" ? 350 : 225;
        tags.push(`${pInj} Stash`);
        angles.add("injury");
        angles.add("opp");
      }

      if (stashAngle !== "ALL" && !angles.has(stashAngle)) continue;
      if (score >= 400 || stashAngle !== "ALL") {
        stashes.push({
          sid,
          name: sp.full_name,
          pos: sp.position,
          team,
          age: sp.age ? Math.floor(sp.age) : null,
          val,
          yr3,
          score,
          tags,
        });
      }
    }

    return stashes.sort((a, b) => b.score - a.score).slice(0, 12);
  }, [me, market, rosters, teams, stashPos, stashAngle]);

  const myRosterNews = useMemo(() => {
    if (!me || !news) return [];
    const myIds = new Set(me.playersOnly.map((p) => p.id));
    const trendingHits = [...news.adds, ...news.drops].filter((n) => myIds.has(n.id));
    const injuryHits = me.playersOnly
      .filter((p) => p.injury)
      .map((p) => ({ id: p.id, name: p.name, pos: p.pos, team: p.team, detail: `Status: ${p.injury}` }));
    return { trendingHits, injuryHits };
  }, [me, news]);

  if (!me) return null;

  const blockSet = new Set(annotations.tradeBlockIds);
  const untouchSet = new Set(annotations.untouchableIds);

  return (
    <div className="space-y-6">
      {/* Full Roster Table with 6-Source Breakdown & Trade Block Toggles */}
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold text-white">Roster Valuation, Trade Block &amp; Age Cliffs</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              6-source blended value · 30d trend · 3-yr projection · Tag players On Block or Untouchable for Trade Finder.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={posFilter}
              onChange={(e) => setPosFilter(e.target.value)}
              className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              <option value="ALL">All Positions</option>
              <option value="QB">QB</option>
              <option value="RB">RB</option>
              <option value="WR">WR</option>
              <option value="TE">TE</option>
              <option value="PICK">Picks</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as "v" | "trend" | "proj" | "age")}
              className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              <option value="v">Sort: Blended Value</option>
              <option value="trend">Sort: 30d Trend</option>
              <option value="proj">Sort: 3-Yr Proj</option>
              <option value="age">Sort: Age</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="py-2.5 px-3 font-medium">Asset</th>
                <th className="py-2.5 px-2 font-medium">Pos</th>
                <th className="py-2.5 px-2 font-medium text-right">Age</th>
                <th className="py-2.5 px-2 font-medium text-right">Blended</th>
                <th className="py-2.5 px-2 font-medium text-right hidden md:table-cell">FC / DP / ECR</th>
                <th className="py-2.5 px-2 font-medium text-right">30d</th>
                <th className="py-2.5 px-2 font-medium text-right">3-Yr</th>
                <th className="py-2.5 px-3 font-medium">Signal</th>
                <th className="py-2.5 px-3 font-medium text-right">Trade Tag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sortedAssets.map((a) => {
                const [flag, lbl] = ageFlag(a);
                const p3 = a.pick ? a.v : projV(a, 3);
                const isBlock = blockSet.has(a.id);
                const isUntouch = untouchSet.has(a.id);
                return (
                  <tr key={a.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-medium text-white">
                      <span>{a.name}</span>
                      {(a.onTaxi || a.onIR || a.injury) && (
                        <span className="text-xs text-amber-400 ml-2 font-normal">
                          {[a.onTaxi ? "Taxi" : "", a.onIR ? "IR" : "", a.injury || ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className={`py-2.5 px-2 font-mono text-xs font-bold ${POS_TEXT[a.pos]}`}>{a.pos}</td>
                    <td className="py-2.5 px-2 text-right font-mono text-slate-400">
                      {a.age ? Math.floor(a.age) : "—"}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-bold text-white">
                      {a.v.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-xs text-slate-500 hidden md:table-cell">
                      {a.pick ? "Pick Curve" : `${a.fc || "—"} / ${a.dp || "—"} / ${a.ecr || "—"}`}
                    </td>
                    <td
                      className={`py-2.5 px-2 text-right font-mono text-xs ${
                        a.trend > 0 ? "text-emerald-400" : a.trend < 0 ? "text-rose-400" : "text-slate-500"
                      }`}
                    >
                      {a.trend > 0 ? "+" : ""}
                      {a.trend}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-xs text-sky-400">
                      {p3.toLocaleString()}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-xs font-medium ${
                        flag === "sell"
                          ? "text-rose-400"
                          : flag === "buy"
                          ? "text-emerald-400"
                          : flag === "vol"
                          ? "text-amber-400"
                          : "text-slate-500"
                      }`}
                    >
                      {lbl}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleAnnotation("tradeBlockIds", a.id)}
                          className={`px-2 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                            isBlock
                              ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                              : "text-slate-400 hover:text-white border border-slate-800"
                          }`}
                        >
                          Block
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleAnnotation("untouchableIds", a.id)}
                          className={`px-2 py-1 rounded text-xs font-medium cursor-pointer transition-colors ${
                            isUntouch
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                              : "text-slate-400 hover:text-white border border-slate-800"
                          }`}
                        >
                          Hold
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Taxi Audit & Rival Poach */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-bold text-white text-sm">Your Taxi Squad Audit</h3>
              <p className="text-xs text-slate-400">
                {taxiAudit.taxiCount} / {taxiAudit.slots} Taxi Slots used
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-800/80">
            {taxiAudit.items.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">No taxi squad adjustments detected.</div>
            ) : (
              taxiAudit.items.map((item, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-xs gap-2">
                  <span
                    className={
                      item.tone === "promote"
                        ? "text-emerald-300 font-semibold"
                        : item.tone === "stash"
                        ? "text-amber-300 font-semibold"
                        : "text-slate-300"
                    }
                  >
                    {item.text}
                  </span>
                  {item.val !== undefined && (
                    <span className="font-mono text-slate-400 shrink-0">{item.val.toLocaleString()}</span>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
          <h3 className="font-bold text-white text-sm">League-Wide Taxi Poach Targets</h3>
          <p className="text-xs text-slate-400 mb-3">Highest-value prospects parked on rival taxi squads.</p>
          <div className="divide-y divide-slate-800/80 max-h-72 overflow-y-auto pr-1">
            {taxiAudit.poach.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">No high-value rival taxi assets found.</div>
            ) : (
              taxiAudit.poach.map((x, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-xs gap-2">
                  <div>
                    <span className={`font-mono font-bold mr-2 ${POS_TEXT[x.pos]}`}>{x.pos}</span>
                    <span className="font-semibold text-white">{x.name}</span>
                    <span className="text-slate-500 ml-2">· {x.team}</span>
                  </div>
                  <span className="font-mono font-bold text-emerald-400">{x.v.toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Waiver Stashes & Live NFL News Pulse */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-[#111827] border border-slate-800 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-bold text-white text-sm">Waiver Wire &amp; Deep Stash Radar</h3>
              <p className="text-xs text-slate-400">Unrostered players scored by opportunity, youth, and handcuffs.</p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={stashAngle}
                onChange={(e) => setStashAngle(e.target.value)}
                className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="ALL">All Angles</option>
                <option value="opp">Path / Opportunity</option>
                <option value="youth">Young Upside (≤23)</option>
                <option value="injury">IR / Injury</option>
                <option value="handcuff">My RB Handcuffs</option>
              </select>
              <select
                value={stashPos}
                onChange={(e) => setStashPos(e.target.value)}
                className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="ALL">All Positions</option>
                <option value="RB">RBs</option>
                <option value="WR">WRs</option>
                <option value="QB">QBs</option>
                <option value="TE">TEs</option>
              </select>
              <button
                type="button"
                onClick={() => setCommandTab("waivers")}
                className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-medium cursor-pointer whitespace-nowrap"
              >
                Open Waiver Lab
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {waiverStashes.map((s) => (
              <div
                key={s.sid}
                className="bg-[#0f172a] border border-slate-800 rounded-lg p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    <span className={`font-mono text-xs font-bold mr-1.5 ${POS_TEXT[s.pos]}`}>{s.pos}</span>
                    {s.name}
                    <span className="text-xs text-slate-500 font-normal ml-1.5">
                      {s.team}
                      {s.age ? ` · ${s.age}y` : ""}
                    </span>
                  </div>
                  <div className="text-xs text-emerald-400 mt-0.5 truncate">
                    {s.tags.join(" · ") || "Market Value"}
                  </div>
                </div>
                <div className="text-right font-mono shrink-0">
                  <div className="text-xs font-bold text-white">{s.val.toLocaleString()}</div>
                  <div className="text-xs text-sky-400">{s.yr3.toLocaleString()} 3y</div>
                </div>
              </div>
            ))}
            {waiverStashes.length === 0 && (
              <div className="text-xs text-slate-500">No high-upside free agents found for this filter.</div>
            )}
          </div>
        </section>

        {/* Live NFL Player News & Trending Pulse */}
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-bold text-white text-sm">Live Sleeper News &amp; Trending</h3>
              <p className="text-xs text-slate-400">24h add/drop momentum &amp; injury alerts.</p>
            </div>
            <button
              type="button"
              onClick={() => void refreshNews()}
              className="text-slate-400 hover:text-emerald-400 p-1 cursor-pointer"
              aria-label="Refresh live news"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {!news ? (
            <div className="text-xs text-slate-500">Loading live NFL momentum...</div>
          ) : (
            <div className="space-y-4 overflow-y-auto max-h-96 pr-1 text-xs">
              {Array.isArray((myRosterNews as { injuryHits?: unknown[] }).injuryHits) &&
                (myRosterNews as { injuryHits: Array<{ id: string; name: string; pos: string; detail: string }> })
                  .injuryHits.length > 0 && (
                  <div>
                    <div className="font-semibold text-rose-400 mb-1.5">Your Roster Injury Watch</div>
                    <div className="divide-y divide-slate-800/80">
                      {(
                        myRosterNews as {
                          injuryHits: Array<{ id: string; name: string; pos: string; detail: string }>;
                        }
                      ).injuryHits.map((h) => (
                        <div key={h.id} className="py-1.5 flex justify-between">
                          <span className="text-white font-medium">{h.name}</span>
                          <span className="text-rose-400 font-mono">{h.detail}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              <div>
                <div className="font-semibold text-emerald-400 mb-1.5">24h Sleeper Trending Adds</div>
                <div className="divide-y divide-slate-800/80">
                  {news.adds.slice(0, 8).map((item) => (
                    <div key={item.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-slate-200 truncate">
                        <span className={`font-mono font-bold mr-1.5 ${POS_TEXT[item.pos] || "text-slate-400"}`}>
                          {item.pos}
                        </span>
                        {item.name} <span className="text-slate-500">· {item.team}</span>
                      </span>
                      <span className="font-mono text-emerald-400 shrink-0">
                        +{(item.count || 0).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-semibold text-amber-400 mb-1.5">Recent Depth / Injury Updates</div>
                <div className="divide-y divide-slate-800/80">
                  {news.recentUpdates.slice(0, 6).map((item) => (
                    <div key={item.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-slate-200 truncate">
                        {item.name} <span className="text-slate-500">· {item.team}</span>
                      </span>
                      <span className="font-mono text-slate-400 shrink-0">
                        {item.injury || `Depth #${item.depthOrder || 1}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
