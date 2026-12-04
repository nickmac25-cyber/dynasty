import { DynastyProvider, useDynasty } from "./context/DynastyContext";
import { Shell } from "./components/Shell";
import { CommandCenter } from "./components/CommandCenter";
import { TradeHubView } from "./components/views/TradeHubView";
import { PowerMatrixView } from "./components/views/PowerMatrixView";
import { DraftCapitalView } from "./components/views/DraftCapitalView";
import { MockDraftView } from "./components/views/MockDraftView";
import { HistoryView } from "./components/views/HistoryView";

function WorkspaceRouter() {
  const { workspace } = useDynasty();

  return (
    <Shell>
      {workspace === "command" && <CommandCenter />}
      {workspace === "trade-hub" && <TradeHubView />}
      {workspace === "power" && <PowerMatrixView />}
      {workspace === "capital" && <DraftCapitalView />}
      {workspace === "mock-draft" && <MockDraftView />}
      {workspace === "history" && <HistoryView />}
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
