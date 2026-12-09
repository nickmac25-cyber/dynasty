import { useDynasty } from "../context/DynastyContext";
import { TodoTab } from "./command/TodoTab";
import { TradeCalculatorTab } from "./command/TradeCalculatorTab";
import { TradeFinderTab } from "./command/TradeFinderTab";
import { RosterHubTab } from "./command/RosterHubTab";
import { LineupTab } from "./command/LineupTab";
import { WaiverTab } from "./command/WaiverTab";
import { DraftRoomTab } from "./command/DraftRoomTab";
import { AuditTab } from "./command/AuditTab";
import { AiAdvisorTab } from "./command/AiAdvisorTab";

export function CommandCenter() {
  const { commandTab } = useDynasty();

  return (
    <div>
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
