import { useEffect, useSyncExternalStore } from 'react';
import { getHistoryWipeCount } from 'maglev-engine';
import type { TabsState } from '../../utils/browser/tabs';
import { tabStore } from '../../utils/browser/tabStore';
import { deleteSavedTabs, flushTabs, loadTabs, saveTabsNow, scheduleSaveTabs } from '../../utils/history';
import { getBrowserPrefs, subscribeBrowserPrefs } from '../../utils/prefs/browser';

// Bind the one store to the history database, the prefs and the native wipe counter, once per process.
tabStore.bind({
  load: loadTabs,
  scheduleSave: scheduleSaveTabs,
  saveNow: (rows, activeId, groups) => void saveTabsNow(rows, activeId, groups),
  flush: flushTabs,
  deleteSaved: deleteSavedTabs,
  saveHistory: () => getBrowserPrefs().saveHistory,
  isPrivate: () => getBrowserPrefs().privateBrowsing,
  isEphemeral: (id) => signInForTab(id) !== null,
  subscribePrefs: subscribeBrowserPrefs,
  wipeCount: getHistoryWipeCount,
});

/** Settings can be opened before the first browser screen has loaded the regular session. */
export async function prepareTabSwitch() {
  await tabStore.ensureRestored();
  await tabStore.checkWipe();
}

/** Always the latest state, for callbacks that must not close over a render. */
const ref = {
  get current(): TabsState | null {
    return tabStore.getState();
  },
};

/**
 * Which tabs are sign-in tabs, and for which site. Kept beside the tab store, not in it: a sign-in tab is never saved
 * or restored (a restored one would have no bar and no cookie note), so it lives only as long as this process.
 * `main` is the tab Maglev opened; a `child` is a pop-up window it opened on a tap, which keeps the bar.
 * `download` marks the page of a download the site stopped (useSessionHandOff.ts): the same kind of tab, with a strip
 * over the page in place of the sign-in bar and no cookie note.
 * `asSet` keeps your own ad, pop-up and cookie settings in it (`isOpenedUp`).
 */
type SignInTab = { site: string; child: boolean; download?: string; asSet?: boolean };
const signInTabs = new Map<string, SignInTab>();
const signInListeners = new Set<() => void>();
let signInVersion = 0;

function signInChanged(): void {
  signInVersion += 1;
  signInListeners.forEach((fn) => fn());
}

function subscribeSignIn(fn: () => void): () => void {
  signInListeners.add(fn);
  return () => signInListeners.delete(fn);
}

/** The site a tab signs in to, or null for an ordinary tab. Stable and callable from any handler. */
export function signInForTab(id: string): string | null {
  return signInTabs.get(id)?.site ?? null;
}

/**
 * True where a check or a sign-in runs: it can need cookies of other sites, frames an ad list blocks and a window it opens
 * on a tap, so those are let through. Not on a page opened for a plain refusal, nor once the download goes on: your own
 * settings hold there.
 */
export function isOpenedUp(id: string): boolean {
  const t = signInTabs.get(id);
  return !!t && !t.asSet;
}

/** The download whose page this tab shows ("Open page"), or null. True for its pop-up windows too. */
export function sessionDownloadOf(id: string): string | null {
  return signInTabs.get(id)?.download ?? null;
}

/** The tab opened for a download's page, never one of its pop-up windows. */
export function sessionTabOf(download: string): string | null {
  return [...signInTabs].find(([, t]) => t.download === download && !t.child)?.[0] ?? null;
}

/** True for the tab Maglev opened, false for a pop-up child (which never takes a cookie note of its own). */
export function isMainSignInTab(id: string): boolean {
  const t = signInTabs.get(id);
  return !!t && !t.child;
}

/** Forgets sign-in tabs that no longer exist (closed by Back, the switcher or a wipe). */
function pruneSignIn(): void {
  const st = tabStore.getState();
  if (!st) return;
  const alive = new Set(st.tabs.map((t) => t.id));
  let changed = false;
  for (const id of [...signInTabs.keys()]) {
    if (!alive.has(id)) {
      signInTabs.delete(id);
      changed = true;
    }
  }
  if (changed) signInChanged();
}
tabStore.subscribe(pruneSignIn);

/**
 * Opens the sign-in tab for `site`. One per site: when one exists it is focused and `reused` is true (the screen then
 * loads the sign-in page in it). The tab is always a normal one, whatever the private browsing setting says.
 */
function openSignIn(site: string, url: string): { id: string | null; reused: boolean; result: 'ok' | 'cap' } {
  const existing = [...signInTabs].find(([id, t]) => t.site === site && !t.child && !t.download && tabStore.getState()?.tabs.some((x) => x.id === id));
  if (existing) {
    tabStore.update(existing[0], { url });
    tabStore.select(existing[0]);
    return { id: existing[0], reused: true, result: 'ok' };
  }
  const r = tabStore.open({ url, private: false });
  if (r.id) {
    signInTabs.set(r.id, { site, child: false });
    tabStore.resave();
    signInChanged();
  }
  return { id: r.id, reused: false, result: r.result };
}

/**
 * Opens the page of a download the site stopped, in the kind of tab a sign-in gets: normal whatever private browsing
 * says and never saved. Where a check or a sign-in can run (`openUp`) also with cookies of other sites on and ads not
 * blocked. One per download; an open one is used again.
 */
function openSession(download: string, site: string, url: string, openUp: boolean): { id: string | null; reused: boolean; result: 'ok' | 'cap' } {
  const existing = sessionTabOf(download);
  if (existing && tabStore.getState()?.tabs.some((x) => x.id === existing)) {
    signInTabs.set(existing, { site, child: false, download, asSet: !openUp });
    signInChanged();
    tabStore.update(existing, { url });
    tabStore.select(existing);
    return { id: existing, reused: true, result: 'ok' };
  }
  const r = tabStore.open({ url, private: false });
  if (r.id) {
    signInTabs.set(r.id, { site, child: false, download, asSet: !openUp });
    tabStore.resave();
    signInChanged();
  }
  return { id: r.id, reused: false, result: r.result };
}

/** The download no longer waits for its site: its page and the windows it opened go back to your own settings. */
export function keepOwnSettings(download: string): void {
  const open = [...signInTabs].filter(([, t]) => t.download === download && !t.asSet);
  for (const [id, t] of open) signInTabs.set(id, { ...t, asSet: true });
  if (open.length) signInChanged();
}

/** Closes a download's page and the windows it opened. */
function closeSession(download: string): void {
  for (const [id, t] of [...signInTabs]) if (t.download === download) tabStore.close(id);
  pruneSignIn();
}

/** A window a sign-in tab opened on a tap keeps the sign-in bar; any other new tab is an ordinary one. */
function openFromTab(opener: string, url: string): ReturnType<typeof tabStore.open> {
  const site = signInForTab(opener);
  // A sign-in child is a normal tab, like the sign-in tab that opened it.
  const r = tabStore.open({ url, opener, ...(site ? { private: false } : {}) });
  if (r.id && site) {
    // It lets through what its opener does.
    const { download, asSet } = signInTabs.get(opener) ?? {};
    signInTabs.set(r.id, { site, child: true, download, asSet });
    tabStore.resave();
    signInChanged();
  }
  return r;
}

/** Closes every sign-in tab of `site` (all of them, a stopped download's page too, when `site` is null). */
function closeSignIn(site: string | null): void {
  for (const [id, t] of [...signInTabs]) if (site === null || (t.site === site && !t.download)) tabStore.close(id);
  pruneSignIn();
}

const actions = {
  ref,
  openSignIn,
  openFromTab,
  closeSignIn,
  openSession,
  closeSession,
  open: tabStore.open,
  select: tabStore.select,
  update: tabStore.update,
  close: tabStore.close,
  closeAll: tabStore.closeAll,
  closeAllGroups: tabStore.closeAllGroups,
  closeGroup: tabStore.closeGroup,
  getRecent: tabStore.getRecent,
  reopenGroup: tabStore.reopenGroup,
  forgetGroup: tabStore.forgetGroup,
  undoForget: tabStore.undoForget,
  closeSelected: tabStore.closeSelected,
  moveSelected: tabStore.moveSelected,
  undoSelected: tabStore.undoSelected,
  undo: tabStore.undo,
  createGroup: tabStore.createGroup,
  openInGroup: tabStore.openInGroup,
  addToGroup: tabStore.addToGroup,
  addToNewGroup: tabStore.addToNewGroup,
  undoMove: tabStore.undoMove,
  removeFromGroup: tabStore.removeFromGroup,
  ungroup: tabStore.ungroup,
  deleteGroup: tabStore.deleteGroup,
  updateGroup: tabStore.updateGroup,
  moveInGroup: tabStore.moveInGroup,
};

/**
 * The tabs of every browser screen. The state lives in utils/browser/tabStore.ts and is shared by
 * the Browse tab and the /browser stack route; this hook only reads it and restores it the first time it is needed.
 */
export function useTabs() {
  const state = useSyncExternalStore(tabStore.subscribe, tabStore.getState, tabStore.getState);
  const recent = useSyncExternalStore(tabStore.subscribe, tabStore.getRecent, tabStore.getRecent);
  // Re-render when a tab becomes or stops being a sign-in tab.
  useSyncExternalStore(subscribeSignIn, () => signInVersion, () => signInVersion);
  useEffect(() => {
    void tabStore.ensureRestored();
    void tabStore.checkWipe();
    return () => {
      void tabStore.flush();
    };
  }, []);
  return { state, recent, ...actions };
}
