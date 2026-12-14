import { DynastyProvider, useDynasty } from "./context/DynastyContext";
import { Shell } from "./components/Shell";
import { CommandCenter } from "./components/CommandCenter";
import { TradeMarketView } from "./components/views/TradeMarketView";
import { PowerAuditView } from "./components/views/PowerAuditView";
import { DraftCentralView } from "./components/views/DraftCentralView";
import { MockDraftView } from "./components/views/MockDraftView";
import { HistoryView } from "./components/views/HistoryView";
import { DraftKingsView } from "./components/views/DraftKingsView";

function WorkspaceRouter() {
  const { workspace } = useDynasty();

  return (
    <Shell>
      {workspace === "command" && <CommandCenter />}
      {workspace === "trade-market" && <TradeMarketView />}
      {workspace === "power-audit" && <PowerAuditView />}
      {workspace === "draft-central" && <DraftCentralView />}
      {workspace === "mock-draft" && <MockDraftView />}
      {workspace === "history" && <HistoryView />}
      {workspace === "draftkings" && <DraftKingsView />}
    </Shell>
  );
}

export default function App() {
  return (
    <DynastyProvider>
      <WorkspaceRouter />
    </DynastyProvider>
  );
}
