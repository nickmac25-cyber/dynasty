import React, { useState } from "react";
import {
  ArrowLeftRight,
  CalendarCheck,
  LayoutGrid,
  ListChecks,
  RefreshCw,
  SlidersHorizontal,
  UserPlus,
  X,
} from "lucide-react";
import { useDynasty } from "../context/DynastyContext";
import { getActiveNavContext, isNavItemActive, NAV_SECTIONS, type NavItem } from "../lib/navigation";
import { PWAInstallButton } from "./PWAInstallButton";
import { OfflineIndicator } from "./OfflineIndicator";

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
    commandTab,
    navigateTo,
    loading,
    statusText,
    errorText,
    syncByUsername,
    selectLeagueById,
    refreshPlayerDatabase,
    toast,
  } = useDynasty();

  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [mobileSyncOpen, setMobileSyncOpen] = useState(false);

  const curYr = new Date().getFullYear();
  const seasonOptions = [curYr, curYr - 1, curYr - 2, curYr - 3].map(String);
  const activeContext = getActiveNavContext(workspace, commandTab);

  const handleSyncSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void syncByUsername();
    setMobileSyncOpen(false);
  };

  const handleNavClick = (item: NavItem) => {
    navigateTo(item.workspace, item.tab);
    setMoreSheetOpen(false);
  };

  const isQuickToday = workspace === "command" && commandTab === "todo";
  const isQuickLineup = workspace === "command" && commandTab === "lineup";
  const isQuickWaivers = workspace === "command" && commandTab === "waivers";
  const isQuickTrades =
    (workspace === "command" && (commandTab === "trade" || commandTab === "finder")) ||
    workspace === "trade-hub";
  const isQuickAllActive =
    moreSheetOpen || (!isQuickToday && !isQuickLineup && !isQuickWaivers && !isQuickTrades);

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col overflow-x-hidden">
      {/* Clean Header: Brand + Active Location + Ask AI GM */}
      <header className="sticky top-0 z-40 pt-safe bg-[#090d16]/95 backdrop-blur-md border-b border-slate-800">
        <div className="h-12 lg:h-14 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigateTo("command", "todo")}
              className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] flex items-center"
            >
              Dynasty Desk Pro
            </button>
            <span className="hidden sm:inline text-slate-700" aria-hidden="true">
              /
            </span>
            <span className="hidden sm:inline text-xs font-medium text-slate-400 truncate">
              {activeContext.sectionTitle}
              <span className="mx-1.5 text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-200">{activeContext.item.label}</span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {workspace !== "draftkings" && (
              <button
                type="button"
                onClick={() => navigateTo("draftkings")}
                className="min-h-[36px] lg:min-h-[38px] px-3 lg:px-3.5 text-xs font-semibold text-slate-200 bg-[#151e2e] hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                DraftKings DFS
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateTo("command", "ai")}
              className="min-h-[36px] lg:min-h-[38px] px-3.5 lg:px-4 text-xs font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ask AI GM
            </button>
          </div>
        </div>
      </header>

      {/* Body: Single Unified Desktop Sidebar + Main Content */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-800/80 bg-[#090d16] py-5 px-3.5 justify-between gap-6">
          <nav aria-label="Primary navigation" className="space-y-5">
            {NAV_SECTIONS.map((section) => (
              <div key={section.id} className="space-y-1">
                <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {section.title}
                </div>
                {section.items.map((item) => {
                  const active = isNavItemActive(item, workspace, commandTab);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavClick(item)}
                      className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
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
            ))}
          </nav>

          <div className="space-y-3">
            <PWAInstallButton fullWidth />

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
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Compact Mobile Quick-Switcher when League Active */}
          {activeLeague && (
            <section className="md:hidden border-b border-slate-800/80 bg-[#0f172a]/70 px-3.5 py-2.5 space-y-2.5">
              <div className="flex items-center gap-2">
                {leagues.length > 0 && (
                  <select
                    value={activeLeague.league_id}
                    onChange={(e) => void selectLeagueById(e.target.value)}
                    aria-label="Select Sleeper league"
                    className="flex-1 min-w-0 min-h-[40px] bg-[#090d16] border border-slate-700 rounded-lg px-2.5 text-xs text-emerald-300 font-semibold focus:outline-none focus:border-emerald-500 truncate"
                  >
                    {leagues.map((l) => (
                      <option key={l.league_id} value={l.league_id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}

                {teams.length > 0 && (
                  <select
                    value={viewRid ?? ""}
                    onChange={(e) => setViewRid(Number(e.target.value))}
                    aria-label="View as team"
                    className="flex-1 min-w-0 min-h-[40px] bg-[#090d16] border border-slate-700 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 truncate"
                  >
                    {teams.map((t) => (
                      <option key={t.rid} value={t.rid}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setMobileSyncOpen((v) => !v)}
                  aria-label="Toggle Sleeper sync"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-700 bg-[#090d16] text-slate-300 hover:text-white shrink-0 cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </button>
              </div>

              {mobileSyncOpen && (
                <form onSubmit={handleSyncSubmit} className="pt-1 flex flex-wrap items-center gap-2">
                  <input
                    value={usernameInput}
                    onChange={(e) => setUsernameInput(e.target.value)}
                    placeholder="Sleeper username"
                    aria-label="Sleeper username"
                    className="flex-1 min-w-[140px] min-h-[40px] bg-[#090d16] border border-slate-700 rounded-lg px-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                  <select
                    value={season}
                    onChange={(e) => setSeason(e.target.value)}
                    aria-label="Season"
                    className="min-h-[40px] bg-[#090d16] border border-slate-700 rounded-lg px-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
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
                    className="min-h-[40px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold px-4 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    {loading ? "Syncing..." : "Sync"}
                  </button>
                </form>
              )}

              {errorText && <div className="text-xs text-rose-400 font-medium">{statusText}</div>}
            </section>
          )}

          {/* Desktop Sync Toolbar (Always visible on md+, or on mobile when no league synced yet) */}
          <section
            className={`${
              activeLeague ? "hidden md:block" : "block"
            } border-b border-slate-800/80 bg-[#0f172a]/70 px-4 lg:px-6 py-3.5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <form onSubmit={handleSyncSubmit} className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <input
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="Sleeper username"
                  aria-label="Sleeper username"
                  className="flex-1 sm:flex-initial min-h-[40px] bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 sm:w-48"
                />
                <select
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  aria-label="Season"
                  className="min-h-[40px] bg-[#090d16] border border-slate-700 rounded-lg px-2.5 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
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
                  className="min-h-[40px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-medium px-4 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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
                    className="min-h-[40px] bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-emerald-300 font-medium focus:outline-none focus:border-emerald-500 max-w-[230px] truncate"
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
                      className="min-h-[40px] bg-[#090d16] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500 max-w-[200px] truncate"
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

          {/* Main Viewport (extra bottom clearance on mobile/tablet for fixed thumb tab bar) */}
          <main className="flex-1 p-3.5 sm:p-4 lg:p-6 pb-24 lg:pb-6">
            {!activeLeague && workspace !== "draftkings" ? (
              <div className="max-w-xl mx-auto mt-6 lg:mt-12 bg-[#111827] border border-slate-800 rounded-2xl p-6 lg:p-8 space-y-4">
                <h1 className="text-xl lg:text-2xl font-bold text-white tracking-tight text-balance">
                  Connect your Sleeper dynasty league
                </h1>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Enter your Sleeper username above to load live rosters, traded draft picks, 6-source blended market valuations, Monte Carlo playoff odds, and AI GM analysis. Your browser remembers your last league automatically.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigateTo("draftkings")}
                    className="min-h-[42px] px-4 rounded-xl bg-[#151e2e] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-emerald-400 transition-colors cursor-pointer"
                  >
                    Open Weekly DraftKings DFS →
                  </button>
                  <PWAInstallButton />
                </div>
                {loading && (
                  <div className="pt-2 space-y-2.5">
                    <div className="h-10 bg-slate-800/60 rounded-lg animate-pulse" />
                    <div className="h-10 bg-slate-800/40 rounded-lg animate-pulse" />
                    <div className="h-10 bg-slate-800/30 rounded-lg animate-pulse" />
                  </div>
                )}
              </div>
            ) : (
              children
            )}
          </main>
        </div>
      </div>

      {/* Mobile & Tablet Fixed Thumb-Zone Bottom App Tab Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#090d16]/95 backdrop-blur-md border-t border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          <button
            type="button"
            onClick={() => {
              navigateTo("command", "todo");
              setMoreSheetOpen(false);
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              isQuickToday ? "text-emerald-400" : "text-slate-400 hover:text-white"
            }`}
          >
            <ListChecks className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">Today</span>
          </button>

          <button
            type="button"
            onClick={() => {
              navigateTo("command", "lineup");
              setMoreSheetOpen(false);
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              isQuickLineup ? "text-emerald-400" : "text-slate-400 hover:text-white"
            }`}
          >
            <CalendarCheck className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">Lineup</span>
          </button>

          <button
            type="button"
            onClick={() => {
              navigateTo("command", "waivers");
              setMoreSheetOpen(false);
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              isQuickWaivers ? "text-emerald-400" : "text-slate-400 hover:text-white"
            }`}
          >
            <UserPlus className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">Waivers</span>
          </button>

          <button
            type="button"
            onClick={() => {
              navigateTo("command", "trade");
              setMoreSheetOpen(false);
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              isQuickTrades ? "text-emerald-400" : "text-slate-400 hover:text-white"
            }`}
          >
            <ArrowLeftRight className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">Trades</span>
          </button>

          <button
            type="button"
            onClick={() => setMoreSheetOpen((v) => !v)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              isQuickAllActive ? "text-emerald-400" : "text-slate-400 hover:text-white"
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">All</span>
          </button>
        </div>
      </nav>

      {/* Mobile & Tablet Unified Slide-Up Navigation Drawer */}
      {moreSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-sm"
          onClick={() => setMoreSheetOpen(false)}
        >
          <div
            className="w-full rounded-t-3xl bg-[#111827] border-t border-slate-800 px-5 pt-3 pb-safe max-h-[84vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto mb-4" />

            <div className="flex items-center justify-between mb-4">
              <div className="text-sm font-bold text-white">All Desk Views</div>
              <button
                type="button"
                onClick={() => setMoreSheetOpen(false)}
                aria-label="Close menu"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              {NAV_SECTIONS.map((section) => (
                <div key={section.id} className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {section.title}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {section.items.map((item) => {
                      const active = isNavItemActive(item, workspace, commandTab);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNavClick(item)}
                          className={`min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-semibold border transition-colors cursor-pointer ${
                            active
                              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                              : "bg-[#090d16] border-slate-800 text-slate-200 hover:border-slate-700"
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 pt-4 border-t border-slate-800 space-y-2.5 pb-4">
              <PWAInstallButton fullWidth />

              {activeLeague && (
                <button
                  type="button"
                  onClick={() => {
                    void refreshPlayerDatabase();
                    setMoreSheetOpen(false);
                  }}
                  disabled={loading}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#090d16] border border-slate-800 text-xs font-medium text-emerald-400 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  <span>Refresh Feeds &amp; Player DB</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Offline Status & Non-blocking Toast */}
      <OfflineIndicator />

      {toast && (
        <div className="fixed bottom-20 lg:bottom-4 right-4 z-50 max-w-sm bg-[#151e2e] border border-slate-700 rounded-xl px-4 py-3 text-sm shadow-xl flex items-center gap-3">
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
