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
