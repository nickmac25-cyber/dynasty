import { useCallback, useEffect, useMemo, useState } from "react";
import { useDynasty } from "../../context/DynastyContext";
import { fetchJson, SLOT_ELIG } from "../../lib/dynastyEngine";
import { getSavedPreferences, savePreferences } from "../../lib/persistence";
import type { Position, TeamAsset } from "../../types/dynasty";

interface SleeperProjectionMap {
  [playerId: string]: {
    stats?: {
      pts_ppr?: number;
      pts_half_ppr?: number;
      pts_std?: number;
    };
  };
}

export function LineupTab() {
  const { activeLeague, teams, viewRid, showToast } = useDynasty();
  const me = useMemo(() => teams.find((t) => t.rid === viewRid) || teams[0], [teams, viewRid]);

  const [week, setWeek] = useState<number>(() => activeLeague?.settings?.leg || 12);
  const [proj, setProj] = useState<SleeperProjectionMap>({});
  const [loadingLineup, setLoadingLineup] = useState<boolean>(false);
  const [lineupError, setLineupError] = useState<string | null>(null);

  const [repo, setRepo] = useState<string>(() => getSavedPreferences().repo);
  const [matchupsData, setMatchupsData] = useState<Record<string, unknown> | null>(null);
  const [ghStatus, setGhStatus] = useState<string>("");

  const loadLineup = useCallback(async () => {
    if (!activeLeague) return;
    setLoadingLineup(true);
    setLineupError(null);
    try {
      const data = await fetchJson<SleeperProjectionMap>(
        `https://api.sleeper.com/projections/nfl/${activeLeague.season}/${week}?season_type=regular`
      );
      setProj(data || {});
    } catch (err) {
      setLineupError(err instanceof Error ? err.message : "Failed to load weekly projections.");
    } finally {
      setLoadingLineup(false);
    }
  }, [activeLeague, week]);

  useEffect(() => {
    void loadLineup();
  }, [loadLineup]);

  const loadMatchupsJson = async () => {
    const cleanRepo = repo.trim();
    if (!cleanRepo) return;
    savePreferences({ repo: cleanRepo });
    setGhStatus("Fetching matchups.json from GitHub...");
    try {
      const data = await fetchJson<Record<string, unknown>>(
        `https://raw.githubusercontent.com/${cleanRepo}/main/matchups.json?t=${Date.now()}`
      );
      setMatchupsData(data);
      setGhStatus("Loaded matchups.json successfully.");
      showToast("Loaded defensive scheme matchups.", "success");
    } catch (err) {
      setGhStatus(err instanceof Error ? err.message : "Could not load matchups.json.");
    }
  };

  const optimal = useMemo(() => {
    if (!me || !activeLeague) return { chosen: [] as Array<{ slot: string; player: (TeamAsset & { pts: number }) | null }>, upgrades: 0 };
    const slots = (activeLeague.roster_positions || []).filter(
      (p) => p !== "BN" && p !== "IR" && p !== "TAXI"
    );
    const pool = me.playersOnly
      .filter((p) => !p.onTaxi && !p.onIR)
      .map((p) => {
        const pr = proj[p.id]?.stats || {};
        const pts = pr.pts_ppr || pr.pts_half_ppr || pr.pts_std || p.v / 500;
        return { ...p, pts: Number(pts.toFixed(1)) };
      })
      .sort((a, b) => b.pts - a.pts);

    const used = new Set<string>();
    const chosen = slots.map((sl) => {
      const allowed = SLOT_ELIG[sl] || [sl as Position];
      const pick = pool.find((p) => !used.has(p.id) && allowed.includes(p.pos as Position)) || null;
      if (pick) used.add(pick.id);
      return { slot: sl, player: pick };
    });

    const curStarters = new Set(me.raw.starters || []);
    const upgrades = chosen.filter((c) => c.player && !curStarters.has(c.player.id)).length;
    return { chosen, upgrades };
  }, [me, activeLeague, proj]);

  if (!me) return null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section className="lg:col-span-2 bg-[#111827] border border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold text-white">Optimal Lineup &amp; Matchup Analyzer</h2>
            <p className="text-xs text-slate-400">
              Live Sleeper Week {week} projections compared against your currently set starters.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={week}
              onChange={(e) => setWeek(Number(e.target.value))}
              className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
            >
              {Array.from({ length: 18 }, (_, i) => i + 1).map((w) => (
                <option key={w} value={w}>
                  Week {w}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void loadLineup()}
              disabled={loadingLineup}
              className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3.5 py-1.5 rounded-lg cursor-pointer"
            >
              {loadingLineup ? "Loading..." : "Refresh"}
            </button>
          </div>
        </div>

        {lineupError ? (
          <div className="text-xs text-rose-400 mb-3">{lineupError}</div>
        ) : (
          <div
            className={`mb-4 rounded-lg px-3.5 py-2.5 text-xs border ${
              optimal.upgrades > 0
                ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                : "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
            }`}
          >
            {optimal.upgrades > 0
              ? `${optimal.upgrades} projected lineup upgrade(s) detected compared to your current Sleeper starters.`
              : "Your current Sleeper starting lineup matches optimal projected starters."}
          </div>
        )}

        <div className="divide-y divide-slate-800/80">
          {optimal.chosen.map((c, idx) => (
            <div key={`${c.slot}-${idx}`} className="py-2.5 flex items-center justify-between text-sm">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-xs font-bold text-slate-400 w-24 shrink-0">{c.slot}</span>
                {c.player ? (
                  <span className="truncate">
                    <span className="font-mono text-xs text-slate-400 mr-2">{c.player.pos}</span>
                    <span className="font-semibold text-white">{c.player.name}</span>
                    {c.player.team && <span className="text-xs text-slate-500 ml-2">{c.player.team}</span>}
                  </span>
                ) : (
                  <span className="text-slate-600 italic text-xs">Empty</span>
                )}
              </div>
              <span className="font-mono font-bold text-emerald-400 shrink-0">
                {c.player ? `${c.player.pts} pts` : "—"}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 flex flex-col">
        <h3 className="font-bold text-white text-sm mb-1">Defensive Scheme Matchups</h3>
        <p className="text-xs text-slate-400 mb-3">
          Optionally load <code className="text-emerald-400">matchups.json</code> from a GitHub repository.
        </p>
        <input
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          placeholder="owner/repo"
          className="bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white mb-2"
        />
        <button
          type="button"
          onClick={() => void loadMatchupsJson()}
          className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-700 mb-3 cursor-pointer"
        >
          Fetch matchups.json
        </button>
        {ghStatus && <div className="text-xs text-slate-400 mb-2">{ghStatus}</div>}
        {matchupsData && (
          <pre className="text-[11px] font-mono text-slate-400 bg-[#090d16] border border-slate-800 rounded-lg p-3 overflow-auto max-h-64">
            {JSON.stringify(matchupsData, null, 2).slice(0, 1200)}
          </pre>
        )}
      </section>
    </div>
  );
}
