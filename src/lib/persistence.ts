import type { LeagueAnnotations, SavedPreferences } from "../types/dynasty";

const DEFAULT_WEIGHTS: [number, number, number, number, number, number] = [25, 25, 15, 15, 10, 10];

export function getSavedPreferences(): SavedPreferences {
  const curYear = String(new Date().getFullYear());
  try {
    const rawW = JSON.parse(localStorage.getItem("dd_weights_v2") || "null");
    const weights: [number, number, number, number, number, number] =
      Array.isArray(rawW) && rawW.length === 6
        ? (rawW.map((n) => Math.max(0, Number(n) || 0)) as [number, number, number, number, number, number])
        : DEFAULT_WEIGHTS;

    const rawRid = localStorage.getItem("dd_view_rid");
    return {
      user: localStorage.getItem("dd_user") || "",
      season: localStorage.getItem("dd_season") || curYear,
      leagueId: localStorage.getItem("dd_league_id") || localStorage.getItem("sleeper_league_id") || "",
      viewRosterId: rawRid ? Number(rawRid) : null,
      repo: localStorage.getItem("dd_repo") || "",
      weights,
    };
  } catch {
    return {
      user: "",
      season: curYear,
      leagueId: "",
      viewRosterId: null,
      repo: "",
      weights: DEFAULT_WEIGHTS,
    };
  }
}

export function savePreferences(patch: Partial<SavedPreferences>): void {
  try {
    if (patch.user !== undefined) localStorage.setItem("dd_user", patch.user);
    if (patch.season !== undefined) localStorage.setItem("dd_season", String(patch.season));
    if (patch.leagueId !== undefined) {
      localStorage.setItem("dd_league_id", String(patch.leagueId));
      localStorage.setItem("sleeper_league_id", String(patch.leagueId));
    }
    if (patch.viewRosterId !== undefined) {
      if (patch.viewRosterId === null) localStorage.removeItem("dd_view_rid");
      else localStorage.setItem("dd_view_rid", String(patch.viewRosterId));
    }
    if (patch.repo !== undefined) localStorage.setItem("dd_repo", patch.repo);
    if (patch.weights !== undefined) {
      localStorage.setItem("dd_weights_v2", JSON.stringify(patch.weights.map(Number)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getLeagueAnnotations(leagueId: string): LeagueAnnotations {
  if (!leagueId) return { tradeBlockIds: [], untouchableIds: [], targetIds: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(`dd_tags_${leagueId}`) || "null");
    if (raw && typeof raw === "object") {
      return {
        tradeBlockIds: Array.isArray(raw.tradeBlockIds) ? raw.tradeBlockIds : [],
        untouchableIds: Array.isArray(raw.untouchableIds) ? raw.untouchableIds : [],
        targetIds: Array.isArray(raw.targetIds) ? raw.targetIds : [],
      };
    }
  } catch {
    // Ignore parse error
  }
  return { tradeBlockIds: [], untouchableIds: [], targetIds: [] };
}

export function saveLeagueAnnotations(leagueId: string, annotations: LeagueAnnotations): void {
  if (!leagueId) return;
  try {
    localStorage.setItem(`dd_tags_${leagueId}`, JSON.stringify(annotations));
  } catch {
    // Ignore storage quota error
  }
}

export function getLocalDayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDismissedActions(leagueId: string): Record<string, import("../types/dynasty").DismissedActionRecord> {
  if (!leagueId) return {};
  try {
    const raw = JSON.parse(localStorage.getItem(`dd_todo_dismiss_${leagueId}`) || "null");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      return raw as Record<string, import("../types/dynasty").DismissedActionRecord>;
    }
  } catch {
    // ignore parse error
  }
  return {};
}

export function saveDismissedActions(
  leagueId: string,
  map: Record<string, import("../types/dynasty").DismissedActionRecord>
): void {
  if (!leagueId) return;
  try {
    localStorage.setItem(`dd_todo_dismiss_${leagueId}`, JSON.stringify(map));
  } catch {
    // ignore quota error
  }
}

export function getTodoDailyMeta(leagueId: string): { lastDayKey: string; updatedAt: number } | null {
  if (!leagueId) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(`dd_todo_daily_${leagueId}`) || "null");
    if (raw && typeof raw === "object" && typeof raw.lastDayKey === "string") {
      return { lastDayKey: raw.lastDayKey, updatedAt: Number(raw.updatedAt || 0) };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveTodoDailyMeta(leagueId: string, dayKey: string): void {
  if (!leagueId) return;
  try {
    localStorage.setItem(
      `dd_todo_daily_${leagueId}`,
      JSON.stringify({ lastDayKey: dayKey, updatedAt: Date.now() })
    );
  } catch {
    // ignore
  }
}

export type PersistedPosture = "auto" | "win-now" | "retool" | "rebuild";

export function getLeaguePostureOverride(leagueId: string): PersistedPosture {
  if (!leagueId) return "auto";
  try {
    const v = localStorage.getItem(`dd_posture_${leagueId}`);
    if (v === "win-now" || v === "retool" || v === "rebuild" || v === "auto") return v;
  } catch {
    // ignore
  }
  return "auto";
}

export function saveLeaguePostureOverride(leagueId: string, mode: PersistedPosture): void {
  if (!leagueId) return;
  try {
    localStorage.setItem(`dd_posture_${leagueId}`, mode);
  } catch {
    // ignore
  }
}

export interface DkWorkspacePrefs {
  lastDraftGroupId: number | null;
  customProjections: Record<string, number>;
}

const DK_LINEUPS_KEY = "dd_dk_saved_lineups_v1";
const DK_PREFS_KEY = "dd_dk_prefs_v1";

export function getDkSavedLineups(): import("../types/dynasty").DkSavedLineup[] {
  try {
    const raw = JSON.parse(localStorage.getItem(DK_LINEUPS_KEY) || "null");
    if (Array.isArray(raw)) {
      return raw as import("../types/dynasty").DkSavedLineup[];
    }
  } catch {
    // ignore parse error
  }
  return [];
}

export function saveDkSavedLineups(lineups: import("../types/dynasty").DkSavedLineup[]): void {
  try {
    localStorage.setItem(DK_LINEUPS_KEY, JSON.stringify(lineups.slice(0, 40)));
  } catch {
    // ignore quota error
  }
}

export function getDkPrefs(): DkWorkspacePrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(DK_PREFS_KEY) || "null");
    if (raw && typeof raw === "object") {
      return {
        lastDraftGroupId: typeof raw.lastDraftGroupId === "number" ? raw.lastDraftGroupId : null,
        customProjections:
          raw.customProjections && typeof raw.customProjections === "object"
            ? (raw.customProjections as Record<string, number>)
            : {},
      };
    }
  } catch {
    // ignore parse error
  }
  return { lastDraftGroupId: null, customProjections: {} };
}

export function saveDkPrefs(prefs: DkWorkspacePrefs): void {
  try {
    localStorage.setItem(DK_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota error
  }
}

