/** Kept for importing earlier answers and recording voluntary stars in About. */
export interface StarState {
  /** Epoch ms of the first run of this code, or null before it. */
  firstSeenAt: number | null;
  /** Finished transfers counted from completion events. */
  completedCount: number;
  /** Epoch ms of the last "Not now", or null. */
  lastDismissedAt: number | null;
  dismissCount: number;
  starred: boolean;
  never: boolean;
}

export function defaultStarState(): StarState {
  return { firstSeenAt: null, completedCount: 0, lastDismissedAt: null, dismissCount: 0, starred: false, never: false };
}

export function afterStarred(state: StarState): StarState {
  return { ...state, starred: true };
}
