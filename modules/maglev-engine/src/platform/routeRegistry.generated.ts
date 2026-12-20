// generated — run node scripts/gen-route-registry.js
/* eslint-disable */
/** One expo-router file route and the destination the Kotlin navigation graph gives it. */
export interface RouteDestination {
  /** The href, with group segments such as (tabs) removed. Dynamic parts stay as [name]. */
  id: string;
  /** The file that defines it, relative to the repository root. */
  file: string;
  /** Dynamic segment names, in order ([] when the route has none). */
  params: string[];
  /** 'screen' is a page; 'special' is a non-screen entry such as +native-intent. */
  kind: 'screen' | 'special';
}

export const ROUTE_DESTINATIONS: RouteDestination[] = [
  { id: "/", file: "app/(tabs)/index.tsx", params: [], kind: "screen" },
  { id: "/+native-intent", file: "app/+native-intent.tsx", params: [], kind: "special" },
  { id: "/add-download", file: "app/add-download.tsx", params: [], kind: "screen" },
  { id: "/add-links", file: "app/add-links.tsx", params: [], kind: "screen" },
  { id: "/add-torrent", file: "app/add-torrent.tsx", params: [], kind: "screen" },
  { id: "/assistant", file: "app/(tabs)/assistant.tsx", params: [], kind: "screen" },
  { id: "/browse", file: "app/(tabs)/browse.tsx", params: [], kind: "screen" },
  { id: "/browser", file: "app/browser.tsx", params: [], kind: "screen" },
  { id: "/browser-bookmarks", file: "app/browser-bookmarks.tsx", params: [], kind: "screen" },
  { id: "/browser-history", file: "app/browser-history.tsx", params: [], kind: "screen" },
  { id: "/choose-videos", file: "app/choose-videos.tsx", params: [], kind: "screen" },
  { id: "/debrid/[id]", file: "app/debrid/[id].tsx", params: ["id"], kind: "screen" },
  { id: "/download-options", file: "app/download-options.tsx", params: [], kind: "screen" },
  { id: "/download/[id]", file: "app/download/[id].tsx", params: ["id"], kind: "screen" },
  { id: "/engine-error", file: "app/engine-error.tsx", params: [], kind: "screen" },
  { id: "/feeds", file: "app/(tabs)/feeds.tsx", params: [], kind: "screen" },
  { id: "/free-space", file: "app/free-space.tsx", params: [], kind: "screen" },
  { id: "/onboarding", file: "app/onboarding.tsx", params: [], kind: "screen" },
  { id: "/search", file: "app/(tabs)/search.tsx", params: [], kind: "screen" },
  { id: "/settings", file: "app/(tabs)/settings.tsx", params: [], kind: "screen" },
  { id: "/settings/about", file: "app/settings/about.tsx", params: [], kind: "screen" },
  { id: "/settings/assistant", file: "app/settings/assistant.tsx", params: [], kind: "screen" },
  { id: "/settings/backup", file: "app/settings/backup.tsx", params: [], kind: "screen" },
  { id: "/settings/browser", file: "app/settings/browser.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-ad-sites", file: "app/settings/browser-ad-sites.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-blocked-popups", file: "app/settings/browser-blocked-popups.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-blocked-popups-site", file: "app/settings/browser-blocked-popups-site.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-blocking", file: "app/settings/browser-blocking.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-blocklists", file: "app/settings/browser-blocklists.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-general", file: "app/settings/browser-general.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-more", file: "app/settings/browser-more.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-popup-sites", file: "app/settings/browser-popup-sites.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-privacy", file: "app/settings/browser-privacy.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-site-list", file: "app/settings/browser-site-list.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-site-rules", file: "app/settings/browser-site-rules.tsx", params: [], kind: "screen" },
  { id: "/settings/browser-start", file: "app/settings/browser-start.tsx", params: [], kind: "screen" },
  { id: "/settings/debrid", file: "app/settings/debrid.tsx", params: [], kind: "screen" },
  { id: "/settings/downloads", file: "app/settings/downloads.tsx", params: [], kind: "screen" },
  { id: "/settings/feeds", file: "app/settings/feeds.tsx", params: [], kind: "screen" },
  { id: "/settings/interface", file: "app/settings/interface.tsx", params: [], kind: "screen" },
  { id: "/settings/licenses", file: "app/settings/licenses.tsx", params: [], kind: "screen" },
  { id: "/settings/network", file: "app/settings/network.tsx", params: [], kind: "screen" },
  { id: "/settings/network-advanced", file: "app/settings/network-advanced.tsx", params: [], kind: "screen" },
  { id: "/settings/notifications", file: "app/settings/notifications.tsx", params: [], kind: "screen" },
  { id: "/settings/opensubtitles", file: "app/settings/opensubtitles.tsx", params: [], kind: "screen" },
  { id: "/settings/power", file: "app/settings/power.tsx", params: [], kind: "screen" },
  { id: "/settings/saved-folders", file: "app/settings/saved-folders.tsx", params: [], kind: "screen" },
  { id: "/settings/scheduling", file: "app/settings/scheduling.tsx", params: [], kind: "screen" },
  { id: "/settings/search-providers", file: "app/settings/search-providers.tsx", params: [], kind: "screen" },
  { id: "/settings/speed", file: "app/settings/speed.tsx", params: [], kind: "screen" },
  { id: "/settings/storage", file: "app/settings/storage.tsx", params: [], kind: "screen" },
  { id: "/settings/subtitle-languages", file: "app/settings/subtitle-languages.tsx", params: [], kind: "screen" },
  { id: "/settings/subtitle-sources", file: "app/settings/subtitle-sources.tsx", params: [], kind: "screen" },
  { id: "/settings/subtitles", file: "app/settings/subtitles.tsx", params: [], kind: "screen" },
  { id: "/settings/tips", file: "app/settings/tips.tsx", params: [], kind: "screen" },
  { id: "/settings/updates", file: "app/settings/updates.tsx", params: [], kind: "screen" },
  { id: "/settings/video-sites", file: "app/settings/video-sites.tsx", params: [], kind: "screen" },
  { id: "/settings/video-sites-sign-in", file: "app/settings/video-sites-sign-in.tsx", params: [], kind: "screen" },
  { id: "/settings/watch", file: "app/settings/watch.tsx", params: [], kind: "screen" },
  { id: "/settings/whats-new", file: "app/settings/whats-new.tsx", params: [], kind: "screen" },
  { id: "/stats", file: "app/stats.tsx", params: [], kind: "screen" },
  { id: "/torrent/[id]", file: "app/torrent/[id].tsx", params: ["id"], kind: "screen" },
];
