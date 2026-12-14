import { useEffect, useMemo, useState } from "react";
import { Copy, RotateCcw, Send, Sparkles, X } from "lucide-react";
import { useDynasty } from "../context/DynastyContext";
import { POS, studAdj } from "../lib/dynastyEngine";
import { evaluateTeamPosture } from "../lib/leagueAnalysis";
import { getActiveNavContext } from "../lib/navigation";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export function AiGmDrawer() {
  const {
    aiDrawerOpen,
    setAiDrawerOpen,
    teams,
    viewRid,
    activeLeague,
    market,
    playoffOdds,
    annotations,
    postureOverride,
    workspace,
    commandTab,
    inspectedPlayer,
    sideA,
    sideB,
    partnerRid,
    showToast,
  } = useDynasty();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);
  const partner = useMemo(
    () => teams.find((t) => t.rid === partnerRid) || teams.find((t) => t.rid !== me?.rid) || null,
    [teams, partnerRid, me]
  );
  const activeContext = useMemo(
    () => getActiveNavContext(workspace, commandTab),
    [workspace, commandTab]
  );

  useEffect(() => {
    if (!aiDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAiDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aiDrawerOpen, setAiDrawerOpen]);

  const leagueContext = useMemo(() => {
    const viewLine = `Active Workspace: ${activeContext.sectionTitle} — ${activeContext.item.label}`;
    const focusLine = inspectedPlayer
      ? `Focused Player: ${inspectedPlayer.name}${inspectedPlayer.sid ? ` (Sleeper ID ${inspectedPlayer.sid})` : ""}`
      : "";

    const rawA = sideA.reduce((s, a) => s + a.v, 0);
    const rawB = sideB.reduce((s, a) => s + a.v, 0);
    const tradeLine =
      sideA.length > 0 || sideB.length > 0
        ? `Active Trade Calculator Draft (${partner?.name || "Partner"}): Give [${
            sideA.map((a) => `${a.name} (${a.v})`).join(", ") || "None"
          }] (Raw ${rawA}) for Get [${
            sideB.map((a) => `${a.name} (${a.v})`).join(", ") || "None"
          }] (Raw ${rawB}), Stud Edge ${Math.round(studAdj(sideB) - studAdj(sideA))}`
        : "";

    if (!me || !activeLeague || !market) {
      return [viewLine, focusLine, tradeLine, "No Sleeper league synced yet."].filter(Boolean).join("\n");
    }

    const myOdds = playoffOdds.find((o) => o.rid === me.rid);
    const posture = evaluateTeamPosture(me, teams, playoffOdds, postureOverride);

    const blockNames = me.assets
      .filter((a) => annotations.tradeBlockIds.includes(a.id))
      .map((a) => a.name);
    const untouchNames = me.assets
      .filter((a) => annotations.untouchableIds.includes(a.id))
      .map((a) => a.name);

    const posSummary = POS.map((p) => {
      const top = me.byPos[p]
        .slice(0, 4)
        .map((x) => `${x.name} (${x.v}, ${x.age ? x.age.toFixed(1) + "y" : "?"})`);
      return `${p}: ${top.join(", ") || "None"}`;
    }).join("\n");

    const rivalSnapshot = teams
      .filter((t) => t.rid !== me.rid)
      .sort((a, b) => b.starterV - a.starterV)
      .slice(0, 11)
      .map(
        (t) =>
          `- ${t.name}: ${t.wins}-${t.losses}, StarterVal ${t.starterV}, TotalVal ${t.totalV}, AvgAge ${t.wAge.toFixed(
            1
          )}, Top Assets: ${t.playersOnly
            .slice(0, 3)
            .map((p) => p.name)
            .join(", ")}`
      )
      .join("\n");

    return [
      viewLine,
      focusLine,
      tradeLine,
      `League: ${activeLeague.name} (${market.fmt.teams} teams, ${
        market.fmt.numQbs === 2 ? "Superflex" : "1QB"
      }, ${market.fmt.ppr} PPR, TEP +${market.fmt.tep})`,
      `My Team: ${me.name} | Record ${me.wins}-${me.losses} | Posture: ${posture.activeMode.toUpperCase()} (${
        posture.archetype
      }) | Total Rank #${posture.totalRank}/${teams.length} | Starter Rank #${posture.starterRank}/${
        teams.length
      } | Weighted Age ${me.wAge.toFixed(1)}y`,
      myOdds
        ? `Monte Carlo Playoff Odds: ${myOdds.playoffPct.toFixed(1)}% Playoffs | ${myOdds.byePct.toFixed(
            1
          )}% Bye | ${myOdds.champPct.toFixed(1)}% Title | Expected Wins ${myOdds.expectedWins.toFixed(1)}`
        : "",
      blockNames.length ? `On Trade Block: ${blockNames.join(", ")}` : "",
      untouchNames.length ? `Untouchables: ${untouchNames.join(", ")}` : "",
      `\nMy Positional Rooms:\n${posSummary}`,
      `\nMy Draft Picks:\n${me.picksOnly.map((p) => `- ${p.name} (${p.v})`).join("\n") || "None"}`,
      `\nLeague Rivals:\n${rivalSnapshot}`,
    ]
      .filter(Boolean)
      .join("\n");
  }, [
    activeContext,
    inspectedPlayer,
    sideA,
    sideB,
    partner,
    me,
    activeLeague,
    market,
    playoffOdds,
    teams,
    annotations,
    postureOverride,
  ]);

  if (!aiDrawerOpen) return null;

  const sendMessage = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;
    const nextHistory: ChatMessage[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextHistory);
    setInput("");
    setSending(true);
    setAiError(null);

    try {
      const response = await fetch("./api/ai/gm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextHistory,
          leagueContext,
        }),
      });
      const ct = response.headers.get("content-type") || "";
      if (!ct.includes("application/json")) {
        throw new Error(
          "Live AI GM chat requires the Express backend server. Click Copy Dossier to export your league context."
        );
      }
      const data = (await response.json()) as { reply?: string; error?: string };
      if (!response.ok || !data.reply) {
        throw new Error(data.error || "AI GM returned an empty response.");
      }
      setMessages([...nextHistory, { role: "assistant", content: data.reply }]);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Failed to reach AI Dynasty GM.");
    } finally {
      setSending(false);
    }
  };

  const handleCopyDossier = () => {
    void navigator.clipboard?.writeText(`Act as an expert Dynasty Fantasy Football GM.\n\n${leagueContext}`);
    showToast("Context dossier copied to clipboard.", "success");
  };

  const quickPrompts: string[] = [];
  if (sideA.length > 0 || sideB.length > 0) {
    quickPrompts.push(
      `Evaluate my active Trade Calculator deal with ${partner?.name || "this rival"} and recommend any counter.`
    );
  }
  if (inspectedPlayer) {
    quickPrompts.push(
      `Should I buy, hold, or sell ${inspectedPlayer.name} given my roster posture and age timeline?`
    );
  }
  quickPrompts.push(
    "Should I push all-in to contend or retool/sell veterans right now?",
    "Give me 3 realistic trade proposals targeting specific rivals in my league.",
    "Which players on my roster are top sell-highs before their age curve drops?"
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      onClick={() => setAiDrawerOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-gm-drawer-title"
    >
      <aside
        className="w-full max-w-lg h-full bg-[#111827] border-l border-white/10 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 id="ai-gm-drawer-title" className="text-sm font-bold text-white truncate">
                AI Dynasty GM
              </h2>
            </div>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              Context: {activeContext.item.label}
              {me ? ` · ${me.name}` : ""}
              {inspectedPlayer ? ` · ${inspectedPlayer.name}` : ""}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyDossier}
              title="Copy league & view dossier"
              className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#0B0F17] hover:bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>Dossier</span>
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setAiError(null);
                }}
                title="Reset chat"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setAiDrawerOpen(false)}
              aria-label="Close AI GM drawer"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {(sideA.length > 0 || sideB.length > 0 || inspectedPlayer) && (
          <div className="px-5 py-2.5 bg-[#0B0F17]/80 border-b border-white/10 flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            {inspectedPlayer && (
              <span className="text-sky-400 font-medium">Focus: {inspectedPlayer.name}</span>
            )}
            {(sideA.length > 0 || sideB.length > 0) && (
              <span className="text-emerald-400 font-medium tabular-nums">
                Active Trade: {sideA.length} Give vs {sideB.length} Get
              </span>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-300 leading-relaxed">
                Grounded in your live rosters, traded draft picks, 6-source blended market values, and current view context. Ask a question or start from a prompt below:
              </p>
              <div className="space-y-2">
                {quickPrompts.slice(0, 4).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="w-full text-left bg-[#0B0F17] hover:bg-slate-800/80 border border-white/10 rounded-lg px-3.5 py-2.5 text-xs text-emerald-300 font-medium transition-colors cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div
                key={idx}
                className={`rounded-xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-emerald-500/15 border border-emerald-500/30 text-white ml-8"
                    : "bg-[#0B0F17] border border-white/10 text-slate-200 mr-4"
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-400 mb-1">
                  {m.role === "user" ? "You" : "Dynasty GM"}
                </div>
                {m.content}
              </div>
            ))
          )}
          {sending && (
            <div className="bg-[#0B0F17] border border-white/10 rounded-xl px-4 py-3 text-xs text-slate-400 animate-pulse mr-4">
              Analyzing rosters, picks, and trade fits...
            </div>
          )}
          {aiError && (
            <div className="bg-rose-500/10 border border-rose-500/30 rounded-lg px-3.5 py-2.5 text-xs text-rose-300">
              {aiError}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-4 border-t border-white/10 bg-[#0B0F17]/70 flex gap-2 pb-safe"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about a trade, contender window, or pick..."
            className="flex-1 min-h-[40px] bg-[#0B0F17] border border-white/10 rounded-lg px-3.5 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold px-4 py-2 rounded-lg cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </aside>
    </div>
  );
}
