/**
 * Copy for the browser's filter lists: Settings › Filter lists, and the list names the blocked page and notices use.
 * Kept apart from browserSettingsCopy.ts so its section keys (ads, privacy...) don't shadow the hub's.
 */
import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg, plural } from '../utils/i18n/messages.ts';
import { formatGroupedNumber } from '../utils/i18n/locale.ts';

/** Settings › Browser › Blocking › Filter lists. One plain line per list; the names are the lists' own. */
const filterListMessages = defineCopy('filterLists', {
  sections: { ads: 'Ads', privacy: 'Privacy', security: 'Security', fixes: 'Fixes', hosts: 'Hosts' },
  lists: {
    easylist: { name: 'EasyList', line: 'Ads on most websites.' },
    'ubo-filters': { name: 'uBlock Origin filters', line: 'More ads and pop-ups that EasyList misses.' },
    easyprivacy: { name: 'EasyPrivacy', line: 'Trackers that follow you from site to site.' },
    'ubo-privacy': { name: 'uBlock Origin privacy', line: 'More trackers, and tracking added to links.' },
    'ubo-badware': { name: 'uBlock Origin badware', line: 'Sites known for scams and malware.' },
    'ubo-unbreak': { name: 'uBlock Origin unbreak', line: 'Lets through what sites need to work.' },
    'ubo-quick-fixes': { name: 'uBlock Origin quick fixes', line: 'Fixes for sites the other lists break, often the same day.' },
    'anti-adblock': { name: 'Adblock Warning Removal List', line: 'Hides "turn off your ad blocker" warnings so sites let you read.' },
    'maglev-fixes': { name: 'Maglev fixes', line: 'Sign-in pop-ups and "open in app" banners other lists miss.' },
    'hagezi-pro': { name: 'HaGeZi Pro: trackers and telemetry', line: 'Tracking, telemetry and ad servers that DNS blockers catch.' },
    stevenblack: { name: 'StevenBlack hosts', line: 'A large list of ad and malware addresses.' },
  } as Record<string, { name: string; line: string }>,
  /** The groups of uBlock Origin's catalog, in its order after Maglev's own lists. */
  groups: {
    builtIn: 'Built in',
    ads: 'Ads',
    privacy: 'Privacy',
    malware: 'Malware',
    annoyances: 'Annoyances',
    multipurpose: 'Multipurpose',
    regions: 'Regions',
  },
  /** Regions: a closed row with the count; the codes under a list are its countries. */
  regions: {
    count: plural({ one: '{{count}} list', other: '{{count}} lists' }),
    on: msg<{ count: number }>('{{count}} on'),
    show: 'Show',
    hide: 'Hide',
    codes: (codes: string[]) => codes.join(' · '),
  },
  /** An address added before 1.4, shown under Hosts by its host name. */
  customLine: 'A list address you added.',
  notOnPhone: 'Not on your phone until you turn it on.',
  /** The line under the title. */
  status: {
    ready: plural({ one: '{{count}} list on.', other: '{{count}} lists on.' }),
    readyDaily: plural({
      one: '{{count}} list on. Updated daily on Wi-Fi.',
      other: '{{count}} lists on. Updated daily on Wi-Fi.',
    }),
    applying: 'Applying changes',
    applyingBody: "A page you open now waits until it's done.",
    updating: plural({ one: 'Checking {{count}} list for new versions', other: 'Checking {{count}} lists for new versions' }),
    updatingBody: 'Blocking keeps working meanwhile.',
    starting: 'Getting the lists ready.',
    /** No engine yet on a 2 GB phone: it comes into memory only with the browser. */
    loadsWithBrowser: 'The lists load when you first open the browser, to save memory.',
    /** A phone with no working WebView: there is no browser to block for. */
    noBrowser: "The browser can't open on this phone, so the lists aren't in use.",
  },
  /** A row's last line. */
  row: {
    updated: msg<{ when: string }>('Updated {{when}}'),
    downloading: 'Downloading…',
    rules: plural({ one: '{{count}} rule', other: '{{count}} rules' }),
    couldntUpdate: "Couldn't update",
    waiting: 'Not on your phone yet. Tap Update now to get it.',
    /** A first download that didn't work: the switch went back off (you tapped it) or stays on and tries again. */
    couldntDownload: "Couldn't download this list. Check your connection and try again.",
    couldntDownloadRetry: "Couldn't download this list yet. Maglev tries again with the next update.",
    unusable: "Couldn't use the file it sent. Turn it on to try again.",
    unusableRetry: "Couldn't use the file it sent. Maglev tries again with the next update.",
    /** Downloaded, but your phone couldn't load it with the other lists on; the switch went back off. */
    couldntLoad: "Your phone couldn't load this list. Turn it on to try again.",
  },
  updateNow: 'Update now',
  /** Under the button while a list that is on is waiting for its first download. */
  updateNowHint: 'Lists that are waiting are downloaded too.',
  updating: 'Updating',
  /** Update now's result line. Not stored; the "Updated" times are the answer when a list went live. */
  upToDate: 'Up to date',
  refused: msg<{ names: string }>("Didn't use the new version of {{names}}. Blocking still uses the copy on your phone."),
  failedTitle: plural({ one: "Couldn't update {{count}} list", other: "Couldn't update {{count}} lists" }),
  failedBody: msg<{ hosts: string }>("{{hosts}} didn't answer. Blocking still uses the copies on your phone."),
  failedBodyNoHost: 'A list host didn\'t answer. Blocking still uses the copies on your phone.',
  tryAgain: 'Try again',
  /** A rebuild after a switch failed or ran out of time: the switch went back. */
  couldntApply: msg<{ names: string }>("Couldn't apply that change to {{names}}."),
  addList: 'Add list address',
  addListSubtitle: 'A link to a hosts file.',
  addListInvalid: 'Use an address that starts with https.',
  removeTitle: 'Remove filter list?',
  removeAction: 'Remove',
  cancel: 'Cancel',
  removeNote: "To use this list again, you'll need to add its address.",
  remove: msg<{ name: string }>('Remove {{name}}'),
  credit: 'Lists come from the projects that make them: easylist.to, uBlock Origin and StevenBlack on GitHub.',
  /** Lists from uBlock Origin's catalog are not part of Maglev. */
  downloadedNote: 'A list you turn on is downloaded to your phone from its authors. The list of lists comes from uBlock Origin, at a version a day old or more.',
  fallbackName: 'a list you added',
} as const, [
  'lists.easylist.name',
  'lists.ubo-filters.name',
  'lists.easyprivacy.name',
  'lists.ubo-privacy.name',
  'lists.ubo-badware.name',
  'lists.ubo-unbreak.name',
  'lists.ubo-quick-fixes.name',
  'lists.anti-adblock.name',
  'lists.maglev-fixes.name',
  'lists.hagezi-pro.name',
  'lists.stevenblack.name',
]);

export const filterListsCopy = {
  ...filterListMessages,
  regions: {
    ...filterListMessages.regions,
    count: (n: number) => filterListMessages.regions.count(n),
    on: (n: number) => filterListMessages.regions.on({ count: n }),
  },
  status: {
    ...filterListMessages.status,
    ready: (n: number, auto: boolean) => auto ? filterListMessages.status.readyDaily(n) : filterListMessages.status.ready(n),
    updating: (n: number) => filterListMessages.status.updating(n),
  },
  row: {
    ...filterListMessages.row,
    updated: (when: string) => filterListMessages.row.updated({ when }),
    rules: (n: number) => {
      const rounded = Math.round(n);
      return filterListMessages.row.rules(rounded, { count: formatGroupedNumber(rounded) });
    },
  },
  refused: (names: string) => filterListMessages.refused({ names }),
  failedTitle: (n: number) => filterListMessages.failedTitle(n),
  failedBody: (hosts: string) => filterListMessages.failedBody({ hosts }),
  couldntApply: (names: string) => filterListMessages.couldntApply({ names }),
  remove: (name: string) => filterListMessages.remove({ name }),
};

/** The names of uBlock Origin's catalog lists (`ubo:<id>`), filled by utils/filters/catalogStore.ts. */
export const catalogNames = new Map<string, string>();

/** The plain name of a list id, for rows, notices and the blocked page. */
export function filterListName(id: string, url?: string | null): string {
  const known = filterListsCopy.lists[id];
  if (known) return known.name;
  const fromCatalog = catalogNames.get(id);
  if (fromCatalog) return fromCatalog.replace(/^(?:[a-z]{2,3}\s+)*[a-z]{2,3}:\s*/, '');
  if (url) {
    const m = /^https:\/\/([^/?#]+)/i.exec(url);
    if (m) return m[1];
  }
  return filterListsCopy.fallbackName;
}
