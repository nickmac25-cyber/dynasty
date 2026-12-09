import { useEffect, useState } from "react";
import { useDynasty } from "../../context/DynastyContext";
import { fetchJson, SL } from "../../lib/dynastyEngine";
import type { SleeperLeague, SleeperLeagueUser, SleeperRoster } from "../../types/dynasty";

interface ChampEntry {
  season: string;
  leagueName: string;
  champion: string;
}

interface CareerRow {
  ownerId: string;
  name: string;
  seasons: number;
  w: number;
  l: number;
  pts: number;
  titles: number;
}

export function HistoryView() {
  const { activeLeague } = useDynasty();
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [champs, setChamps] = useState<ChampEntry[]>([]);
  const [career, setCareer] = useState<CareerRow[]>([]);

  useEffect(() => {
    if (!activeLeague) return;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const chain: SleeperLeague[] = [];
        let cur: SleeperLeague | null = activeLeague;
        while (cur && chain.length < 12) {
          chain.push(cur);
          if (!cur.previous_league_id || cur.previous_league_id === "0") break;
          cur = await fetchJson<SleeperLeague>(`${SL}/league/${cur.previous_league_id}`).catch(
            () => null
          );
        }

        const careerMap: Record<string, CareerRow> = {};
        const trophyList: ChampEntry[] = [];

        for (const lg of chain) {
          const [rosters, users, winners] = await Promise.all([
            fetchJson<SleeperRoster[]>(`${SL}/league/${lg.league_id}/rosters`).catch(() => []),
            fetchJson<SleeperLeagueUser[]>(`${SL}/league/${lg.league_id}/users`).catch(() => []),
            fetchJson<Array<{ p?: number; w?: number }>>(
              `${SL}/league/${lg.league_id}/winners_bracket`
            ).catch(() => []),
          ]);

          const nameOf = (uid: string) => {
            const u = users.find((x) => x.user_id === uid);
            return u?.display_name || u?.metadata?.team_name || uid || "Unknown";
          };

          const finalMatch = winners.find((m) => m.p === 1 && m.w);
          const champRid = finalMatch?.w;
          let champName = "In Progress";

          rosters.forEach((r) => {
            if (!r.owner_id) return;
            const nm = nameOf(r.owner_id);
            if (!careerMap[r.owner_id]) {
              careerMap[r.owner_id] = {
                ownerId: r.owner_id,
                name: nm,
                seasons: 0,
                w: 0,
                l: 0,
                pts: 0,
                titles: 0,
              };
            }
            careerMap[r.owner_id].name = nm;
            careerMap[r.owner_id].seasons++;
            careerMap[r.owner_id].w += r.settings?.wins || 0;
            careerMap[r.owner_id].l += r.settings?.losses || 0;
            careerMap[r.owner_id].pts += r.settings?.fpts || 0;
            if (r.roster_id === champRid) {
              careerMap[r.owner_id].titles++;
              champName = nm;
            }
          });

          trophyList.push({ season: lg.season, leagueName: lg.name, champion: champName });
        }

        if (!cancelled) {
          setChamps(trophyList);
          setCareer(
            Object.values(careerMap).sort((a, b) => b.titles - a.titles || b.w - a.w || b.pts - a.pts)
          );
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load franchise history.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [activeLeague]);

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-3">
        <h1 className="text-xl font-bold text-white">All-Time Franchise History &amp; Trophy Case</h1>
        <p className="text-xs text-slate-400">
          Traces linked Sleeper seasons backward for career records, championships, and scoring totals.
        </p>
      </div>

      {error && (
        <div className="bg-[#111827] border border-rose-500/40 rounded-xl p-4 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-6 text-xs text-slate-400">
          Tracing historical Sleeper seasons...
        </div>
      ) : (
        <>
          <section className="bg-[#111827] border border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-bold text-white mb-3">Championship Trophy Case</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {champs.map((c) => (
                <div key={c.season} className="bg-[#0f172a] border border-slate-800 rounded-lg p-3.5">
                  <div className="font-mono text-xs text-amber-400 font-bold">{c.season} Champion</div>
                  <div className="text-sm font-bold text-white mt-1">{c.champion}</div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">{c.leagueName}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[#111827] border border-slate-800 rounded-xl p-5 overflow-x-auto">
            <h2 className="text-sm font-bold text-white mb-3">All-Time Franchise Standings</h2>
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-2.5 px-3 font-medium">Manager</th>
                  <th className="py-2.5 px-3 font-medium text-right">Seasons</th>
                  <th className="py-2.5 px-3 font-medium text-right">Career W-L</th>
                  <th className="py-2.5 px-3 font-medium text-right">Win %</th>
                  <th className="py-2.5 px-3 font-medium text-right">Titles</th>
                  <th className="py-2.5 px-3 font-medium text-right">Total Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {career.map((row) => {
                  const pct = row.w + row.l ? ((row.w / (row.w + row.l)) * 100).toFixed(1) : "0.0";
                  return (
                    <tr key={row.ownerId} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-3 font-semibold text-white">{row.name}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300 tabular-nums">
                        {row.seasons}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-200 tabular-nums">
                        {row.w}-{row.l}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-sky-400 tabular-nums">
                        {pct}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-400 tabular-nums">
                        {row.titles}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300 tabular-nums">
                        {row.pts.toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
