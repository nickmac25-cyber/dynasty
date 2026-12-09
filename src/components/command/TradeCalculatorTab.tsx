import { useMemo, useState } from "react";
import { Sparkles, Copy, Trash2 } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { POS, projV, studAdj } from "../../lib/dynastyEngine";
import { analyzeTeamPositionalRooms, evaluateTeamPosture } from "../../lib/leagueAnalysis";
import type { TeamAsset } from "../../types/dynasty";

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
    postureOverride,
    market,
    sideA,
    setSideA,
    sideB,
    setSideB,
    partnerRid,
    setPartnerRid,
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
  const adjA = Math.round(studAdj(sideA));
  const adjB = Math.round(studAdj(sideB));
  const yr3A = sideA.reduce((s, a) => s + (a.pick ? a.v : projV(a, 3)), 0);
  const yr3B = sideB.reduce((s, a) => s + (a.pick ? a.v : projV(a, 3)), 0);
  const studEdge = adjB - adjA;
  const yr3Edge = yr3B - yr3A;
  const tot = rawA + rawB;
  const pctA = tot ? Math.round((rawA / tot) * 100) : 50;

  let verdict = "Select players or picks on both sides to evaluate";
  let verdictColor = "text-white";
  if (tot > 0) {
    const diff = rawB - rawA;
    const gapPct = Math.round((Math.abs(diff) / Math.max(rawA, rawB, 1)) * 100);
    if (gapPct <= 7) {
      verdict = `Fair Deal (${gapPct}% gap) · Stud edge ${studEdge >= 0 ? "favors You" : "favors Partner"}`;
      verdictColor = "text-slate-100";
    } else if (diff > 0) {
      verdict = `Value Win (+${diff.toLocaleString()} raw / +${gapPct}%)`;
      verdictColor = "text-emerald-400";
    } else {
      verdict = `Overpay Alert (${diff.toLocaleString()} raw / -${gapPct}%)`;
      verdictColor = "text-rose-400";
    }
  }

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

      const response = await fetch("/api/ai/pitch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          myTeam: me?.name,
          partnerTeam: partner.name,
          giveAssets: sideA.map((a) => `${a.name} (${a.pos}, val ${a.v})`),
          getAssets: sideB.map((a) => `${a.name} (${a.pos}, val ${a.v})`),
          leagueFormat: fmtStr,
          rawDiff: rawB - rawA,
          studEdge,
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
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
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
              onClick={() => {
                setSideA([]);
                setSideB([]);
                setAiPitch("");
              }}
              className="inline-flex items-center gap-1.5 text-xs bg-slate-900 hover:bg-slate-800 text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
            <button
              type="button"
              onClick={handleCopyPlainOffer}
              className="inline-flex items-center gap-1.5 text-xs bg-slate-900 hover:bg-slate-800 text-slate-200 px-3 py-1.5 rounded-lg border border-slate-700 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Summary</span>
            </button>
            <button
              type="button"
              onClick={() => void handleGeneratePitch()}
              disabled={pitchLoading || !sideA.length || !sideB.length}
              className="inline-flex items-center gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold px-3.5 py-1.5 rounded-lg cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{pitchLoading ? "Writing Pitch..." : "Write AI Pitch"}</span>
            </button>
          </div>
        </div>

        <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden flex my-3">
          <div className="bg-rose-500 transition-all duration-200" style={{ width: `${pctA}%` }} />
          <div className="bg-emerald-500 transition-all duration-200" style={{ width: `${100 - pctA}%` }} />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-800/80 text-sm">
          <div>
            <div className="text-xs text-slate-400">You Give (Raw)</div>
            <div className="text-lg font-mono font-bold text-rose-400 mt-0.5">{rawA.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-xs text-slate-400">You Get (Raw)</div>
            <div className="text-lg font-mono font-bold text-emerald-400 mt-0.5">{rawB.toLocaleString()}</div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Stud-Adjusted Edge</div>
            <div
              className={`text-lg font-mono font-bold mt-0.5 ${
                studEdge > 150 ? "text-emerald-400" : studEdge < -150 ? "text-rose-400" : "text-white"
              }`}
            >
              {studEdge >= 0 ? "+" : ""}
              {studEdge.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">3-Year Dynasty Delta</div>
            <div className="text-lg font-mono font-bold text-sky-400 mt-0.5">
              {yr3Edge >= 0 ? "+" : ""}
              {yr3Edge.toLocaleString()}
            </div>
          </div>
        </div>

        {(aiPitch || pitchError) && (
          <div className="mt-4 pt-4 border-t border-slate-800">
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
                  className="w-full bg-[#090d16] border border-slate-800 rounded-lg p-3 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Dual-Side Asset Builders */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-slate-800 rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-rose-400 text-sm">
              You Give <span className="text-slate-400 font-normal">· {me.name}</span>
            </h3>
          </div>
          <div className="flex gap-2 mb-3">
            <select
              value={selectedPickA}
              onChange={(e) => setPickAId(e.target.value)}
              className="flex-1 min-w-0 bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-rose-500"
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
          <div className="divide-y divide-slate-800/80 flex-1">
            {sideA.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">No outgoing assets selected.</div>
            ) : (
              sideA.map((a, idx) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div className="min-w-0">
                    <span className={`font-mono text-xs font-bold mr-2 ${POS_COLOR[a.pos]}`}>{a.pos}</span>
                    <span className="font-medium text-white">{a.name}</span>
                    {a.age && <span className="text-xs text-slate-500 ml-2">{Math.floor(a.age)}y</span>}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono font-semibold text-slate-200">{a.v.toLocaleString()}</span>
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

        <section className="bg-[#111827] border border-slate-800 rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="font-semibold text-emerald-400 text-sm">You Get</h3>
            <select
              value={partner?.rid ?? ""}
              onChange={(e) => {
                setPartnerRid(Number(e.target.value));
                setSideB([]);
              }}
              className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-200 max-w-[210px] truncate"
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
              className="flex-1 min-w-0 bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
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
          <div className="divide-y divide-slate-800/80 flex-1">
            {sideB.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">No incoming assets selected.</div>
            ) : (
              sideB.map((a, idx) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div className="min-w-0">
                    <span className={`font-mono text-xs font-bold mr-2 ${POS_COLOR[a.pos]}`}>{a.pos}</span>
                    <span className="font-medium text-white">{a.name}</span>
                    {a.age && <span className="text-xs text-slate-500 ml-2">{Math.floor(a.age)}y</span>}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono font-semibold text-slate-200">{a.v.toLocaleString()}</span>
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
      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
        <h3 className="font-semibold text-white text-sm">Smart Trade Targets Across Your League</h3>
        <p className="text-xs text-slate-400 mt-0.5 mb-4">
          Matches your weakest positional room with rivals carrying surplus starter-grade depth.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {smartTargets.map((c) => (
            <div
              key={`${c.partnerRid}-${c.target.id}`}
              className="bg-[#0f172a] border border-slate-800 rounded-lg p-3.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs text-emerald-400 font-medium truncate">
                  Need {c.pos} · {c.partnerName}
                </div>
                <div className="text-sm font-semibold text-white mt-0.5 truncate">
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
