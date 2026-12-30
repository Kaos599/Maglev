/**
 * The icons of bookmarked and often-visited sites, saved natively from pages the browser loaded (SiteIcons.kt). This
 * tells the native side which hosts may keep one and hands back the files there are. A host with none shows its letter.
 */
import { useEffect, useState } from 'react';
import { addSiteIconsListener, getPageIcons, pruneSiteIcons, syncSiteIcons } from 'maglev-engine';
import { useBookmarks } from './bookmarks';
import { MAX_TABS } from './tabs';

export type SiteIconMap = Record<string, string>;

/** The last answer, so a screen that opens again draws its icons at once. */
let last: SiteIconMap = {};
const savedResets = new Set<() => void>();
const reads = new Map<string, Promise<SiteIconMap>>();
const prunes = new Map<string, Promise<SiteIconMap>>();
const bookmarkKeys = new WeakMap<ReturnType<typeof useBookmarks>, string>();

function useSavedHosts(): string {
  const bookmarks = useBookmarks();
  let key = bookmarkKeys.get(bookmarks);
  if (key === undefined) {
    key = JSON.stringify([...new Set(bookmarks.map((b) => b.host))]);
    bookmarkKeys.set(bookmarks, key);
  }
  return key;
}

function requestSavedIcons(saved: string, frequent: string, enabled: boolean): Promise<SiteIconMap> {
  // After cleanup or disabling icons, turning them on must read again even if an old read is still finishing.
  if (!enabled) reads.clear();
  const pending = enabled ? reads : prunes;
  const key = `${saved}
${frequent}`;
  const running = pending.get(key);
  if (running) return running;
  const hosts = JSON.parse(saved);
  const wanted = JSON.parse(frequent);
  const request = enabled ? syncSiteIcons(hosts, wanted) : pruneSiteIcons(hosts, wanted).then(() => empty);
  pending.set(key, request);
  const complete = () => {
    if (pending.get(key) === request) pending.delete(key);
  };
  void request.then(complete, complete);
  return request;
}

/** Keep the saved hosts in sync without subscribing the browser screen to the icon result. */
export function useSiteIconSync(enabled: boolean): void {
  const saved = useSavedHosts();
  useEffect(() => {
    void requestSavedIcons(saved, 'null', enabled);
  }, [saved, enabled]);
}


/**
 * `frequentHosts` is the start page's Frequent sites, [] when there are none to keep, or null when the caller doesn't
 * know them (the last list stays).
 */
export function useSiteIcons(frequentHosts: readonly string[] | null, enabled = true): SiteIconMap {
  const saved = useSavedHosts();
  const [icons, setIcons] = useState<SiteIconMap>(last);
  const frequent = JSON.stringify(frequentHosts);
  useEffect(() => {
    if (!enabled) {
      // Removing a bookmark still retires its cached file while icons are hidden.
      void requestSavedIcons(saved, frequent, false);
      setIcons(empty);
      return;
    }
    let live = true;
    const reset = () => {
      live = false;
      setIcons({});
    };
    savedResets.add(reset);
    void requestSavedIcons(saved, frequent, true).then((found) => {
      if (!live) return;
      last = { ...last, ...found };
      setIcons(found);
    });
    return () => {
      live = false;
      savedResets.delete(reset);
    };
  }, [saved, frequent, enabled]);
  return enabled ? icons : empty;
}

/** Saved icons were deleted: forget the remembered answer too. */
export function forgetSiteIcons(): void {
  last = {};
  reads.clear();
  prunes.clear();
  for (const reset of savedResets) reset();
}

const empty: SiteIconMap = {};

/** Give only non-private hosts. An empty list drops the subscription while the screen is hidden. */
export function usePageIcons(hosts: readonly string[]): SiteIconMap {
  const [icons, setIcons] = useState<SiteIconMap>(empty);
  const visible = hosts.length ? JSON.stringify([...new Set(hosts.filter(Boolean))].slice(0, MAX_TABS).sort()) : '[]';
  useEffect(() => {
    const requested: string[] = JSON.parse(visible);
    if (!requested.length) {
      setIcons(empty);
      return;
    }
    // A page can supply several icons during one read. Only the last change matters.
    let live = true;
    let reading = false;
    let queued = false;
    let generation = 0;
    const update = (cleared: boolean) => {
      if (!live) return;
      if (cleared) {
        generation++;
        queued = false;
        setIcons(empty);
        return;
      }
      if (reading) {
        queued = true;
        return;
      }
      const current = generation;
      reading = true;
      void getPageIcons(requested).then((found) => {
        if (!live) return;
        reading = false;
        if (generation === current) setIcons(found);
        if (queued) {
          queued = false;
          update(false);
        }
      });
    };
    const unsubscribe = addSiteIconsListener(update);
    update(false);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [visible]);
  return hosts.length ? icons : empty;
}
