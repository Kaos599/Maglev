/**
 * Per-tab data every browser screen instance shares: what each live tab's view
 * reported (page, found list, blocked count, ...), the address each view loaded when it mounted, the pop-up prompts,
 * and who owns the native views. View refs are not here; they stay per screen instance.
 */
import type { ChargeEvent, FillEvent } from '../passwords/types.ts';
import type { BrowserBlockedPageEvent, BrowserLoadErrorEvent, BrowserPageEvent, BrowserPlayingMediaEvent, FoundItem } from 'maglev-engine';
import { emptyPopups, type PopupsState } from './popups.ts';
import type { FoundHintState } from './hardening.ts';
import { newFilesView, type FilesView } from '../../components/browser/foundList.ts';

import type { Tab } from './tabs.ts';
import type { BlockedRedirect } from './blockedRedirects.ts';

/** What the screen knows about one tab. */
export type TabData = {
  page: BrowserPageEvent | null;
  found: FoundItem[];
  /** What the page's players play now. It belongs to the document it names. */
  playing: BrowserPlayingMediaEvent | null;
  // Remove and Clear only hide ids: the view keeps its tracker, so a re-requested file stays hidden.
  dismissed: ReadonlySet<string>;
  /** Files a batch could not add because their device is not allowed yet: link to the device's name. */
  refusedDevices?: Readonly<Record<string, string>>;
  /** The Files list's filters, search and ticks. */
  files: FilesView;
  /** "Show all images" is on: small pictures and page backgrounds are in the list. Kept until it is turned off or the tab closes. */
  allImages?: boolean;
  blocked: number;
  crashed: boolean;
  refused: 'ssl' | 'local' | null;
  lastUrl: string;
  blockedRedirects?: readonly BlockedRedirect[];
  notes: Set<string>;
  // The "Maglev found N files" hint: once per page load.
  hint: FoundHintState;
  // A main-frame load the filter lists blocked as a page, or the first engine that never came: the blocked page covers
  // the empty page under it until the tab goes elsewhere.
  blockedPage: BrowserBlockedPageEvent | null;
  /** The last load failed (no such site, no connection, refused); Maglev's own page shows over WebView's raw one. */
  loadError: BrowserLoadErrorEvent | null;
  /** Try again was tapped: Maglev's page stays over WebView's raw error page until the new load shows a page. */
  loadRetrying: boolean;
  /** The saved names for the sign-in box that has the focus. Names only: no password is ever in here. */
  passwordFill?: FillEvent;
  /** The person is in a sign-in box with no saved names, and nothing has said yet which app is in charge. */
  passwordCharge?: ChargeEvent;
};

/** The page a tab's picture may be drawn from: the document must belong to the same browsing mode. */
export function previewDocument(tab: Tab, data: TabData, permitted: boolean): string {
  const p = data.page;
  if (!permitted || tab.state !== 'live' || !tab.url || p?.url !== tab.url ||
      p.private !== tab.private || (tab.private ? !p.session : !!p.session) || !p.committed || p.loadFailed || p.sslRefused ||
      data.blockedPage || data.loadError || data.loadRetrying || data.crashed || data.refused) return '';
  return p.documentId || '';
}

const newTabData = (): TabData => ({ page: null, found: [], playing: null, dismissed: new Set(), files: newFilesView(), blocked: 0, crashed: false, refused: null, lastUrl: '', notes: new Set(), hint: 'idle', blockedPage: null, loadError: null, loadRetrying: false });

export const tabData = new Map<string, TabData>();
/** The address each view loaded when it mounted. It never follows the page. */
export const initialUrls = new Map<string, string>();
/** The Referer a tab opened from a page sends on its first load (see referrer.ts). Only tabs opened from a page have one. */
export const initialReferrers = new Map<string, string>();

let popups: PopupsState = emptyPopups();
let owner: string | null = null;
let version = 0;
const listeners = new Set<() => void>();

export function getTabData(id: string): TabData {
  let d = tabData.get(id);
  if (!d) {
    d = newTabData();
    tabData.set(id, d);
  }
  return d;
}

export const getPopups = (): PopupsState => popups;
export function setPopupsState(next: PopupsState): void {
  popups = next;
  notifyTabData();
}

/** Asks every subscribed screen to render again. */
export function notifyTabData(): void {
  version++;
  listeners.forEach((l) => l());
}
export const tabDataVersion = (): number => version;
export function subscribeTabData(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// ---- the Files list: a tick or a typed letter draws only the list, not the whole browser screen ----

const NO_FILES: FilesView = newFilesView();
const filesListeners = new Set<() => void>();

export const getFilesView = (id: string): FilesView => tabData.get(id)?.files ?? NO_FILES;
export function updateFilesView(id: string, change: Partial<FilesView>): void {
  const d = tabData.get(id);
  if (!d) return;
  d.files = { ...d.files, ...change };
  filesListeners.forEach((l) => l());
}
export function subscribeFilesView(fn: () => void): () => void {
  const stop = subscribeTabData(fn);
  filesListeners.add(fn);
  return () => {
    stop();
    filesListeners.delete(fn);
  };
}

// ---- owner token: only the focused screen instance mounts native views ----

export const getViewOwner = (): string | null => owner;
export function setViewOwner(id: string): void {
  if (owner === id) return;
  owner = id;
  // The views of the old owner are going away and the new owner mounts fresh ones at each tab's current address.
  initialUrls.clear();
  // A remounted view would send the Referer again with a page that was already loaded long ago.
  initialReferrers.clear();
  tabData.clear();
  notifyTabData();
}
/** Gives the token up when the screen instance unmounts (its views go with it). Blur alone keeps it, so a blurred browser keeps its pages. */
export function releaseViewOwner(id: string): void {
  if (owner !== id) return;
  owner = null;
  initialUrls.clear();
  initialReferrers.clear();
  tabData.clear();
  notifyTabData();
}
