/**
 * The icons of bookmarked and often-visited sites, saved natively from pages the browser loaded (SiteIcons.kt). This
 * tells the native side which hosts may keep one and hands back the files there are. A host with none shows its letter.
 */
import { useEffect, useMemo, useState } from 'react';
import { syncSiteIcons } from 'maglev-engine';
import { useBookmarks } from './bookmarks';

export type SiteIconMap = Record<string, string>;

/** The last answer, so a screen that opens again draws its icons at once. */
let last: SiteIconMap = {};

/**
 * `frequentHosts` is the start page's Frequent sites, [] when there are none to keep, or null when the caller doesn't
 * know them (the last list stays).
 */
export function useSiteIcons(frequentHosts: readonly string[] | null): SiteIconMap {
  const bookmarks = useBookmarks();
  const [icons, setIcons] = useState<SiteIconMap>(last);
  // The browser screen draws often, and a list can hold thousands of bookmarks.
  const saved = useMemo(() => JSON.stringify([...new Set(bookmarks.map((b) => b.host))]), [bookmarks]);
  const frequent = JSON.stringify(frequentHosts);
  useEffect(() => {
    let live = true;
    void syncSiteIcons(JSON.parse(saved), JSON.parse(frequent)).then((found) => {
      last = { ...last, ...found };
      if (live) setIcons(found);
    });
    return () => {
      live = false;
    };
  }, [saved, frequent]);
  return icons;
}

/** Saved icons were deleted: forget the remembered answer too. */
export function forgetSiteIcons(): void {
  last = {};
}
