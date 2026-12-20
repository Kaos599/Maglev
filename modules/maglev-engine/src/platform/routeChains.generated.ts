// generated — run node scripts/gen-route-registry.js
/* eslint-disable */
/**
 * The element chain for each destination: every layout from the app root down, then the
 * screen. The host renders index 0; each layout's <Stack>/<Tabs> renders the next through
 * <Outlet>, so nested layouts (the tab shell inside the root stack) come out in order.
 * Each entry is a lazy loader, so nothing loads until it is shown.
 */
export const ROUTE_CHAINS: Record<string, Array<() => unknown>> = {
  "/": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/(tabs)/_layout.tsx').default,
    () => require('../../../../app/(tabs)/index.tsx').default,
  ],
  "/+native-intent": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/+native-intent.tsx').default,
  ],
  "/add-download": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/add-download.tsx').default,
  ],
  "/add-links": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/add-links.tsx').default,
  ],
  "/add-torrent": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/add-torrent.tsx').default,
  ],
  "/assistant": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/(tabs)/_layout.tsx').default,
    () => require('../../../../app/(tabs)/assistant.tsx').default,
  ],
  "/browse": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/(tabs)/_layout.tsx').default,
    () => require('../../../../app/(tabs)/browse.tsx').default,
  ],
  "/browser": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/browser.tsx').default,
  ],
  "/browser-bookmarks": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/browser-bookmarks.tsx').default,
  ],
  "/browser-history": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/browser-history.tsx').default,
  ],
  "/choose-videos": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/choose-videos.tsx').default,
  ],
  "/debrid/[id]": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/debrid/[id].tsx').default,
  ],
  "/download-options": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/download-options.tsx').default,
  ],
  "/download/[id]": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/download/[id].tsx').default,
  ],
  "/engine-error": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/engine-error.tsx').default,
  ],
  "/feeds": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/(tabs)/_layout.tsx').default,
    () => require('../../../../app/(tabs)/feeds.tsx').default,
  ],
  "/free-space": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/free-space.tsx').default,
  ],
  "/onboarding": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/onboarding.tsx').default,
  ],
  "/search": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/(tabs)/_layout.tsx').default,
    () => require('../../../../app/(tabs)/search.tsx').default,
  ],
  "/settings": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/(tabs)/_layout.tsx').default,
    () => require('../../../../app/(tabs)/settings.tsx').default,
  ],
  "/settings/about": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/about.tsx').default,
  ],
  "/settings/assistant": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/assistant.tsx').default,
  ],
  "/settings/backup": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/backup.tsx').default,
  ],
  "/settings/browser": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser.tsx').default,
  ],
  "/settings/browser-ad-sites": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-ad-sites.tsx').default,
  ],
  "/settings/browser-blocked-popups": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-blocked-popups.tsx').default,
  ],
  "/settings/browser-blocked-popups-site": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-blocked-popups-site.tsx').default,
  ],
  "/settings/browser-blocking": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-blocking.tsx').default,
  ],
  "/settings/browser-blocklists": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-blocklists.tsx').default,
  ],
  "/settings/browser-general": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-general.tsx').default,
  ],
  "/settings/browser-more": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-more.tsx').default,
  ],
  "/settings/browser-popup-sites": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-popup-sites.tsx').default,
  ],
  "/settings/browser-privacy": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-privacy.tsx').default,
  ],
  "/settings/browser-site-list": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-site-list.tsx').default,
  ],
  "/settings/browser-site-rules": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-site-rules.tsx').default,
  ],
  "/settings/browser-start": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/browser-start.tsx').default,
  ],
  "/settings/debrid": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/debrid.tsx').default,
  ],
  "/settings/downloads": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/downloads.tsx').default,
  ],
  "/settings/feeds": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/feeds.tsx').default,
  ],
  "/settings/interface": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/interface.tsx').default,
  ],
  "/settings/licenses": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/licenses.tsx').default,
  ],
  "/settings/network": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/network.tsx').default,
  ],
  "/settings/network-advanced": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/network-advanced.tsx').default,
  ],
  "/settings/notifications": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/notifications.tsx').default,
  ],
  "/settings/opensubtitles": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/opensubtitles.tsx').default,
  ],
  "/settings/power": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/power.tsx').default,
  ],
  "/settings/saved-folders": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/saved-folders.tsx').default,
  ],
  "/settings/scheduling": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/scheduling.tsx').default,
  ],
  "/settings/search-providers": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/search-providers.tsx').default,
  ],
  "/settings/speed": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/speed.tsx').default,
  ],
  "/settings/storage": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/storage.tsx').default,
  ],
  "/settings/subtitle-languages": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/subtitle-languages.tsx').default,
  ],
  "/settings/subtitle-sources": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/subtitle-sources.tsx').default,
  ],
  "/settings/subtitles": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/subtitles.tsx').default,
  ],
  "/settings/tips": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/tips.tsx').default,
  ],
  "/settings/updates": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/updates.tsx').default,
  ],
  "/settings/video-sites": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/video-sites.tsx').default,
  ],
  "/settings/video-sites-sign-in": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/video-sites-sign-in.tsx').default,
  ],
  "/settings/watch": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/watch.tsx').default,
  ],
  "/settings/whats-new": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/settings/whats-new.tsx').default,
  ],
  "/stats": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/stats.tsx').default,
  ],
  "/torrent/[id]": [
    () => require('../../../../app/_layout.tsx').default,
    () => require('../../../../app/torrent/[id].tsx').default,
  ],
};
