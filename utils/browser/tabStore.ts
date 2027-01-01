/**
 * The one tab set. Module-level state with subscribe, wrapping the
 * pure functions in tabs.ts. Every BrowserScreen instance (the Browse tab and the /browser stack route) reads this
 * store, so they always agree. No React and no native imports: the history database, the prefs and the native wipe
 * counter come in through `bindTabStore`, so tests can run it with fakes.
 */
import { hasUrlSecret } from '../backup/format.ts';
import {
  addToGroup,
  addToNewGroup,
  closeAll as closeAllTabs,
  closeAllGroups as closeGroupedTabs,
  closeMany,
  closeTab,
  createGroup,
  deleteGroup,
  emptyBrowser,
  getGroup,
  getTab,
  MAX_TABS,
  moveInGroup,
  moveSelected,
  openInGroup,
  openTab,
  regularTabs,
  removeFromGroup,
  restoreTabs,
  selectTab,
  startPageOnly,
  toRows,
  undoClose,
  undoMove,
  undoSelected,
  ungroup,
  updateGroup,
  updateTab,
  type CloseResult,
  type GroupMeta,
  type GroupRow,
  type OpenOpts,
  type OpenResult,
  type Tab,
  type TabGroup,
  type TabRow,
  type TabsState,
  type UndoClose,
  type UndoMove,
  type UndoSelection,
} from './tabs.ts';

/** Do not extend the lifetime of a signed address beyond the ordinary short Undo window. */
function carriesCredentials(value: string): boolean {
  if (!value) return false;
  if (hasUrlSecret(value)) return true;
  if (!/[?#&].*=/.test(value)) return false;
  // Redirects can also deliver a one-time code or access token in the fragment.
  try {
    return /[?#&](?:code|password|auth|access_token|id_token|refresh_token|token|session(?:id)?|signature|secret|api[-_]?key)=/i.test(decodeURIComponent(value));
  } catch {
    return true;
  }
}

/** Deliberately separate from TabsState and all persistence paths. */
type RecentGroup = { group: TabGroup; tabs: Tab[] };
type UndoForget = { previous: RecentGroup[]; epoch: number };
type UndoTabs = UndoClose & { previous: RecentGroup[] };

export type TabStoreDeps = {
  /** Saved tabs and groups, or none. Never throws. */
  load(): Promise<{ tabs: TabRow[]; activeId: string | null; groups?: GroupRow[] }>;
  /** Saves 500 ms after the last call. */
  scheduleSave(rows: TabRow[], activeId: string | null, groups?: GroupRow[]): void;
  /**
   * Saves at once, tabs and groups in one transaction (optional; without it a group change is scheduled and flushed).
   * Used for every change to groups, so a deleted group is off the disk before Android can close Maglev.
   */
  saveNow?(rows: TabRow[], activeId: string | null, groups: GroupRow[]): void;
  /** Writes pending tabs now. */
  flush(): Promise<void>;
  /** Deletes every saved tab and drops pending saves. */
  deleteSaved(): Promise<void>;
  /** The "Save history" setting right now. */
  saveHistory(): boolean;
  /**
   * Private browsing right now (optional). Entering parks regular tabs in memory and deletes saved rows. Leaving
   * discards the private tabs and restores the parked session if history has not been cleared.
   */
  isPrivate?(): boolean;
  /** True for a tab that must never be saved (a sign-in tab: restored, it would have no bar and no cookie note). Optional. */
  isEphemeral?(id: string): boolean;
  /** Calls `fn` after every change to the browser prefs. */
  subscribePrefs(fn: () => void): () => void;
  /** How many times native emptied the history on close. */
  wipeCount(): Promise<number>;
};

const noDeps: TabStoreDeps = {
  load: async () => ({ tabs: [], activeId: null }),
  scheduleSave: () => {},
  flush: async () => {},
  deleteSaved: async () => {},
  saveHistory: () => true,
  subscribePrefs: () => () => {},
  wipeCount: async () => 0,
};

export function createTabStore(initialDeps: TabStoreDeps = noDeps) {
  let deps = initialDeps;
  let state: TabsState | null = null;
  let restoring: Promise<void> | null = null;
  let restoreGeneration = 0;
  let parked: TabsState | null = null;
  let deletingSaved: Promise<void> | null = null;
  let saveAfterDeletion = false;
  let lastSaveHistory: boolean | null = null;
  let lastPrivate: boolean | null = null;
  const isPriv = () => deps.isPrivate?.() === true;
  // A blank tab the store makes (start, close last, close all) follows private browsing.
  const env = () => ({ now: Date.now(), private: isPriv() });
  let lastWipe: number | null = null;
  const listeners = new Set<() => void>();

  let recent: RecentGroup[] = [];
  // One Undo notice. Replacing it or clearing history also cancels an old callback still held by another screen.
  let epoch = 0;
  const emit = () => listeners.forEach((l) => l());

  /** Which tab is in which group, and each group's record. Any change to it is saved at once. */
  const groupsChanged = (a: TabsState | null, b: TabsState | null): boolean => {
    if (a === b) return false;
    if (!a || !b) return true;
    if (a.groups !== b.groups) return true;
    if (a.tabs.length !== b.tabs.length) return true;
    return a.tabs.some((t, i) => t.id !== b.tabs[i].id || t.group !== b.tabs[i].group);
  };

  function persist(next: TabsState, now = false): void {
    if (!deps.saveHistory() || isPriv()) return; // memory-only while "Save history" is off or private browsing is on
    if (deletingSaved) {
      saveAfterDeletion = true;
      return;
    }
    const { rows, activeId, groups } = toRows(next, deps.isEphemeral);
    if (!now) deps.scheduleSave(rows, activeId, groups);
    else if (deps.saveNow) deps.saveNow(rows, activeId, groups);
    else {
      deps.scheduleSave(rows, activeId, groups);
      void deps.flush();
    }
  }

  function commit(next: TabsState): void {
    const now = groupsChanged(state, next);
    state = next;
    persist(next, now);
    emit();
  }

  /** Cancel Undo callbacks and forget all closed groups. */
  function resetUndo(): boolean {
    epoch++;
    if (!recent.length) return false;
    recent = [];
    return true;
  }

  /** A history deletion also invalidates parked tabs and any saved rows still loading. */
  function invalidateHistory(): void {
    parked = null;
    restoreGeneration++;
    if (resetUndo()) emit();
  }

  /** A fast return to regular browsing saves the latest state once deletion has finished. */
  function deleteSaved(): void {
    saveAfterDeletion = false;
    const deletion = Promise.all([deletingSaved, deps.deleteSaved()]).then(() => {
      if (deletingSaved !== deletion) return;
      deletingSaved = null;
      if (saveAfterDeletion && state) persist(state, true);
      saveAfterDeletion = false;
    });
    deletingSaved = deletion;
  }

  /** Keep whole groups, newest closures first. The combined limit is the same as the live tab list. */
  function remember(undo: UndoClose): void {
    if (isPriv() || !deps.saveHistory() || !undo.groups.length) return;
    const added: RecentGroup[] = [];
    for (const { group } of undo.groups) {
      const tabs = undo.closed.filter(({ tab }) => tab.group === group.id).map(({ tab }) => tab);
      if (group.private || !tabs.length || tabs.some((t) =>
        t.private || deps.isEphemeral?.(t.id) || carriesCredentials(t.url) || carriesCredentials(t.title))) continue;
      added.push({ group, tabs });
    }
    let remaining = MAX_TABS;
    recent = [...added, ...recent].filter(({ tabs }) => (remaining -= tabs.length) >= 0);
  }

  /** Check sign-in ownership before commit, while the screen still knows which windows disappear. */
  function finishClose(result: CloseResult, archive: boolean, offerUndo = true): UndoTabs | null {
    if (!result.undo) return null;
    const previous = recent;
    const closed = result.undo.closed.filter(({ tab }) => !deps.isEphemeral?.(tab.id));
    if (archive) remember(result.undo);
    const payload = { ...result.undo, closed, previous, epoch: offerUndo && closed.length ? ++epoch : epoch };
    commit(result.state);
    return offerUndo && closed.length ? payload : null;
  }

  /** A stale selection must not silently operate on fewer tabs than the user chose. */
  function canSelect(ids: string[]): boolean {
    const current = state;
    return !!current && ids.length > 0 && ids.every((id) => !!getTab(current, id) && !deps.isEphemeral?.(id));
  }

  /** Switch the visible session and apply changes to the history preference. */
  function onPrefs(): void {
    const priv = isPriv();
    const wasPriv = lastPrivate;
    const on = deps.saveHistory();
    const wasSaving = lastSaveHistory;
    lastPrivate = priv;
    lastSaveHistory = on;

    if (wasPriv !== null && wasPriv !== priv) {
      restoreGeneration++;
      resetUndo();
      if (priv) {
        parked = state && !(wasSaving && !on) ? regularTabs(state, deps.isEphemeral) : null;
        deleteSaved();
        commit(emptyBrowser(env()));
      } else {
        const next = wasSaving && !on ? null : parked;
        parked = null;
        commit(next ?? emptyBrowser(env()));
      }
    } else if (wasSaving !== null && wasSaving !== on) {
      if (!on) {
        invalidateHistory();
        deleteSaved();
      } else {
        if (resetUndo()) emit();
        if (state) persist(state);
      }
    }
  }
  let unsubPrefs: (() => void) | null = null;

  const api = {
    /** Replaces the injected pieces (the real ones are bound by components/browser/useTabs.ts). */
    bind(next: TabStoreDeps): void {
      unsubPrefs?.();
      deps = next;
      lastSaveHistory = deps.saveHistory();
      lastPrivate = isPriv();
      unsubPrefs = deps.subscribePrefs(onPrefs);
    },

    getState: (): TabsState | null => state,
    getRecent: () => recent,
    clearRecent: invalidateHistory,

    /** Saves the current tabs again. Used after a tab becomes ephemeral, so the row written when it opened is replaced. */
    resave(): void {
      if (state) persist(state);
    },

    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },

    /** Restores from the saved tabs once per process. Later calls return the same promise. Any failure leaves one blank tab. */
    ensureRestored(): Promise<void> {
      if (state) return Promise.resolve();
      if (!restoring) {
        const generation = restoreGeneration;
        restoring = (async () => {
          let next: TabsState;
          try {
            // With "Save history" off nothing is read and nothing is written.
            const saved = deps.saveHistory() && !isPriv() ? await deps.load() : { tabs: [], activeId: null, groups: [] };
            next = generation === restoreGeneration ? restoreTabs(saved.tabs, saved.activeId, env(), saved.groups ?? []) : emptyBrowser(env());
          } catch {
            next = emptyBrowser(env());
          }
          if (!state) {
            state = next;
            emit();
          }
        })();
      }
      return restoring;
    },

    /**
     * Call when a browser screen mounts. When native emptied the history since the last time JS looked (the activity
     * was finished with "Clear history when Maglev closes" on), the in-memory tabs are stale: one blank tab.
     */
    async checkWipe(): Promise<void> {
      let n: number;
      try {
        n = await deps.wipeCount();
      } catch {
        return;
      }
      if (lastWipe === null) {
        lastWipe = n;
        return;
      }
      if (n <= lastWipe) return;
      lastWipe = n;
      invalidateHistory();
      if (state) commit(emptyBrowser(env()));
    },

    /** Opens a tab. Its kind follows private browsing unless `private` says otherwise (a sign-in tab is always normal). */
    open(opts: OpenOpts): OpenResult {
      const cur = state ?? emptyBrowser(env());
      const r = openTab(cur, { ...opts, private: opts.private ?? isPriv() }, env());
      if (r.result === 'ok' && r.id) commit(r.state);
      return r;
    },
    select(id: string): void {
      if (state) commit(selectTab(state, id, env()));
    },
    update(id: string, patch: { url?: string; title?: string }): void {
      if (state) commit(updateTab(state, id, patch));
    },
    close(id: string, options?: { offerUndo?: boolean }) {
      return state ? finishClose(closeTab(state, id, env()), false, options?.offerUndo !== false) : null;
    },
    closeAll() {
      return state ? finishClose(closeAllTabs(state, env()), true) : null;
    },
    closeAllGroups() {
      return state ? finishClose(closeGroupedTabs(state, env()), true) : null;
    },
    closeGroup(groupId: string) {
      return state ? finishClose(deleteGroup(state, groupId, env()), true) : null;
    },
    deleteGroup(groupId: string) {
      return state ? finishClose(deleteGroup(state, groupId, env()), false) : null;
    },
    closeSelected(ids: string[]) {
      return state && canSelect(ids) ? finishClose(closeMany(state, ids, env()), false) : null;
    },
    undo(payload: UndoTabs): boolean {
      if (!state || payload.epoch !== epoch) return false;
      const next = undoClose(state, payload, env());
      if (payload.closed.some(({ tab }) => !getTab(next, tab.id))) return false;
      epoch++;
      recent = payload.previous;
      commit(next);
      return true;
    },

    /** Restore the entire group, or leave it available until enough tabs have been closed. */
    reopenGroup(id: string): 'ok' | 'cap' | 'missing' {
      const entry = recent.find((r) => r.group.id === id);
      if (!state || !entry || isPriv() || !deps.saveHistory() || getGroup(state, id)) return 'missing';
      const current = state;
      if (entry.tabs.some((t) => getTab(current, t.id) || deps.isEphemeral?.(t.id))) return 'missing';
      // Merely inspecting the group must not wake its pages behind the switcher.
      const replacement = startPageOnly(current);
      const next = undoClose(current, {
        groups: [{ group: entry.group, index: current.groups.length }],
        closed: entry.tabs.map((tab, i) => ({ tab, index: current.tabs.length + i })),
        replacement,
        blankId: replacement?.id ?? null,
        previousActiveId: replacement ? entry.tabs[0].id : current.activeId,
      }, env());
      if (entry.tabs.some((t) => !getTab(next, t.id))) return 'cap';
      epoch++;
      recent = recent.filter((r) => r !== entry);
      commit(next);
      return 'ok';
    },
    forgetGroup(id: string): UndoForget | null {
      if (!recent.some((r) => r.group.id === id)) return null;
      const undo = { previous: recent, epoch: ++epoch };
      recent = recent.filter((r) => r.group.id !== id);
      emit();
      return undo;
    },
    undoForget(payload: UndoForget): void {
      if (payload.epoch !== epoch || isPriv() || !deps.saveHistory()) return;
      epoch++;
      recent = payload.previous;
      emit();
    },
    moveSelected(ids: string[], target: string | GroupMeta | null) {
      if (!state || !canSelect(ids)) return null;
      const r = moveSelected(state, ids, target, env());
      if (!r) return null;
      const undo = { ...r.undo, epoch: ++epoch };
      commit(r.state);
      return { undo, groupId: r.groupId };
    },
    undoSelected(payload: UndoSelection): void {
      if (!state || payload.epoch !== epoch || !canSelect(payload.members.map((t) => t.id))) return;
      epoch++;
      commit(undoSelected(state, payload));
    },

    // ---- groups (specs/tab-groups) ----

    /** "New tab group": a group with one new tab in it. Its kind follows private browsing. */
    createGroup(meta: GroupMeta): { groupId: string | null; result: 'ok' | 'cap' } {
      const cur = state ?? emptyBrowser(env());
      const r = createGroup(cur, { ...meta, private: isPriv() }, env());
      if (r.result === 'ok') commit(r.state);
      return { groupId: r.groupId, result: r.result };
    },
    /** "Open in new tab in group" from the tab `openerId`. A new group starts unnamed. */
    openInGroup(openerId: string, url: string): { id: string | null; groupId: string | null; result: 'ok' | 'cap' } {
      if (!state || deps.isEphemeral?.(openerId)) return { id: null, groupId: null, result: 'ok' };
      const r = openInGroup(state, openerId, url, { private: isPriv() }, env());
      if (r.result === 'ok' && r.id) commit(r.state);
      return { id: r.id, groupId: r.groupId, result: r.result };
    },
    addToGroup(tabId: string, groupId: string): UndoMove | null {
      if (!state || deps.isEphemeral?.(tabId)) return null;
      const r = addToGroup(state, tabId, groupId);
      if (!r.undo) return null;
      const undo = { ...r.undo, epoch: ++epoch };
      commit(r.state);
      return undo;
    },
    addToNewGroup(tabId: string, meta: GroupMeta): { undo: UndoMove | null; groupId: string | null } {
      if (!state || deps.isEphemeral?.(tabId)) return { undo: null, groupId: null };
      const r = addToNewGroup(state, tabId, meta, env());
      if (!r.undo) return { undo: null, groupId: null };
      const undo = { ...r.undo, epoch: ++epoch };
      commit(r.state);
      return { undo, groupId: r.groupId };
    },
    undoMove(payload: UndoMove): void {
      if (!state || payload.epoch !== epoch) return;
      epoch++;
      commit(undoMove(state, payload));
    },
    removeFromGroup(tabId: string): void {
      if (state) commit(removeFromGroup(state, tabId));
    },
    ungroup(groupId: string): void {
      if (state) commit(ungroup(state, groupId));
    },
    updateGroup(groupId: string, meta: GroupMeta): void {
      if (state) commit(updateGroup(state, groupId, meta));
    },
    moveInGroup(tabId: string, to: number): void {
      if (state && getTab(state, tabId)) commit(moveInGroup(state, tabId, to));
    },
    async flush(): Promise<void> {
      if (deletingSaved) await deletingSaved;
      await deps.flush();
    },
  };
  return api;
}

/** The process-wide store every screen instance uses. */
export const tabStore = createTabStore();
