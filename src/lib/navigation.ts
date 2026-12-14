import type { CommandTabId, WorkspaceId } from "../types/dynasty";

export interface NavItem {
  id: string;
  label: string;
  shortLabel: string;
  workspace: WorkspaceId;
  tab?: CommandTabId;
}

export interface NavSection {
  id: string;
  title: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "weekly",
    title: "Weekly Prep",
    items: [
      { id: "todo", label: "Things To Do", shortLabel: "Today", workspace: "command", tab: "todo" },
      { id: "lineup", label: "Start / Sit Lineups", shortLabel: "Lineup", workspace: "command", tab: "lineup" },
      { id: "waivers", label: "Waiver Wire Lab", shortLabel: "Waivers", workspace: "command", tab: "waivers" },
    ],
  },
  {
    id: "dfs",
    title: "Weekly DFS",
    items: [
      { id: "draftkings", label: "DraftKings DFS", shortLabel: "DraftKings", workspace: "draftkings" },
    ],
  },
  {
    id: "trades",
    title: "Roster & Trades",
    items: [
      { id: "roster", label: "Roster, Taxi & News", shortLabel: "Roster", workspace: "command", tab: "roster" },
      { id: "trade", label: "Trade Calculator", shortLabel: "Calculator", workspace: "command", tab: "trade" },
      { id: "finder", label: "Trade Finder", shortLabel: "Trade Finder", workspace: "command", tab: "finder" },
      { id: "trade-hub", label: "Trade Hub & Grades", shortLabel: "Trade Hub", workspace: "trade-hub" },
    ],
  },
  {
    id: "league",
    title: "League & Draft",
    items: [
      { id: "audit", label: "Team Audit & Ranks", shortLabel: "Team Audit", workspace: "command", tab: "audit" },
      { id: "power", label: "Power, Age & Odds", shortLabel: "Power & Odds", workspace: "power" },
      { id: "capital", label: "Draft Capital", shortLabel: "Capital", workspace: "capital" },
      { id: "draft", label: "Draft Room & Rookies", shortLabel: "Draft Room", workspace: "command", tab: "draft" },
      { id: "mock-draft", label: "Mock Draft Sim", shortLabel: "Mock Draft", workspace: "mock-draft" },
      { id: "history", label: "Franchise History", shortLabel: "History", workspace: "history" },
      { id: "ai", label: "AI GM & Weights", shortLabel: "AI GM", workspace: "command", tab: "ai" },
    ],
  },
];

export function isNavItemActive(
  item: NavItem,
  workspace: WorkspaceId,
  commandTab: CommandTabId
): boolean {
  if (item.workspace !== workspace) return false;
  if (workspace === "command") return item.tab === commandTab;
  return true;
}

export function getActiveNavContext(
  workspace: WorkspaceId,
  commandTab: CommandTabId
): { sectionTitle: string; item: NavItem } {
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (isNavItemActive(item, workspace, commandTab)) {
        return { sectionTitle: section.title, item };
      }
    }
  }
  return { sectionTitle: NAV_SECTIONS[0].title, item: NAV_SECTIONS[0].items[0] };
}
