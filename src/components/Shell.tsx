import React, { useState } from "react";
import { RefreshCw, Menu, X } from "lucide-react";
import { useDynasty } from "../context/DynastyContext";
import type { WorkspaceId } from "../types/dynasty";

const WORKSPACES: Array<{ id: WorkspaceId; label: string; shortLabel: string }> = [
  { id: "command", label: "Command Center", shortLabel: "Command" },
  { id: "trade-hub", label: "Trade Hub & Grades", shortLabel: "Trade Hub" },
  { id: "power", label: "Power, Age & Odds", shortLabel: "Power & Odds" },
  { id: "capital", label: "Draft Capital", shortLabel: "Capital" },
  { id: "mock-draft", label: "Mock Draft Sim", shortLabel: "Mock Draft" },
  { id: "history", label: "Franchise History", shortLabel: "History" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const {
    usernameInput,
    setUsernameInput,
    season,
    setSeason,
    leagues,
    activeLeague,
    teams,
    viewRid,
    setViewRid,
    market,
    workspace,
    setWorkspace,
    setCommandTab,
    loading,
    statusText,
    errorText,
    syncByUsername,
    selectLeagueById,
    refreshPlayerDatabase,
    toast,
  } = useDynasty();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const curYr = new Date().getFullYear();
  const seasonOptions = [curYr, curYr - 1, curYr - 2, curYr - 3].map(String);

  const handleSyncSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void syncByUsername();
  };

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 h-14 bg-[#090d16]/95 backdrop-blur border-b border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-8">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md border border-slate-800"
            aria-label="Toggle navigation"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setWorkspace("command")}
            className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dynasty Desk Pro
          </button>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400 overflow-x-auto">
          {WORKSPACES.slice(0, 5).map((item) => {
            const active = workspace === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setWorkspace(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? "text-white border-emerald-500"
                    : "border-transparent hover:text-slate-100"
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setWorkspace("command");
              setCommandTab("ai");
            }}
            className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ask AI GM
          </button>
        </div>
      </header>

      {/* Mobile Drawer Navigation */}
      {mobileNavOpen && (
        <div className="lg:hidden bg-[#0f172a] border-b border-slate-800 px-4 py-3 space-y-1">
          {WORKSPACES.map((item) => {
            const active = workspace === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setWorkspace(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "text-slate-300 hover:bg-slate-800/60"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Workspace Body: Desktop Sidebar + Main Content */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-slate-800/80 bg-[#090d16] py-6 px-4 justify-between">
          <div className="space-y-1">
            <div className="px-3 pb-2 text-xs font-medium text-slate-500">Workspaces</div>
            {WORKSPACES.map((item) => {
              const active = workspace === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setWorkspace(item.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-[#151e2e] text-emerald-400 border border-slate-800"
                      : "text-slate-400 hover:text-slate-100 hover:bg-slate-900/60 border border-transparent"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {activeLeague && market && (
            <div className="border-t border-slate-800/80 pt-4 px-2 space-y-2 text-xs text-slate-400">
              <div className="font-semibold text-slate-200 truncate">{activeLeague.name}</div>
              <div>
                {market.fmt.teams}-Team · {market.fmt.numQbs === 2 ? "Superflex" : "1QB"} · {market.fmt.ppr} PPR
                {market.fmt.tep > 0 ? ` · +${market.fmt.tep} TEP` : ""}
              </div>
              <button
                type="button"
                onClick={() => void refreshPlayerDatabase()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh Feeds &amp; DB</span>
              </button>
            </div>
          )}
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Workspace Sync Sub-Toolbar */}
          <section className="border-b border-slate-800/80 bg-[#0f172a]/70 px-4 lg:px-6 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <form onSubmit={handleSyncSubmit} className="flex flex-wrap items-center gap-2">
                <input
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="Sleeper username"
                  aria-label="Sleeper username"
                  className="bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 w-40 sm:w-48"
                />
                <select
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  aria-label="Season"
                  className="bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                >
                  {seasonOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={loading}
                  className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-medium px-4 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {loading ? "Syncing..." : "Sync League"}
                </button>
              </form>

              {leagues.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeLeague?.league_id || ""}
                    onChange={(e) => void selectLeagueById(e.target.value)}
                    aria-label="Select Sleeper league"
                    className="bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-emerald-300 font-medium focus:outline-none focus:border-emerald-500 max-w-[230px] truncate"
                  >
                    {leagues.map((l) => (
                      <option key={l.league_id} value={l.league_id}>
                        {l.name}
                      </option>
                    ))}
                  </select>

                  {teams.length > 0 && (
                    <select
                      value={viewRid ?? ""}
                      onChange={(e) => setViewRid(Number(e.target.value))}
                      aria-label="View as team"
                      className="bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500 max-w-[200px] truncate"
                    >
                      {teams.map((t) => (
                        <option key={t.rid} value={t.rid}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className={errorText ? "text-rose-400 font-medium" : "text-slate-400"}>
                {statusText}
              </div>
              {market && (
                <div className="text-slate-500 font-mono">
                  Market feeds: {market.sources.fcCount} FC
                  {" · "}
                  {market.sources.dpOk ? "DP" : "DP offline"}
                  {" · "}
                  {market.sources.sgfOk ? "SGF" : "SGF offline"}
                  {" · "}
                  {market.sources.scOk ? "SC" : "SC offline"}
                  {" · "}
                  {market.sources.ddOk ? "DD" : "DD offline"}
                </div>
              )}
            </div>
          </section>

          {/* Main Viewport */}
          <main className="flex-1 p-4 lg:p-6">
            {!activeLeague ? (
              <div className="max-w-xl mx-auto mt-12 bg-[#111827] border border-slate-800 rounded-xl p-8">
                <h1 className="text-2xl font-bold text-white tracking-tight text-balance">
                  Connect your Sleeper dynasty league
                </h1>
                <p className="text-sm text-slate-400 mt-2 leading-relaxed">
                  Enter your Sleeper username above to load live rosters, traded draft picks, 6-source blended market valuations, Monte Carlo playoff odds, and AI GM analysis. Your browser remembers your last league automatically.
                </p>
                {loading && (
                  <div className="mt-6 space-y-2.5">
                    <div className="h-9 bg-slate-800/60 rounded-lg animate-pulse" />
                    <div className="h-9 bg-slate-800/40 rounded-lg animate-pulse" />
                    <div className="h-9 bg-slate-800/30 rounded-lg animate-pulse" />
                  </div>
                )}
              </div>
            ) : (
              children
            )}
          </main>
        </div>
      </div>

      {/* Non-blocking Toast Feedback */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm bg-[#151e2e] border border-slate-700 rounded-lg px-4 py-3 text-sm shadow-xl flex items-center gap-3">
          <span
            className={`font-semibold ${
              toast.tone === "error"
                ? "text-rose-400"
                : toast.tone === "success"
                ? "text-emerald-400"
                : "text-sky-400"
            }`}
          >
            {toast.tone === "error" ? "Error" : toast.tone === "success" ? "Done" : "Notice"}
          </span>
          <span className="text-slate-200 text-xs">{toast.text}</span>
        </div>
      )}
    </div>
  );
}
