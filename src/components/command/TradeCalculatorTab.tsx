import { useMemo, useState } from "react";
import { Activity, Copy, Sparkles, Trash2 } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import {
  calcOptimalStarters,
  cornerstoneIndex,
  POS,
  projV,
  runMonteCarloOdds,
} from "../../lib/dynastyEngine";
import { analyzeTeamPositionalRooms, evaluateTeamPosture } from "../../lib/leagueAnalysis";
import type { TeamAsset, TeamData } from "../../types/dynasty";
import { ConsensusRangeBar } from "../ConsensusRangeBar";

const POS_COLOR: Record<string, string> = {
  QB: "text-rose-400",
  RB: "text-emerald-400",
  WR: "text-sky-400",
  TE: "text-amber-400",
  PICK: "text-purple-400",
};

export function TradeCalculatorTab() {
  const {
    teams,
    viewRid,
    activeLeague,
    playoffOdds,
    seasonWeeks,
    weekProgress,
    postureOverride,
    market,
    sideA,
    setSideA,
    sideB,
    setSideB,
    partnerRid,
    setPartnerRid,
    setInspectedPlayer,
    setCommandPaletteOpen,
    showToast,
  } = useDynasty();

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);
  const partners = useMemo(() => teams.filter((t) => t.rid !== me?.rid), [teams, me]);
  const partner = useMemo(
    () => partners.find((p) => p.rid === partnerRid) || partners[0] || null,
    [partners, partnerRid]
  );

  const [pickAId, setPickAId] = useState<string>("");
  const [pickBId, setPickBId] = useState<string>("");
  const [simActive, setSimActive] = useState<boolean>(false);
  const [aiPitch, setAiPitch] = useState<string>("");
  const [pitchLoading, setPitchLoading] = useState<boolean>(false);
  const [pitchError, setPitchError] = useState<string | null>(null);

  const availA = useMemo(() => {
    if (!me) return [];
    const used = new Set(sideA.map((x) => x.id));
    return me.assets.filter((a) => !used.has(a.id));
  }, [me, sideA]);

  const availB = useMemo(() => {
    if (!partner) return [];
    const used = new Set(sideB.map((x) => x.id));
    return partner.assets.filter((a) => !used.has(a.id));
  }, [partner, sideB]);

  const selectedPickA = pickAId && availA.some((a) => a.id === pickAId) ? pickAId : availA[0]?.id || "";
  const selectedPickB = pickBId && availB.some((a) => a.id === pickBId) ? pickBId : availB[0]?.id || "";

  const addAsset = (side: "A" | "B") => {
    if (side === "A") {
      const item = availA.find((a) => a.id === selectedPickA);
      if (item) setSideA((prev) => [...prev, item]);
    } else {
      const item = availB.find((a) => a.id === selectedPickB);
      if (item) setSideB((prev) => [...prev, item]);
    }
  };

  const removeAsset = (side: "A" | "B", idx: number) => {
    if (side === "A") setSideA((prev) => prev.filter((_, i) => i !== idx));
    else setSideB((prev) => prev.filter((_, i) => i !== idx));
  };

  const rawA = sideA.reduce((s, a) => s + a.v, 0);
  const rawB = sideB.reduce((s, a) => s + a.v, 0);
  const cIdxA = cornerstoneIndex(sideA);
  const cIdxB = cornerstoneIndex(sideB);
  const cEdge = cIdxB - cIdxA;
  const yr3A = sideA.reduce((s, a) => s + (a.pick ? a.v : projV(a, 3, weekProgress)), 0);
  const yr3B = sideB.reduce((s, a) => s + (a.pick ? a.v : projV(a, 3, weekProgress)), 0);
  const yr3Edge = yr3B - yr3A;
  const tot = rawA + rawB;
  const pctA = tot ? Math.round((rawA / tot) * 100) : 50;
  const cTot = cIdxA + cIdxB;
  const cPctA = cTot ? Math.round((cIdxA / cTot) * 100) : 50;

  let verdict = "Select players or picks on both sides to evaluate";
  let verdictColor = "text-white";
  if (tot > 0) {
    const diff = rawB - rawA;
    const gapPct = Math.round((Math.abs(diff) / Math.max(rawA, rawB, 1)) * 100);
    if (gapPct <= 7) {
      verdict = `Fair Deal (${gapPct}% gap) · Cornerstone edge ${cEdge >= 0 ? "favors You" : "favors Partner"}`;
      verdictColor = "text-slate-100";
    } else if (diff > 0) {
      verdict = `Value Win (+${diff.toLocaleString()} raw / +${gapPct}%)`;
      verdictColor = "text-emerald-400";
    } else {
      verdict = `Overpay Alert (${diff.toLocaleString()} raw / -${gapPct}%)`;
      verdictColor = "text-rose-400";
    }
  }

  const seasonImpact = useMemo(() => {
    if (!simActive || !me || !partner || !activeLeague || (!sideA.length && !sideB.length)) {
      return null;
    }

    const giveIds = new Set(sideA.map((a) => a.id));
    const getIds = new Set(sideB.map((a) => a.id));

    const baselineStarterVByRid = new Map<number, number>(teams.map((t) => [t.rid, t.starterV]));
    const simTeams: TeamData[] = teams.map((t) => {
      if (t.rid !== me.rid && t.rid !== partner.rid) return t;
      let nextAssets: TeamAsset[];
      if (t.rid === me.rid) {
        nextAssets = [...t.assets.filter((a) => !giveIds.has(a.id)), ...sideB];
      } else {
        nextAssets = [...t.assets.filter((a) => !getIds.has(a.id)), ...sideA];
      }
      const nextPlayers = nextAssets.filter((a) => !a.pick);
      const nextPicksV = nextAssets.filter((a) => a.pick).reduce((s, a) => s + a.v, 0);
      const nextStarterV = calcOptimalStarters(nextPlayers, activeLeague.roster_positions).total;
      const nextTotalV = nextAssets.reduce((s, a) => s + a.v, 0);
      const nextY3 = nextPlayers.reduce((s, p) => s + projV(p, 3, weekProgress), 0) + nextPicksV;
      return {
        ...t,
        assets: nextAssets,
        playersOnly: nextPlayers,
        starterV: nextStarterV,
        totalV: nextTotalV,
        y3: nextY3,
      };
    });

    const simOdds = runMonteCarloOdds(simTeams, seasonWeeks, activeLeague, 500, baselineStarterVByRid);
    const baseMyOdds = playoffOdds.find((o) => o.rid === me.rid);
    const nextMyOdds = simOdds.find((o) => o.rid === me.rid);
    const nextMe = simTeams.find((t) => t.rid === me.rid);
    const baseOppOdds = playoffOdds.find((o) => o.rid === partner.rid);
    const nextOppOdds = simOdds.find((o) => o.rid === partner.rid);

    if (!baseMyOdds || !nextMyOdds || !nextMe) return null;

    return {
      playoffDelta: Math.round((nextMyOdds.playoffPct - baseMyOdds.playoffPct) * 10) / 10,
      byeDelta: Math.round((nextMyOdds.byePct - baseMyOdds.byePct) * 10) / 10,
      champDelta: Math.round((nextMyOdds.champPct - baseMyOdds.champPct) * 10) / 10,
      y3Delta: nextMe.y3 - me.y3,
      starterDelta: nextMe.starterV - me.starterV,
      nextPlayoffPct: nextMyOdds.playoffPct,
      nextByePct: nextMyOdds.byePct,
      nextChampPct: nextMyOdds.champPct,
      oppPlayoffDelta:
        baseOppOdds && nextOppOdds
          ? Math.round((nextOppOdds.playoffPct - baseOppOdds.playoffPct) * 10) / 10
          : 0,
    };
  }, [simActive, me, partner, activeLeague, sideA, sideB, teams, weekProgress, seasonWeeks, playoffOdds]);

  const myPosture = useMemo(
    () => (me ? evaluateTeamPosture(me, teams, playoffOdds, postureOverride) : null),
    [me, teams, playoffOdds, postureOverride]
  );

  const smartTargets = useMemo(() => {
    if (!me) return [];
    const numQbs = (market?.fmt.numQbs === 2 ? 2 : 1) as 1 | 2;
    const myRooms = analyzeTeamPositionalRooms(me, teams, activeLeague, numQbs);
    const myNeed = POS.map((p) => myRooms[p]).sort((a, b) => a.ratioToMedian - b.ratioToMedian)[0].pos;

    const cards: Array<{ partnerRid: number; partnerName: string; target: TeamAsset; pos: string }> = [];
    teams
      .filter((t) => t.rid !== me.rid)
      .forEach((t) => {
        const oppRooms = analyzeTeamPositionalRooms(t, teams, activeLeague, numQbs);
        const group = t.byPos[myNeed].filter((x) => x.v >= 2200);
        if (group.length >= 2 && oppRooms[myNeed].ratioToMedian >= 1.0) {
          cards.push({ partnerRid: t.rid, partnerName: t.name, target: group[1], pos: myNeed });
        }
      });
    return cards.slice(0, 6);
  }, [me, teams, activeLeague, market?.fmt.numQbs]);

  const handleCopyPlainOffer = () => {
    const txt = `Trade Idea with ${partner?.name || "Partner"}:\n• I Send: ${
      sideA.map((x) => x.name).join(", ") || "—"
    }\n• I Get: ${sideB.map((x) => x.name).join(", ") || "—"}`;
    void navigator.clipboard?.writeText(txt);
    showToast("Trade summary copied to clipboard.", "success");
  };

  const handleGeneratePitch = async () => {
    if (!sideA.length || !sideB.length || !partner || !market) {
      showToast("Add at least one asset on both sides first.", "info");
      return;
    }
    setPitchLoading(true);
    setPitchError(null);
    try {
      const fmtStr = `${market.fmt.teams}-Team ${market.fmt.numQbs === 2 ? "Superflex" : "1QB"}, ${market.fmt.ppr} PPR${
        market.fmt.tep ? `, +${market.fmt.tep} TEP` : ""
      }`;
      const partnerWeakest = POS.slice().sort(
        (a, b) =>
          partner.byPos[a].slice(0, 2).reduce((s, x) => s + x.v, 0) -
          partner.byPos[b].slice(0, 2).reduce((s, x) => s + x.v, 0)
      )[0];
      const partnerContext = `${partner.name} is ${partner.wins}-${partner.losses}, weighted age ${partner.wAge.toFixed(
        1
      )}y, thinnest at ${partnerWeakest}.`;

      const response = await fetch("./api/ai/pitch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          myTeam: me?.name,
          partnerTeam: partner.name,
          giveAssets: sideA.map((a) => `${a.name} (${a.pos}, val ${a.v})`),
          getAssets: sideB.map((a) => `${a.name} (${a.pos}, val ${a.v})`),
          leagueFormat: fmtStr,
          rawDiff: rawB - rawA,
          studEdge: cEdge,
          partnerNeeds: partnerContext,
        }),
      });
      const ct = response.headers.get("content-type") || "";
      if (!ct.includes("application/json")) {
        throw new Error(
          "AI Trade Pitch requires the Node/Express server. Use Copy Summary on static GitHub Pages."
        );
      }
      const data = (await response.json()) as { pitch?: string; error?: string };
      if (!response.ok || !data.pitch) {
        throw new Error(data.error || "Unable to generate AI trade pitch.");
      }
      setAiPitch(data.pitch);
    } catch (err) {
      setPitchError(err instanceof Error ? err.message : "Failed to generate pitch.");
    } finally {
      setPitchLoading(false);
    }
  };

  if (!me) return null;

  return (
    <div className="space-y-6">
      {/* Verdict Panel */}
      <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <div className="text-xs text-slate-400 font-medium">
              Live Trade Analysis
              {myPosture ? ` · Posture: ${myPosture.activeMode.toUpperCase()} (${myPosture.archetype})` : ""}
            </div>
            <h2 className={`text-xl font-bold mt-0.5 ${verdictColor}`}>{verdict}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSimActive((v) => !v)}
              disabled={!sideA.length && !sideB.length}
              className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-semibold cursor-pointer transition-colors disabled:opacity-40 ${
                simActive
                  ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
                  : "bg-[#0B0F17] hover:bg-slate-800 border-white/10 text-slate-200"
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{simActive ? "Hide Season Impact" : "Simulate Season Impact"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSideA([]);
                setSideB([]);
                setAiPitch("");
                setSimActive(false);
              }}
              className="inline-flex items-center gap-1.5 text-xs bg-[#0B0F17] hover:bg-slate-800 text-slate-300 px-3 py-1.5 rounded-lg border border-white/10 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
            <button
              type="button"
              onClick={handleCopyPlainOffer}
              className="inline-flex items-center gap-1.5 text-xs bg-[#0B0F17] hover:bg-slate-800 text-slate-200 px-3 py-1.5 rounded-lg border border-white/10 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Summary</span>
            </button>
            <button
              type="button"
              onClick={() => void handleGeneratePitch()}
              disabled={pitchLoading || !sideA.length || !sideB.length}
              className="inline-flex items-center gap-1.5 text-xs bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold px-3.5 py-1.5 rounded-lg cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{pitchLoading ? "Writing Pitch..." : "Write AI Pitch"}</span>
            </button>
          </div>
        </div>

        {/* Raw Value Split Bar */}
        <div className="space-y-2.5 my-3">
          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1 font-mono tabular-nums">
              <span>Raw Value Split</span>
              <span>
                {pctA}% Give · {100 - pctA}% Get
              </span>
            </div>
            <div className="w-full h-2 bg-[#0B0F17] rounded-full overflow-hidden flex">
              <div className="bg-rose-500 transition-all duration-200" style={{ width: `${pctA}%` }} />
              <div className="bg-emerald-500 transition-all duration-200" style={{ width: `${100 - pctA}%` }} />
            </div>
          </div>

          {/* Normalized Cornerstone Concentration Bar (0–10,000) */}
          <div>
            <div className="flex justify-between text-[11px] text-slate-400 mb-1 font-mono tabular-nums">
              <span>Cornerstone Concentration Index (0–10,000 Stud Scale)</span>
              <span>
                {cIdxA.toLocaleString()} Give · {cIdxB.toLocaleString()} Get
              </span>
            </div>
            <div className="w-full h-2 bg-[#0B0F17] rounded-full overflow-hidden flex">
              <div className="bg-amber-500/80 transition-all duration-200" style={{ width: `${cPctA}%` }} />
              <div className="bg-sky-400 transition-all duration-200" style={{ width: `${100 - cPctA}%` }} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-white/10 text-sm">
          <div>
            <div className="text-xs text-slate-400">You Give (Raw)</div>
            <div className="text-lg font-mono font-bold text-rose-400 tabular-nums mt-0.5">
              {rawA.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">You Get (Raw)</div>
            <div className="text-lg font-mono font-bold text-emerald-400 tabular-nums mt-0.5">
              {rawB.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Cornerstone Index Edge</div>
            <div
              className={`text-lg font-mono font-bold tabular-nums mt-0.5 ${
                cEdge > 250 ? "text-emerald-400" : cEdge < -250 ? "text-rose-400" : "text-white"
              }`}
            >
              {cEdge >= 0 ? "+" : ""}
              {cEdge.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">3-Year Dynasty Delta</div>
            <div className="text-lg font-mono font-bold text-sky-400 tabular-nums mt-0.5">
              {yr3Edge >= 0 ? "+" : ""}
              {yr3Edge.toLocaleString()}
            </div>
          </div>
        </div>

        {/* 500-Iteration Monte Carlo Season Impact Readout */}
        {seasonImpact && (
          <div className="mt-4 pt-4 border-t border-white/10 bg-[#0B0F17] rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold text-sky-400">
                500-Iteration Monte Carlo Trade Impact ({me.name})
              </span>
              <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                Optimal Starter Δ: {seasonImpact.starterDelta >= 0 ? "+" : ""}
                {seasonImpact.starterDelta.toLocaleString()} · {partner?.name} Playoff Δ:{" "}
                {seasonImpact.oppPlayoffDelta >= 0 ? "+" : ""}
                {seasonImpact.oppPlayoffDelta.toFixed(1)}%
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
              <div className="bg-[#111827] border border-white/[0.06] rounded-lg p-3">
                <div className="text-slate-400">Playoff Odds</div>
                <div className="text-base font-bold text-white mt-0.5">
                  {seasonImpact.nextPlayoffPct.toFixed(1)}%{" "}
                  <span
                    className={
                      seasonImpact.playoffDelta > 0
                        ? "text-emerald-400"
                        : seasonImpact.playoffDelta < 0
                        ? "text-rose-400"
                        : "text-slate-500"
                    }
                  >
                    ({seasonImpact.playoffDelta >= 0 ? "+" : ""}
                    {seasonImpact.playoffDelta.toFixed(1)}%)
                  </span>
                </div>
              </div>
              <div className="bg-[#111827] border border-white/[0.06] rounded-lg p-3">
                <div className="text-slate-400">First-Round Bye</div>
                <div className="text-base font-bold text-white mt-0.5">
                  {seasonImpact.nextByePct.toFixed(1)}%{" "}
                  <span
                    className={
                      seasonImpact.byeDelta > 0
                        ? "text-emerald-400"
                        : seasonImpact.byeDelta < 0
                        ? "text-rose-400"
                        : "text-slate-500"
                    }
                  >
                    ({seasonImpact.byeDelta >= 0 ? "+" : ""}
                    {seasonImpact.byeDelta.toFixed(1)}%)
                  </span>
                </div>
              </div>
              <div className="bg-[#111827] border border-white/[0.06] rounded-lg p-3">
                <div className="text-slate-400">Championship Odds</div>
                <div className="text-base font-bold text-white mt-0.5">
                  {seasonImpact.nextChampPct.toFixed(1)}%{" "}
                  <span
                    className={
                      seasonImpact.champDelta > 0
                        ? "text-emerald-400"
                        : seasonImpact.champDelta < 0
                        ? "text-rose-400"
                        : "text-slate-500"
                    }
                  >
                    ({seasonImpact.champDelta >= 0 ? "+" : ""}
                    {seasonImpact.champDelta.toFixed(1)}%)
                  </span>
                </div>
              </div>
              <div className="bg-[#111827] border border-white/[0.06] rounded-lg p-3">
                <div className="text-slate-400">3-Year Roster Value</div>
                <div
                  className={`text-base font-bold mt-0.5 ${
                    seasonImpact.y3Delta >= 0 ? "text-sky-400" : "text-rose-400"
                  }`}
                >
                  {seasonImpact.y3Delta >= 0 ? "+" : ""}
                  {seasonImpact.y3Delta.toLocaleString()}
                </div>
              </div>
            </div>
          </div>
        )}

        {(aiPitch || pitchError) && (
          <div className="mt-4 pt-4 border-t border-white/10">
            {pitchError ? (
              <div className="text-xs text-rose-400">{pitchError}</div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-400">AI Sleeper DM Trade Pitch</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(aiPitch);
                      showToast("AI pitch copied to clipboard.", "success");
                    }}
                    className="text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Copy Pitch
                  </button>
                </div>
                <textarea
                  value={aiPitch}
                  onChange={(e) => setAiPitch(e.target.value)}
                  rows={3}
                  className="w-full bg-[#0B0F17] border border-white/10 rounded-lg p-3 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Dual-Side Asset Builders */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-white/10 rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-rose-400 text-sm">
              You Give <span className="text-slate-400 font-normal">· {me.name}</span>
            </h3>
          </div>
          <div className="flex gap-2 mb-3">
            <select
              value={selectedPickA}
              onChange={(e) => setPickAId(e.target.value)}
              className="flex-1 min-w-0 bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-rose-500"
            >
              {availA.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.pos} · {a.v.toLocaleString()})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => addAsset("A")}
              className="bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 px-3.5 py-1.5 rounded-lg text-sm font-medium shrink-0 cursor-pointer"
            >
              Add
            </button>
          </div>
          <div className="divide-y divide-white/[0.06] flex-1">
            {sideA.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">No outgoing assets selected.</div>
            ) : (
              sideA.map((a, idx) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <span className={`font-mono text-xs font-bold mr-2 ${POS_COLOR[a.pos]}`}>{a.pos}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!a.pick) {
                          setInspectedPlayer({ sid: a.id, name: a.name });
                          setCommandPaletteOpen(true);
                        }
                      }}
                      className={`font-medium text-white ${!a.pick ? "hover:text-emerald-300 cursor-pointer" : ""}`}
                    >
                      {a.name}
                    </button>
                    {a.age && (
                      <span className="text-xs text-slate-500 ml-2 tabular-nums">{a.age.toFixed(1)}y</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {!a.pick && (
                      <span className="hidden sm:inline-flex">
                        <ConsensusRangeBar values={a} blended={a.v} compact />
                      </span>
                    )}
                    <span className="font-mono font-semibold text-slate-200 tabular-nums">
                      {a.v.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeAsset("A", idx)}
                      className="text-slate-500 hover:text-rose-400 text-xs font-bold cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-[#111827] border border-white/10 rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="font-semibold text-emerald-400 text-sm">You Get</h3>
            <select
              value={partner?.rid ?? ""}
              onChange={(e) => {
                setPartnerRid(Number(e.target.value));
                setSideB([]);
              }}
              className="bg-[#0B0F17] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-slate-200 max-w-[210px] truncate"
            >
              {partners.map((p) => (
                <option key={p.rid} value={p.rid}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2 mb-3">
            <select
              value={selectedPickB}
              onChange={(e) => setPickBId(e.target.value)}
              className="flex-1 min-w-0 bg-[#0B0F17] border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
            >
              {availB.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.pos} · {a.v.toLocaleString()})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => addAsset("B")}
              className="bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 px-3.5 py-1.5 rounded-lg text-sm font-medium shrink-0 cursor-pointer"
            >
              Add
            </button>
          </div>
          <div className="divide-y divide-white/[0.06] flex-1">
            {sideB.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">No incoming assets selected.</div>
            ) : (
              sideB.map((a, idx) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <span className={`font-mono text-xs font-bold mr-2 ${POS_COLOR[a.pos]}`}>{a.pos}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!a.pick) {
                          setInspectedPlayer({ sid: a.id, name: a.name });
                          setCommandPaletteOpen(true);
                        }
                      }}
                      className={`font-medium text-white ${!a.pick ? "hover:text-emerald-300 cursor-pointer" : ""}`}
                    >
                      {a.name}
                    </button>
                    {a.age && (
                      <span className="text-xs text-slate-500 ml-2 tabular-nums">{a.age.toFixed(1)}y</span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {!a.pick && (
                      <span className="hidden sm:inline-flex">
                        <ConsensusRangeBar values={a} blended={a.v} compact />
                      </span>
                    )}
                    <span className="font-mono font-semibold text-slate-200 tabular-nums">
                      {a.v.toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeAsset("B", idx)}
                      className="text-slate-500 hover:text-rose-400 text-xs font-bold cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Smart Targets */}
      <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
        <h3 className="font-semibold text-white text-sm">Smart Trade Targets Across Your League</h3>
        <p className="text-xs text-slate-400 mt-0.5 mb-4">
          Matches your weakest positional room with rivals carrying surplus starter-grade depth.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {smartTargets.map((c) => (
            <div
              key={`${c.partnerRid}-${c.target.id}`}
              className="bg-[#0B0F17] border border-white/10 rounded-lg p-3.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs text-emerald-400 font-medium truncate">
                  Need {c.pos} · {c.partnerName}
                </div>
                <div className="text-sm font-semibold text-white mt-0.5 truncate tabular-nums">
                  {c.target.name}{" "}
                  <span className="font-mono text-xs text-slate-400 font-normal">
                    {c.target.v.toLocaleString()}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPartnerRid(c.partnerRid);
                  setSideB([c.target]);
                }}
                className="bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold px-3 py-1.5 rounded-lg shrink-0 cursor-pointer"
              >
                Load
              </button>
            </div>
          ))}
          {smartTargets.length === 0 && (
            <div className="text-xs text-slate-500">No positional surplus matches found across rivals.</div>
          )}
        </div>
      </section>
    </div>
  );
}
