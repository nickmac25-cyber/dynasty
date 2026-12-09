import { useDynasty } from "../context/DynastyContext";
import type { CommandTabId } from "../types/dynasty";
import { TodoTab } from "./command/TodoTab";
import { TradeCalculatorTab } from "./command/TradeCalculatorTab";
import { TradeFinderTab } from "./command/TradeFinderTab";
import { RosterHubTab } from "./command/RosterHubTab";
import { LineupTab } from "./command/LineupTab";
import { WaiverTab } from "./command/WaiverTab";
import { DraftRoomTab } from "./command/DraftRoomTab";
import { AuditTab } from "./command/AuditTab";
import { AiAdvisorTab } from "./command/AiAdvisorTab";

const TABS: Array<{ id: CommandTabId; label: string }> = [
  { id: "todo", label: "Things To Do" },
  { id: "trade", label: "Trade & Targets" },
  { id: "finder", label: "Trade Finder" },
  { id: "roster", label: "Roster, Taxi & News" },
  { id: "lineup", label: "Start/Sit & Matchups" },
  { id: "waivers", label: "Waiver Lab" },
  { id: "draft", label: "Draft Room & Rookies" },
  { id: "audit", label: "Team Audit & Ranks" },
  { id: "ai", label: "AI GM & 6-Source Weights" },
];

export function CommandCenter() {
  const { commandTab, setCommandTab } = useDynasty();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-800/80">
        {TABS.map((t) => {
          const active = commandTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setCommandTab(t.id)}
              className={`px-3.5 py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                active
                  ? "border-emerald-500 text-emerald-400"
                  : "border-transparent text-slate-400 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {commandTab === "todo" && <TodoTab />}
      {commandTab === "trade" && <TradeCalculatorTab />}
      {commandTab === "finder" && <TradeFinderTab />}
      {commandTab === "roster" && <RosterHubTab />}
      {commandTab === "lineup" && <LineupTab />}
      {commandTab === "waivers" && <WaiverTab />}
      {commandTab === "draft" && <DraftRoomTab />}
      {commandTab === "audit" && <AuditTab />}
      {commandTab === "ai" && <AiAdvisorTab />}
    </div>
  );
}
