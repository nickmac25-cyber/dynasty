import { useEffect, useMemo, useState } from "react";
import { Send, RotateCcw } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { POS } from "../../lib/dynastyEngine";
import { evaluateTeamPosture } from "../../lib/leagueAnalysis";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const SOURCE_LABELS = [
  { key: 0, name: "FantasyCalc (Live Trades)", color: "accent-emerald-500" },
  { key: 1, name: "StatsGuyFantasy (League-Adjusted)", color: "accent-sky-500" },
  { key: 2, name: "StatChasers (Dynasty Values)", color: "accent-indigo-500" },
  { key: 3, name: "DynastyDealer (Market Blend)", color: "accent-purple-500" },
  { key: 4, name: "DynastyProcess (Crowdsourced)", color: "accent-amber-500" },
  { key: 5, name: "FantasyPros Dynasty ECR Curve", color: "accent-rose-500" },
];

export function AiAdvisorTab() {
  const {
    teams,
    viewRid,
    activeLeague,
    market,
    playoffOdds,
    annotations,
    weights,
    updateWeights,
    postureOverride,
    showToast,
  } = useDynasty();

  const [draftWeights, setDraftWeights] = useState<[number, number, number, number, number, number]>(weights);
  useEffect(() => {
    setDraftWeights(weights);
  }, [weights]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const leagueContext = useMemo(() => {
    if (!me || !activeLeague || !market) return "";
    const myOdds = playoffOdds.find((o) => o.rid === me.rid);
    const posture = evaluateTeamPosture(me, teams, playoffOdds, postureOverride);

    const blockNames = me.assets
      .filter((a) => annotations.tradeBlockIds.includes(a.id))
      .map((a) => a.name);
    const untouchNames = me.assets
      .filter((a) => annotations.untouchableIds.includes(a.id))
      .map((a) => a.name);

    const posSummary = POS.map((p) => {
      const top = me.byPos[p].slice(0, 4).map((x) => `${x.name} (${x.v}, ${x.age ? Math.floor(x.age) + "y" : "?"})`);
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
      `League: ${activeLeague.name} (${market.fmt.teams} teams, ${market.fmt.numQbs === 2 ? "Superflex" : "1QB"}, ${
        market.fmt.ppr
      } PPR, TEP +${market.fmt.tep})`,
      `My Team: ${me.name} | Record ${me.wins}-${me.losses} | Posture: ${posture.activeMode.toUpperCase()} (${posture.archetype}) | Total Rank #${posture.totalRank}/${teams.length} | Starter Rank #${posture.starterRank}/${teams.length} | Weighted Age ${me.wAge.toFixed(1)}y`,
      myOdds
        ? `Monte Carlo Playoff Odds: ${myOdds.playoffPct}% Playoffs | ${myOdds.champPct}% Title | Expected Wins ${myOdds.expectedWins.toFixed(1)}`
        : "",
      blockNames.length ? `On Trade Block: ${blockNames.join(", ")}` : "",
      untouchNames.length ? `Untouchables: ${untouchNames.join(", ")}` : "",
      `\nMy Positional Rooms:\n${posSummary}`,
      `\nMy Draft Picks:\n${me.picksOnly.map((p) => `- ${p.name} (${p.v})`).join("\n") || "None"}`,
      `\nLeague Rivals:\n${rivalSnapshot}`,
    ]
      .filter(Boolean)
      .join("\n");
  }, [me, activeLeague, market, playoffOdds, teams, annotations, postureOverride]);

  const sendMessage = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;
    const nextHistory: ChatMessage[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextHistory);
    setInput("");
    setSending(true);
    setAiError(null);

    try {
      const response = await fetch("/api/ai/gm", {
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
    void navigator.clipboard?.writeText(
      `Act as an expert Dynasty Fantasy Football GM.\n\n${leagueContext}`
    );
    showToast("League dossier copied to clipboard.", "success");
  };

  const quickPrompts = [
    "Should I push all-in to contend or retool/sell veterans right now?",
    "Give me 3 realistic trade proposals using specific rivals in my league.",
    "Which players on my roster are top sell-highs before their age cliff?",
  ];

  const totalWeight = draftWeights.reduce((s, n) => s + n, 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Live AI Dynasty GM Chat */}
      <section className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col min-h-[540px]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-white">Live AI Dynasty GM</h2>
            <p className="text-xs text-slate-400">
              Grounded in {me?.name} · {activeLeague?.name} · live blended values &amp; playoff odds
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleCopyDossier}
              className="text-xs px-2.5 py-1 rounded border border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-300 hover:text-white cursor-pointer transition"
            >
              Copy Dossier
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setAiError(null);
                }}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Reset Chat
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-slate-300">
                Ask your AI GM anything about roster construction, trade targets, pick consolidation, or start/sit strategy. Try a quick briefing below:
              </p>
              <div className="space-y-2">
                {quickPrompts.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="w-full text-left bg-[#0f172a] hover:bg-slate-800/80 border border-slate-800 rounded-lg px-3.5 py-2.5 text-xs text-emerald-300 font-medium transition-colors cursor-pointer"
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
                className={`rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-emerald-600/15 border border-emerald-500/30 text-white ml-8"
                    : "bg-[#0f172a] border border-slate-800 text-slate-200 mr-4"
                }`}
              >
                <div className="text-xs font-semibold text-slate-400 mb-1">
                  {m.role === "user" ? "You" : "Dynasty GM"}
                </div>
                {m.content}
              </div>
            ))
          )}
          {sending && (
            <div className="bg-[#0f172a] border border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-400 animate-pulse mr-4">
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
          className="pt-3 border-t border-slate-800 flex gap-2"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about a trade, contender window, or rookie pick..."
            className="flex-1 bg-[#090d16] border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2 rounded-lg cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </form>
      </section>

      {/* Full 6-Source Global Market Weight Sliders */}
      <section className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-5">
        <div>
          <h2 className="text-lg font-bold text-white">6-Source Global Market Weights</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Saved to browser storage and recalculated instantaneously across every workspace without re-fetching.
          </p>
        </div>

        <div className="space-y-4">
          {SOURCE_LABELS.map((src) => {
            const val = draftWeights[src.key];
            const share = totalWeight > 0 ? Math.round((val / totalWeight) * 100) : 0;
            return (
              <div key={src.key}>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-slate-200 font-medium">{src.name}</span>
                  <span className="font-mono font-bold text-white">
                    {val} <span className="text-slate-500 font-normal">({share}%)</span>
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={val}
                  onChange={(e) => {
                    const next = [...draftWeights] as [number, number, number, number, number, number];
                    next[src.key] = Number(e.target.value);
                    setDraftWeights(next);
                  }}
                  className={`w-full ${src.color}`}
                />
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => {
              updateWeights(draftWeights);
              showToast("Recalculated 6-source valuations across all views.", "success");
            }}
            className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-4 py-2 rounded-lg cursor-pointer"
          >
            Apply Weights
          </button>
          <button
            type="button"
            onClick={() => {
              const defaults: [number, number, number, number, number, number] = [25, 25, 15, 15, 10, 10];
              setDraftWeights(defaults);
              updateWeights(defaults);
              showToast("Reset market weights to 6-source defaults.", "info");
            }}
            className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-medium px-3 py-2 rounded-lg border border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>
      </section>
    </div>
  );
}
