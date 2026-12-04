import { useCallback, useEffect, useMemo, useState } from "react";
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

export function DraftRoomTab() {
  const { drafts, market, teams, setWorkspace } = useDynasty();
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

  if (!market) return null;

  return (
    <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">Live Sleeper Draft Tracker &amp; Rookie Big Board</h2>
          <p className="text-xs text-slate-400">
            Tracks Sleeper rookie drafts alongside the unified {market.fmt.numQbs === 2 ? "Superflex" : "1QB"} prospect board.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {drafts.length > 0 && (
            <select
              value={activeDraftId}
              onChange={(e) => setSelectedDraftId(e.target.value)}
              className="bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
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
            className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            {loadingPicks ? "Syncing..." : "Sync Draft"}
          </button>
          <button
            type="button"
            onClick={() => setWorkspace("mock-draft")}
            className="bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            Open Mock Draft Sim
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div>
          <h3 className="font-bold text-white text-sm mb-2">
            Sleeper Draft Picks{" "}
            <span className="text-xs font-normal text-slate-400">({draftPicks.length} logged)</span>
          </h3>
          <div className="divide-y divide-slate-800/80 max-h-[520px] overflow-y-auto pr-1 border border-slate-800 rounded-lg bg-[#0f172a] px-3">
            {draftPicks.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                {drafts.length ? "Draft has not logged any picks yet." : "No Sleeper drafts found for this season."}
              </div>
            ) : (
              draftPicks.map((pk, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-xs gap-2">
                  <span>
                    <span className="font-mono text-slate-400 mr-2">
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
        </div>

        <div>
          <h3 className="font-bold text-white text-sm mb-2">
            Incoming Rookie Big Board ({market.fmt.numQbs === 2 ? "Superflex" : "1QB"})
          </h3>
          <div className="divide-y divide-slate-800/80 max-h-[520px] overflow-y-auto pr-1 border border-slate-800 rounded-lg bg-[#0f172a] px-3">
            {rookieBoard.map((r, i) => (
              <div key={`${r.name}-${i}`} className="py-2.5 flex items-center justify-between text-xs gap-2">
                <div className="min-w-0 truncate">
                  <span className="font-mono text-slate-500 mr-2">#{i + 1}</span>
                  <span className="font-mono font-bold text-slate-300 mr-2">{r.pos}</span>
                  <span className="font-semibold text-white">{r.name}</span>
                  <span className="text-slate-500 ml-1.5">· {r.college}</span>
                </div>
                <span className="font-mono font-bold text-emerald-400 shrink-0">
                  {r.v.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
