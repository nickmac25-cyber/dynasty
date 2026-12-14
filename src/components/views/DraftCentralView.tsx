import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useDynasty } from "../../context/DynastyContext";
import { fetchJson, SL } from "../../lib/dynastyEngine";

interface SleeperDraftPick {
  round: number;
  draft_slot: number;
  roster_id: number;
  metadata?: {
    first_name?: string;
    last_name?: string;
    position?: string;
  };
}

export function DraftCentralView() {
  const { drafts, market, teams, viewRid, setWorkspace } = useDynasty();
  const [selectedDraftId, setSelectedDraftId] = useState<string>(() => drafts[0]?.draft_id || "");
  const [draftPicks, setDraftPicks] = useState<SleeperDraftPick[]>([]);
  const [loadingPicks, setLoadingPicks] = useState<boolean>(false);

  const activeDraftId =
    selectedDraftId && drafts.some((d) => d.draft_id === selectedDraftId)
      ? selectedDraftId
      : drafts[0]?.draft_id || "";

  const loadDraftPicks = useCallback(async () => {
    if (!activeDraftId) {
      setDraftPicks([]);
      return;
    }
    setLoadingPicks(true);
    try {
      const picks = await fetchJson<SleeperDraftPick[]>(`${SL}/draft/${activeDraftId}/picks`);
      setDraftPicks(picks || []);
    } catch {
      setDraftPicks([]);
    } finally {
      setLoadingPicks(false);
    }
  }, [activeDraftId]);

  useEffect(() => {
    void loadDraftPicks();
  }, [loadDraftPicks]);

  const rookieBoard = useMemo(() => {
    if (!market) return [];
    return market.getRookieBoard();
  }, [market]);

  const rankedWarChests = useMemo(
    () =>
      [...teams]
        .map((t) => ({
          ...t,
          firsts: t.picksOnly.filter((p) => p.round === 1).length,
        }))
        .sort((a, b) => b.picksV - a.picksV),
    [teams]
  );

  if (!market) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h1 className="text-xl font-bold text-white">Draft Central &amp; Future Pick War Chest</h1>
          <p className="text-xs text-slate-400">
            3-year league pick inventory, live Sleeper rookie draft tracker, and{" "}
            {market.fmt.numQbs === 2 ? "Superflex" : "1QB"} incoming prospect board.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {drafts.length > 0 && (
            <select
              value={activeDraftId}
              onChange={(e) => setSelectedDraftId(e.target.value)}
              className="bg-[#111827] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white"
            >
              {drafts.map((d) => (
                <option key={d.draft_id} value={d.draft_id}>
                  {d.season} {d.type} Draft ({d.status})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => void loadDraftPicks()}
            disabled={loadingPicks || !activeDraftId}
            className="inline-flex items-center gap-1.5 bg-[#111827] hover:bg-slate-800 disabled:opacity-50 border border-white/10 text-slate-200 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingPicks ? "animate-spin" : ""}`} />
            <span>{loadingPicks ? "Syncing..." : "Sync Draft"}</span>
          </button>
          <button
            type="button"
            onClick={() => setWorkspace("mock-draft")}
            className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold px-3.5 py-1.5 rounded-lg cursor-pointer"
          >
            Launch Mock Draft Sim
          </button>
        </div>
      </div>

      {/* Live Sleeper Draft + Incoming Rookie Big Board */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
          <h2 className="font-bold text-white text-sm mb-2">
            Sleeper Draft Picks{" "}
            <span className="text-xs font-normal text-slate-400 tabular-nums">({draftPicks.length} logged)</span>
          </h2>
          <div className="divide-y divide-white/[0.06] max-h-[420px] overflow-y-auto pr-1 border border-white/10 rounded-lg bg-[#0B0F17] px-3">
            {draftPicks.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                {drafts.length ? "Draft has not logged any picks yet." : "No Sleeper drafts found for this season."}
              </div>
            ) : (
              draftPicks.map((pk, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-xs gap-2">
                  <span>
                    <span className="font-mono text-slate-400 mr-2 tabular-nums">
                      {pk.round}.{String(pk.draft_slot).padStart(2, "0")}
                    </span>
                    <span className="font-semibold text-white">
                      {pk.metadata?.first_name} {pk.metadata?.last_name}
                    </span>{" "}
                    <span className="font-mono text-emerald-400">{pk.metadata?.position || ""}</span>
                  </span>
                  <span className="text-slate-400 truncate">
                    {teams.find((t) => t.rid === pk.roster_id)?.name || ""}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-[#111827] border border-white/10 rounded-xl p-5">
          <h2 className="font-bold text-white text-sm mb-2">
            Incoming Rookie Big Board ({market.fmt.numQbs === 2 ? "Superflex" : "1QB"})
          </h2>
          <div className="divide-y divide-white/[0.06] max-h-[420px] overflow-y-auto pr-1 border border-white/10 rounded-lg bg-[#0B0F17] px-3">
            {rookieBoard.map((r, i) => (
              <div key={`${r.name}-${i}`} className="py-2.5 flex items-center justify-between text-xs gap-2">
                <div className="min-w-0 truncate">
                  <span className="font-mono text-slate-500 mr-2 tabular-nums">#{i + 1}</span>
                  <span className="font-mono font-bold text-slate-300 mr-2">{r.pos}</span>
                  <span className="font-semibold text-white">{r.name}</span>
                  <span className="text-slate-500 ml-1.5">· {r.college}</span>
                </div>
                <span className="font-mono font-bold text-emerald-400 tabular-nums shrink-0">
                  {r.v.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* 3-Year League Pick War Chest */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-white">3-Year League Draft Pick Inventory</h2>
          <p className="text-xs text-slate-400">
            Owned &amp; traded future picks priced with FantasyCalc and DynastyProcess pick curves.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rankedWarChests.map((t, idx) => (
            <div
              key={t.rid}
              className={`bg-[#111827] border rounded-xl p-4 ${
                t.rid === viewRid ? "border-emerald-500/50" : "border-white/10"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono font-bold text-slate-400 tabular-nums">#{idx + 1}</span>
                  <span className="font-bold text-white text-sm">{t.name}</span>
                  <span className="text-xs text-purple-300 font-medium tabular-nums">
                    {t.firsts} First{t.firsts === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="font-mono font-bold text-emerald-400 text-sm tabular-nums">
                  {t.picksV.toLocaleString()} pts
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {t.picksOnly.length === 0 ? (
                  <span className="text-xs text-slate-500">No future picks owned</span>
                ) : (
                  t.picksOnly.map((p) => (
                    <span
                      key={p.id}
                      className="text-xs bg-[#0B0F17] border border-white/10 px-2.5 py-1 rounded-lg text-slate-300 tabular-nums"
                    >
                      {p.name}{" "}
                      <span className="font-mono font-bold text-emerald-400 ml-1">
                        {p.v.toLocaleString()}
                      </span>
                    </span>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
