import { useDynasty } from "../context/DynastyContext";
import { TodoTab } from "./command/TodoTab";
import { TradeCalculatorTab } from "./command/TradeCalculatorTab";
import { RosterHubTab } from "./command/RosterHubTab";
import { LineupTab } from "./command/LineupTab";
import { WaiverTab } from "./command/WaiverTab";

export function CommandCenter() {
  const { commandTab } = useDynasty();

  return (
    <div>
      {commandTab === "todo" && <TodoTab />}
      {commandTab === "trade" && <TradeCalculatorTab />}
      {commandTab === "roster" && <RosterHubTab />}
      {commandTab === "lineup" && <LineupTab />}
      {commandTab === "waivers" && <WaiverTab />}
    </div>
  );
}
