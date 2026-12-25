/**
 * Expo Router native intent handler. Android hands incoming VIEW intents to the router as URLs;
 * `redirectSystemPath` rewrites them before navigation.
 * API: https://docs.expo.dev/router/advanced/native-intent/ (type `NativeIntent` in expo-router: `redirectSystemPath({ path, initial })`
 * returns `string | Promise<string | null> | null`; a falsy value means no redirect).
 */

import { holdLink, isRepickHandoff, takeStartLink } from '../utils/shareHandoff';
import { allFilesState } from '../modules/maglev-engine/src/MaglevAllFiles';
import { opensWithoutAccess } from '../utils/accessRules';
import { settingsStore } from '../modules/maglev-engine/src/MaglevSettingsStore';
import { parsePackedShare, setShareQueue } from '../utils/shareQueue';
import { browserIntentRoute, plainRoute } from '../utils/browserUrl';
import { visibleTabs } from '../components/tabs/tabPrefs';
import { getTabPrefs } from '../components/tabs/tabPrefsStore';
import { shareBrowserRoute } from '../utils/browser/shareRoute';
import { sharedDownloadRoute, stripShareMarker } from '../modules/maglev-engine/src/downloadLink';
import { stripSignInParams } from '../utils/signIn';
import { isSafeShareId } from '../utils/linkBatch';
import { linkFromApp } from '../modules/maglev-engine/src/linkText';
import { noteLinkArrived } from '../utils/linkArrivals';

const ADD_ROUTE = '/add-torrent';
/** How long the link of a tapped update notice is followed. */
const UPDATE_LINK_MS = 10 * 60 * 1000;

function addRoute(source: string): string {
  // Everything routed here came in through Android's share or open-with, so Stats files it under "Shared to Maglev".
  return `${ADD_ROUTE}?source=${encodeURIComponent(source)}&from=share`;
}

function isTorrentLocation(url: string): boolean {
  const pathPart = url.split(/[?#]/)[0];
  return /\.torrent$/i.test(pathPart);
}

/** An update notice's tap starts Maglev on its link, and Android repeats a start link whenever it rebuilds the task. */
function longAgo(link: string): boolean {
  const page = plainRoute(link);
  if (!page || !opensWithoutAccess(page)) return false;
  const at = Number(/[?&]at=(\d+)/.exec(page)?.[1] ?? NaN);
  return Date.now() - at > UPDATE_LINK_MS;
}

/**
 * Without Android's access to all files the app shows only the question, so a link waits in the native queue and
 * Transfers opens it once the access is there (components/ShareHandoff.tsx `nextHeldRoute`), even in a new process. The start link of an app that is
 * set up stays the route it was: the navigator keeps it behind the question, and Android repeats it after a kill.
 * Undefined when the link goes on its way as usual.
 */
function waitForAccess(link: string, initial: boolean): string | null | undefined {
  const page = plainRoute(link);
  if (/^(maglev:)?\/*$/i.test(link)) return undefined;
  if (page && opensWithoutAccess(page)) return undefined;
  if (initial && settingsStore.getSettings().onboarded) return undefined;
  if (!holdLink(link)) return undefined;
  return initial ? '/' : null;
}

/** Null: nothing opens now, because the link waits (`waitForAccess`). */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  // Before the router hears of it, so a screen that is about to close knows a link is on its way.
  if (!initial) noteLinkArrived();
  try {
    // At start-up a link waiting in the store is routed as if it had come in as the start intent, and it wins over the
    // start URL: a restored task reports the intent it was first started with, which may be long stale. Before onboarding
    // is done the store is left alone; the main screens take it when they mount.
    const locked = allFilesState() === 'off';
    if (locked) {
      const wait = waitForAccess((path ?? '').trim(), initial);
      if (wait !== undefined) return wait;
    }
    if (initial && !locked && settingsStore.getSettings().onboarded) {
      const shared = takeStartLink();
      if (shared) return isRepickHandoff(shared) ? shared : redirectSystemPath({ path: shared, initial: false });
    }
    const given = (path ?? '').trim();
    if (initial && longAgo(given)) return '/';
    // A web link handed over as a link is one link, raw spaces and all ("...; filename=App.apk").
    const raw = /\s/.test(given) ? linkFromApp(given) ?? given : given;
    if (/^magnet:/i.test(raw)) return addRoute(raw);
    if (/^content:\/\//i.test(raw) || /^file:\/\//i.test(raw)) return addRoute(raw);
    if (/^https?:\/\//i.test(raw) && isTorrentLocation(raw)) return addRoute(raw);
    // A shared web link (the share rewrite in plugins/withShareIntents.js hands it over as the intent data).
    // MainActivity has no http(s) filter: a plain link someone opens with Maglev arrives through the share card and the
    // one-shot store, never as this intent's data, so this only ever comes from a share.
    // Only this branch adds `from=share`, which lets the screen check the link at once. A maglev:// link
    // (any app or web page can send one) reaches the last line, where every `from` and `foundOn` is stripped.
    if (/^https?:\/\//i.test(raw)) return sharedDownloadRoute(raw);
    // What is left is a route of the app, and any app or web page can send one. It is made plain once, and every check
    // below reads that one route: a check on the address as it was sent could be passed by spelling it another way.
    const plain = plainRoute(raw);
    if (plain === null) return '/';
    // maglev://browser?url= opens that page in a new tab, through the link-tap refusals.
    const browser = browserIntentRoute(plain);
    // With the Browser tab on, it opens in that tab (tab bar stays); otherwise the /browser stack screen.
    if (browser) return shareBrowserRoute(browser, visibleTabs(getTabPrefs(), { assistantEnabled: false }).includes('browse'));
    // Several files shared at once: open the first now, queue the rest for the Transfers screen.
    const packed = parsePackedShare(plain);
    if (packed) {
      if (packed.length === 0) return '/';
      setShareQueue(packed.slice(1));
      return addRoute(packed[0]);
    }
    // A share with several links leaves its text under a one-time id; only a plain id reaches the route, so a link from
    // anywhere can't smuggle a path or a query into it.
    if (/^\/add-links\?/i.test(plain)) {
      const id = /[?&]file=([^&#]*)/i.exec(plain)?.[1] ?? '';
      return isSafeShareId(id) ? `/add-links?file=${id}` : '/';
    }
    // The Quick Settings tile and a notification tap that has no page of its own open maglev://from/tile and
    // maglev://from/notification: the app shows Transfers, and the launch isn't a plain one (the new-feature dialog waits).
    if (/^\/from\/(tile|notification)$/i.test(plain.split(/[?#]/)[0])) return '/';
    // A completed download's notification opens maglev://torrent/dl_<id>.
    // It opens that download's own page.
    const dl = /^\/torrent\/(dl_[0-9a-f]+)$/i.exec(plain.split(/[?#]/)[0]);
    if (dl) return `/download/${dl[1]}`;
    // Some launchers hand a file:// intent over with the scheme stripped: a bare absolute path.
    // Treat it as the local file it is, so it resolves like the document picker.
    if (/^\/(?!add-torrent\b).*\.torrent$/i.test(plain.split(/[?#]/)[0]) && !/^\/(torrent|settings|search|feeds)\//i.test(plain)) {
      return addRoute(`file://${plain}`);
    }
    // Some launchers pass the intent data as a router path with the magnet URI embedded after a slash.
    const embedded = /^\/(magnet:.*)$/i.exec(plain);
    if (embedded) return addRoute(embedded[1]);
    // A web page can send a maglev:// link, so every `signIn…` parameter goes too, except the ticket Kotlin issued
    // (it opens the sign-in tab; a page can't make one).
    // A repick request is accepted only from the native one-shot store above.
    const safePath = stripSignInParams(stripShareMarker(plain));
    const q = safePath.indexOf('?');
    if (q < 0) return safePath;
    const hash = safePath.indexOf('#', q);
    const route = safePath.slice(0, q);
    const query = safePath.slice(q + 1, hash < 0 ? undefined : hash);
    const tail = hash < 0 ? '' : safePath.slice(hash);
    const kept = query.split('&').filter((part) => {
      try { return decodeURIComponent(part.split('=')[0].replace(/\+/g, ' ')).trim().toLowerCase() !== 'repick'; }
      catch { return false; }
    });
    return route + (kept.length ? `?${kept.join('&')}` : '') + tail;
  } catch {
    return '/';
  }
}
