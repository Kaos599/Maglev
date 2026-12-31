#!/usr/bin/env node
// Settings search (Settings tab): every settings page has index entries, ids are unique, and
// searchSettings finds Wi-Fi and Appearance rows. Also checks the Settings tab wiring.
// Needs Node 22.18+ (imports the TypeScript index directly via type stripping).

process.removeAllListeners("warning");

const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const root = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const exists = (p) => fs.existsSync(path.join(root, p));

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ""}`);
  }
}

async function main() {
  console.log("Settings search");
  const indexPath = path.join(root, "utils/settingsIndex.ts");
  if (!exists("utils/settingsIndex.ts")) {
    check("utils/settingsIndex.ts exists", false);
    process.exit(1);
  }
  const { SETTINGS_INDEX, searchSettings, SYNONYM_GROUPS } = await import(pathToFileURL(indexPath).href);

  // Pages: every app/settings/*.tsx except redirects and host-parameterized detail screens must have at least one entry.
  const paramPages = new Set(["browser-blocked-popups-site", "browser-site-rules", "passwords-entry"]);
  // Pages with no setting of their own: the row that opens them is what a search finds, and it must lead there.
  const openedBy = { "passwords-saved": "passwords-saved", "passwords-add": "passwords-saved", "passwords-import": "passwords-import", "passwords-never": "passwords-never" };
  const settingsDir = path.join(root, "app/settings");
  const pages = fs
    .readdirSync(settingsDir)
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => f.replace(/\.tsx$/, ""));
  const redirects = pages.filter((p) =>
    /<Redirect\b/.test(read(`app/settings/${p}.tsx`)),
  );
  const indexedPages = new Set(SETTINGS_INDEX.map((e) => e.page));

  for (const e of SETTINGS_INDEX.filter((x) => !x.route)) {
    const file = `app/settings/${e.page}.tsx`;
    check(
      `entry "${e.id}" page file ${file} exists`,
      exists(file),
      exists(file) ? "" : "missing; updates.tsx may still be in progress",
    );
  }

  const ids = SETTINGS_INDEX.map((e) => e.id);
  check(
    "ids are unique",
    new Set(ids).size === ids.length,
    ids.filter((id, i) => ids.indexOf(id) !== i).join(", "),
  );

  for (const p of pages) {
    if (redirects.includes(p)) {
      check(`${p} is a redirect (no entries needed)`, true);
      continue;
    }
    if (paramPages.has(p)) {
      check(`${p} is a parameterized detail screen (indexed via parent)`, true);
      continue;
    }
    if (openedBy[p]) {
      const entry = SETTINGS_INDEX.find((e) => e.id === openedBy[p]);
      const opener = p === "passwords-add" ? "passwords-saved" : entry?.page;
      check(`page "${p}" opens from an indexed row`, !!entry && read(`app/settings/${opener}.tsx`).includes(p));
      continue;
    }
    check(`page "${p}" has at least one entry`, indexedPages.has(p));
  }

  const missingTitles = SETTINGS_INDEX.filter(entry =>
    !searchSettings(entry.title).slice(0, 3).some(result => result.id === entry.id));
  check('every visible title returns its own setting in the first three results', !missingTitles.length,
    missingTitles.map(entry => entry.id).join(', '));

  // Changed since v1.7: each query lands on the actual row that opens or contains the action.
  const { pickAnchor, rowKey, sectionKey } = await import(pathToFileURL(path.join(root, 'components/settings/settingsFocusMatch.ts')).href);
  const changed = [
    ['clear passwords', 'browser-clear-data', 'browser-privacy', 'Clear browsing data'],
    ['donation reminders', 'notifications-reminders', 'notifications', 'Reminders'],
    ['open reminder settings', 'notifications-reminders', 'notifications', 'Reminders'],
    ['update trackers', 'updates-sources', 'updates', 'Search sources and trackers'],
    ['default trackers', 'downloads-default-trackers', 'downloads', 'Default trackers'],
    ['built-in trackers', 'trackers-built-in', 'default-trackers', 'Use built-in trackers'],
    ['custom trackers', 'trackers-custom', 'default-trackers', 'Custom trackers'],
    ['import tracker list', 'trackers-import', 'default-trackers', 'Import from URL'],
    ['daily tracker refresh', 'trackers-daily', 'default-trackers', 'Refresh every 24 hours'],
    ['refresh trackers now', 'trackers-refresh', 'default-trackers', 'Refresh now'],
    ['update filters', 'updates-ad-list', 'updates', 'Filter lists'],
    ['seeding time', 'speed-share-for', 'speed', 'Share for at most'],
    ['seeding ratio', 'speed-upload-until-shared', 'speed', 'Share until I have uploaded this many times the size'],
    ['check filter lists now', 'updates-ad-list', 'updates', 'Filter lists'],
    ['check search sources and trackers now', 'updates-sources', 'updates', 'Search sources and trackers'],
    ['add password', 'passwords-saved', 'passwords', 'Saved passwords'],
    ['restore previous password', 'passwords-saved', 'passwords', 'Saved passwords'],
    ['undo the last import', 'passwords-undo', 'passwords', 'Undo the last import'],
    ['premiumize paste api key', 'debrid-premiumize', 'debrid', 'Premiumize'],
    ['check debrid copies', 'debrid-services', 'debrid', 'Debrid services'],
    ['found button corner', 'browser-files-button-place', 'browser-more', 'Found button place'],
    ['provider picker', 'search-provider-picker', 'search-providers', 'Search provider picker'],
    ['file directory', 'search-web', 'search-providers', 'Web sources'],
    ['search options', 'search-options', 'search-providers', 'Search options'],
    ['clear robot check passes', 'search-clear-checks', 'search-providers', 'Clear robot-check passes'],
    ['site cookies exception', 'browser-site-cookies', 'browser-site-list', 'Allow cookies from other sites'],
    ['restore backup downloads', 'backup-restore', 'backup', 'Restore from backup'],
    ['download alerts sound', 'notifications-finished', 'notifications', 'Finished-download alerts'],
  ];
  for (const [query, id, page, title] of changed) {
    const entry = SETTINGS_INDEX.find((e) => e.id === id);
    const results = searchSettings(query);
    check(`changed setting: ${query} finds ${id} in the top 3`, results.slice(0, 3).some((e) => e.id === id), results.slice(0, 3).map((e) => e.id).join(', '));
    check(`changed setting: ${id} targets the visible row`, !!entry && entry.page === page && entry.title === title && pickAnchor(entry, [rowKey(title)]) === rowKey(title));
  }
  for (const [id, phrases] of [
    ['search-provider-picker', ['youtube search', 'soundcloud search', 'bilibili', 'media search', 'classic search', 'switch providers', 'old search', 'disable picker', 'enable picker', 'show picker', 'hide picker', 'provider selector', 'provider toggle']],
    ['search-manage', ['search sources', 'new source', 'search providers', 'source management', 'torrent search']],
    ['search-lists', ['custom list', 'custom source list']],
    ['search-add-directory', ['public directory']],
    ['browser-hub-general', ['browser', 'browser settings']],
    ['browser-hub-start', ['browser home']],
    ['browser-hub-blocking', ['pop up blocker']],
    ['browser-passwords', ['browser password']],
    ['browser-site-list', ['site permissions', 'site controls']],
    ['browser-toolbar-position', ['bottom address bar']],
    ['browser-toolbar-shortcut', ['toolbar actions', 'home button']],
    ['browser-private-browsing', ['private tabs']],
    ['browser-block-lists', ['block lists', 'browser filter lists']],
    ['backup-hourly-backups', ['periodic backups', 'backup frequency']],
    ['downloads-parts', ['default parts', 'auto parts']],
    ['downloads-retry', ['retry interval']],
    ['backup-part-search', ['backup search sources']],
    ['backup-part-browser', ['backup browser settings']],
  ]) {
    for (const phrase of phrases) {
      const first = searchSettings(phrase)[0]?.id;
      check(phrase + ' opens ' + id, first === id, first ?? 'no matches');
    }
  }
  for (const query of ['ratio', 'ratio limit', 'sharing ratio', 'sharing ratio limit', 'ratio sharing', 'sharing ratios', 'seeding ratio limit']) {
    check(query + ' targets the ratio chips, never the duration chips', searchSettings(query)[0]?.id === 'speed-upload-until-shared');
  }
  for (const query of ['sharing time', 'sharing duration', 'seed time limit']) {
    check(query + ' targets the duration chips', searchSettings(query)[0]?.id === 'speed-share-for');
  }
  // Render the page with actual copy, service names and conditions. Collect the anchors of the
  // controls that mounted, so a target cannot prove itself by supplying its own title.
  {
    const ts = require('typescript');
    const js = ts.transpileModule(read('app/settings/debrid.tsx'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
    }).outputText;
    const copy = require('../constants/debridSettingsCopy.ts').debridSettingsCopy;
    const words = require('../utils/debridCopy.ts');
    const react = {
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
      useCallback: f => f, useMemo: f => f(), useState: x => [x, () => {}],
    };
    const names = new Proxy({}, { get: (_, name) => name });
    const pending = service => ({ id: `pending-${service}`, phase: 'cancelled', privateDiscovery: true, stillOnService: true, service });
    for (const enabled of [null, false, true]) for (const warning of [false, true]) {
      const jobs = warning ? [pending('torbox'), pending('premiumize')] : [{ ...pending('torbox'), stillOnService: false }];
      const modules = {
        react: { ...react, default: react }, 'react-native': { StyleSheet: { create: x => x }, Text: 'Text' },
        'expo-router': { Stack: { Screen: 'Screen' }, useFocusEffect() {} }, 'maglev-engine': {},
        EngineContext: { useEngineFact: pick => pick({ debridJobs: jobs }), useEngineActions: () => ({}) },
        SettingsContext: { useSettings: () => ({ settings: { debrid: { enabled }, network: {} } }) },
        ThemeContext: { useTheme: () => ({ colors: {} }) }, theme: { type: { size: {} }, spacing: {} },
        debridSettingsCopy: { debridSettingsCopy: copy }, ui: names, SettingsParts: names, DebridAccountSheet: names,
        debridCopy: words, debridAccounts: { DEBRID_SERVICES: Object.keys(words.DEBRID_NAMES), useDebridAccounts: () => ({ accounts: [] }) },
        DebridChoice: names, debridAdd: require('../utils/debridAdd.ts'), settingsFocus: { rowKey, sectionKey, FocusAnchor: 'FocusAnchor' },
      };
      const out = {};
      new Function('require', 'exports', js)(id => modules[id] ?? modules[id.split('/').pop()], out);
      const anchors = new Map();
      const walk = node => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (!node || !node.props) return;
        const key = node.type === 'ListRow' ? rowKey(node.props.title)
          : node.type === 'SectionHeader' ? sectionKey(node.props.title) : node.props.anchorKey;
        if (key) {
          check('one anchor for ' + key, !anchors.has(key));
          anchors.set(key, JSON.stringify(node));
        }
        walk(node.children);
      };
      walk(out.default());
      const target = query => anchors.get(pickAnchor(searchSettings(query)[0], [...anchors.keys()])) ?? '';
      check('Premiumize has a reachable target with enabled=' + enabled,
        searchSettings('premiumize paste api key')[0]?.id === 'debrid-premiumize'
        && target('premiumize paste api key').includes(enabled ? 'Premiumize' : copy.useDebridTitle)
        && anchors.has(rowKey('Premiumize')) === !!enabled);
      for (const query of ['check debrid copies', 'debrid copies', 'private copies', 'copies left on service']) {
        const text = target(query);
        check(query + ' never suggests switching Debrid on to check copies',
          !searchSettings(query).some(entry => entry.id === 'debrid-use'));
        check(query + ' targets the current warnings or page explanation', !text.includes('Toggle') &&
          (warning ? ['torbox', 'premiumize'].every(service => text.includes(words.debridDetailCopy.checkCopies(service))) : text.includes(copy.intro)));
      }
    }
  }
  for (const q of ['save data', 'save mobile data']) {
    check(q + ' prioritizes Wi-Fi only', searchSettings(q)[0]?.id === 'network-wifi-only');
  }
  for (const q of ['donation', 'donations', 'donate']) {
    check(q + ' prioritizes support', searchSettings(q)[0]?.id === 'about-support-maglev');
  }
  for (const query of ['sharing duration', 'share duration', 'seeding duration', 'seed duration', 'duration']) {
    check(query + ' prioritizes the sharing duration control', searchSettings(query)[0]?.id === 'speed-share-for');
  }
  check('donation reminders prioritizes Reminders', searchSettings('donation reminders')[0]?.id === 'notifications-reminders');
  check('manual filter update is first', searchSettings('update filters')[0]?.id === 'updates-ad-list');
  check('seeding time and ratio identify the right limit first', searchSettings('seeding time')[0]?.id === 'speed-share-for' && searchSettings('seeding ratio')[0]?.id === 'speed-upload-until-shared');
  check('stop using my data finds the Wi-Fi only switch', searchSettings('stop using my data').slice(0, 3).some((e) => e.id === 'network-wifi-only'));
  check('manual tracker update outranks automatic checks', searchSettings('update trackers')[0]?.id === 'updates-sources');
  check('password undo falls back to its section when the conditional row is absent', pickAnchor(SETTINGS_INDEX.find((e) => e.id === 'passwords-undo') ?? { title: '' }, [sectionKey('Saved in Maglev')]) === sectionKey('Saved in Maglev'));
  check('nested password and reminder targets exist on their actual pages', read('app/settings/browser-privacy.tsx').includes('title="Clear browsing data"') && read('components/browser/ClearHistorySheet.tsx').includes('data.passwords') && read('app/settings/notifications.tsx').includes('title={remindersCopy.settingsTitle}') && read('constants/copy.ts').includes("settingsTitle: 'Reminders'"));

  for (const q of ['reminders', 'news', 'reddit', 'star', 'sponsor', 'tips', 'release notes']) {
    check(q + ' finds the Reminders switch', searchSettings(q).some(e => e.page === 'notifications' && e.title === 'Reminders'));
  }
  const ids1 = searchSettings("wifi").map((e) => e.id);
  const ids2 = searchSettings("Wi-Fi").map((e) => e.id);
  const ids3 = searchSettings("wi fi").map((e) => e.id);
  check(
    "'wifi' and 'Wi-Fi' return the same ids",
    JSON.stringify(ids1) === JSON.stringify(ids2),
    `${ids1} vs ${ids2}`,
  );
  check(
    "'wi fi' returns the same ids",
    JSON.stringify(ids1) === JSON.stringify(ids3),
  );
  check(
    "'wifi' returns at least 2 results",
    ids1.length >= 2,
    `got ${ids1.length}`,
  );

  const dark = searchSettings("dark");
  check(
    "'dark' finds the Appearance mode entry",
    dark.some((e) => e.page === "interface" && /mode/i.test(e.title)),
    dark.map((e) => e.title).join(", "),
  );

  check("'' returns []", searchSettings("").length === 0);
  check("'   ' returns []", searchSettings("   ").length === 0);
  check("'zzzz' returns []", searchSettings("zzzz").length === 0);
  check("results are capped at 30", searchSettings("e").length <= 30);
  const redirectToggle = searchSettings("Block automatic redirects")[0];
  check(
    "the exact redirect switch label opens the site manager",
    redirectToggle?.title === "Block automatic redirects" && redirectToggle.page === "browser-site-list",
    redirectToggle ? redirectToggle.title + " / " + redirectToggle.page : "no result",
  );

  // Words need not sit side by side (review finding, 0.25).
  check(
    "'mobile wifi' finds a setting",
    searchSettings("mobile wifi").length >= 1,
  );
  check(
    "'pause battery' finds a setting",
    searchSettings("pause battery").length >= 1,
  );
  check("'wi fi' still finds Wi-Fi rows", searchSettings("wi fi").length >= 2);
  check("'dark zzzz' finds nothing", searchSettings("dark zzzz").length === 0);

  // Stop words: filler words are dropped before matching; an all-filler query falls back to its words.
  const top = (q, n = 1) =>
    searchSettings(q)
      .slice(0, n)
      .map((e) => e.id);
  check(
    "stop words: 'make it dark' finds Mode (second to Dark pages, whose title says dark)",
    top("make it dark", 2).includes("appearance-mode"),
    top("make it dark").join(","),
  );
  check(
    "stop words: 'stop when battery low' finds Pause below",
    top("stop when battery low")[0] === "power-pause-below",
    top("stop when battery low").join(","),
  );
  check(
    "stop words: 'how many downloads at once' finds Active downloads",
    top("how many downloads at once")[0] === "speed-active-downloads",
    top("how many downloads at once").join(","),
  );
  check(
    "stop words: 'download over wifi only' finds Wi-Fi only",
    top("download over wifi only")[0] === "network-wifi-only",
    top("download over wifi only").join(","),
  );
  check(
    "stop words: 'stop using my data' finds a data setting",
    searchSettings("stop using my data").length >= 1,
  );
  check(
    "stop words: all-filler query 'on' still returns results",
    searchSettings("on").length > 0,
  );
  check(
    "stop words: all-filler query 'the' does not throw",
    Array.isArray(searchSettings("the")),
  );

  // Short words: 1-2 letter words are ignored for word matching unless they are the whole query.
  check(
    "short words: 'dark xq' still finds Mode (second to Dark pages, whose title says dark)",
    top("dark xq", 2).includes("appearance-mode"),
    top("dark xq").join(","),
  );
  check(
    "short words: 'xq zzzz' finds nothing",
    searchSettings("xq zzzz").length === 0,
  );
  check(
    "short words: 'ai' alone finds Assistant",
    searchSettings("ai").some((e) => e.id === "assistant-enable"),
  );
  check(
    "short words: 'ai chat' finds Assistant first",
    top("ai chat")[0] === "assistant-enable",
    top("ai chat").join(","),
  );
  check(
    "short words: 'wi fi' joined form finds Wi-Fi only first",
    top("wi fi")[0] === "network-wifi-only",
    top("wi fi").join(","),
  );
  check(
    "short words: 'share on 4g' finds Share on mobile data",
    top("share on 4g")[0] === "network-share-mobile",
    top("share on 4g").join(","),
  );
  check(
    "short words: 'ads' finds Ad blocking in top 3, and no Downloads row (3 letters match word starts only)",
    top("ads", 3).includes("browser-ad-blocking") &&
      !searchSettings("ads").some((e) => e.id === "speed-active-downloads"),
    top("ads", 3).join(","),
  );
  check(
    "short words: 'wif' finds Wi-Fi (3 letters match word starts)",
    top("wif", 3).includes("network-wifi-only"),
    top("wif", 3).join(","),
  );

  // Typos: 4+ letter words match one edit away; 3-letter words match by one deletion.
  check(
    "typo: 'bandwith' finds Download limit in top 3",
    top("bandwith", 3).includes("speed-download-limit"),
    top("bandwith", 3).join(","),
  );
  check(
    "typo: 'notifs' finds finished-download alerts",
    top("notifs", 3).includes("notifications-finished"),
    top("notifs", 3).join(","),
  );
  check(
    "typo: 'wfi' finds Wi-Fi only in top 3",
    top("wfi", 3).includes("network-wifi-only"),
    top("wfi", 3).join(","),
  );
  check(
    "typo: 'wfi' does not match a 3-letter word one edit away",
    searchSettings("wfi", [
      { id: "x", title: "Wsi", page: "p", pageTitle: "P", keywords: [] },
    ]).length === 0,
  );
  const typoIndex = [
    {
      id: "typo",
      title: "Zebra",
      page: "p",
      pageTitle: "P",
      keywords: ["wifo"],
    },
    {
      id: "exact",
      title: "Other",
      page: "p",
      pageTitle: "P",
      keywords: ["wifi"],
    },
  ];
  check(
    "typo: exact keyword ranks above typo match",
    searchSettings("wifi", typoIndex)[0].id === "exact",
  );
  check(
    "typo: 4-letter word with one substitution matches",
    searchSettings("nafe", [
      { id: "x", title: "Name", page: "p", pageTitle: "P", keywords: [] },
    ]).length === 1,
  );
  check(
    "typo: transposed letters match (adjacent swap)",
    searchSettings("nmae", [
      { id: "x", title: "Name", page: "p", pageTitle: "P", keywords: [] },
    ]).length === 1,
  );
  check(
    "typo: two edits do not match",
    searchSettings("nxxe", [
      { id: "x", title: "Name", page: "p", pageTitle: "P", keywords: [] },
    ]).length === 0,
  );

  // Ranking: more query words in the title first, then title-start > title-contains > keyword > section/page.
  const rankIndex = [
    {
      id: "kw",
      title: "Alpha",
      page: "p",
      pageTitle: "P",
      keywords: ["wifi", "network"],
    },
    {
      id: "title2",
      title: "Network wifi",
      page: "p",
      pageTitle: "P",
      keywords: [],
    },
  ];
  check(
    "rank: entry with two title hits beats entry with keyword hits",
    searchSettings("wifi network", rankIndex)[0].id === "title2",
  );
  const tierIndex = [
    { id: "place", title: "Zed", page: "p", pageTitle: "Speed", keywords: [] },
    { id: "kw", title: "Zed", page: "p", pageTitle: "P", keywords: ["speed"] },
    {
      id: "contains",
      title: "The speed",
      page: "p",
      pageTitle: "P",
      keywords: [],
    },
    {
      id: "start",
      title: "Speed limit",
      page: "p",
      pageTitle: "P",
      keywords: [],
    },
  ];
  check(
    "rank: title start > title contains > keyword > section/page",
    JSON.stringify(searchSettings("speed", tierIndex).map((e) => e.id)) ===
      JSON.stringify(["start", "contains", "kw", "place"]),
    searchSettings("speed", tierIndex)
      .map((e) => e.id)
      .join(","),
  );
  check(
    "rank: 'clear history' puts the shorter exact title first",
    top("clear history")[0] === "browser-clear-history",
    top("clear history", 2).join(","),
  );
  check(
    "rank: 'upload speed' puts Upload limit first",
    top("upload speed")[0] === "speed-upload-limit",
    top("upload speed", 2).join(","),
  );
  check(
    "rank: 'limit speed' puts a speed limit row first",
    ["speed-download-limit", "speed-upload-limit"].includes(
      top("limit speed")[0],
    ),
    top("limit speed", 2).join(","),
  );

  // Synonyms from the search eval (keywords must be plausible for the setting).
  check(
    "synonym: 'sd card' finds the download folder",
    top("sd card", 2).includes("storage-folder"),
    top("sd card", 2).join(","),
  );
  check(
    "synonym: 'port forwarding' finds UPnP",
    top("port forwarding", 3).includes("network-upnp"),
    top("port forwarding", 3).join(","),
  );
  check(
    "synonym: 'start on boot' finds resume after restart",
    top("start on boot", 3).includes("downloads-resume-restart"),
    top("start on boot", 3).join(","),
  );
  check(
    "synonym: 'porn sites' finds adult sources",
    top("porn sites", 3).includes("search-adult"),
    top("porn sites", 3).join(","),
  );
  check(
    "synonym: 'only at night' finds night downloads",
    top("only at night")[0] === "scheduling-night",
    top("only at night").join(","),
  );
  check(
    "synonym: 'notify me when done' finds finished alerts",
    top("notify me when done", 3).includes("notifications-finished"),
    top("notify me when done", 3).join(","),
  );
  check(
    "synonym: 'change font' finds Font",
    top("change font")[0] === "appearance-font",
    top("change font").join(","),
  );
  check(
    "synonym: 'stop using data' finds Wi-Fi only or Share on mobile data",
    top("stop using data", 3).some((id) =>
      ["network-wifi-only", "network-share-mobile"].includes(id),
    ),
    top("stop using data", 3).join(","),
  );
  check(
    "negative: 'keep screen on' finds nothing",
    searchSettings("keep screen on").length === 0,
  );
  check(
    "negative: 'bitcoin wallet' finds nothing",
    searchSettings("bitcoin wallet").length === 0,
  );
  check(
    "'App version' entry is not on About (it is a footer there)",
    !SETTINGS_INDEX.some(
      (e) => e.page === "about" && e.title === "App version",
    ),
  );
  const ssid = searchSettings("wifi");
  check(
    "'wifi' top result is a Wi-Fi row on the network page",
    ssid[0] && ssid[0].page === "network",
    ssid[0] && ssid[0].title,
  );

  const settingsTab = read("app/(tabs)/settings.tsx");
  check(
    "settings.tsx has no persistentScrollbar",
    !settingsTab.includes("persistentScrollbar"),
  );
  check(
    "settings.tsx contains 'Search sources'",
    settingsTab.includes("Search sources"),
  );
  check(
    "settings.tsx routes to 'updates'",
    /route:\s*'updates'/.test(settingsTab),
  );
  check(
    'settings.tsx sets keyboardShouldPersistTaps="handled"',
    settingsTab.includes('keyboardShouldPersistTaps="handled"'),
  );

  // Generalisation rules (0.25 wave): soft AND, light stemming, synonym groups, typo range, new rows.
  check(
    "soft AND: 3 words, 2 match: 'plugged charging zzzz' finds Charging only",
    top("plugged charging zzzz")[0] === "power-charging-only",
    top("plugged charging zzzz").join(","),
  );
  check(
    "soft AND: 2 words need both: 'plugged zzzz' finds nothing",
    searchSettings("plugged zzzz").length === 0,
  );
  check(
    "soft AND: 3 meaningful words need 2 matches ('mobile zzzz qqqq' finds nothing)",
    searchSettings("mobile zzzz qqqq").length === 0,
  );
  check(
    "single word must match: 'plugged' alone finds Charging only",
    top("plugged")[0] === "power-charging-only",
  );
  check(
    "stem: 'opening' finds Open Feeds",
    top("opening", 3).includes("feeds-open"),
    top("opening", 3).join(","),
  );
  check(
    "stem: 'websites' finds a Browser setting in top 3",
    top("websites", 3).some((id) => id.startsWith("browser-")),
    top("websites", 3).join(","),
  );
  check(
    "typo: 'baterry' (two edits, 7 letters) finds Charging only in top 3",
    top("baterry", 3).includes("power-charging-only"),
    top("baterry", 3).join(","),
  );
  check(
    "typo: fuzzy does not match a section or page name",
    searchSettings("speeeding", [
      { id: "x", title: "Zed", page: "p", pageTitle: "P", section: "Speeding", keywords: [] },
    ]).length === 0,
  );
  check(
    "synonym: 'cellular' finds Share on mobile data in top 3",
    top("cellular", 3).includes("network-share-mobile"),
    top("cellular", 3).join(","),
  );
  check(
    "synonym: 'bigger' finds Text size in top 3",
    top("bigger", 3).includes("browser-text-size"),
    top("bigger", 3).join(","),
  );
  check(
    "synonym: 'hot' finds a power setting in top 3",
    top("hot", 3).some((id) => id.startsWith("power-")),
    top("hot", 3).join(","),
  );
  check(
    "synonym: 'violet' finds Accent",
    top("violet")[0] === "appearance-accent",
    top("violet").join(","),
  );
  check(
    "synonym table: exported, 1 to 25 groups",
    Array.isArray(SYNONYM_GROUPS) &&
      SYNONYM_GROUPS.length >= 1 &&
      SYNONYM_GROUPS.length <= 25,
  );
  const accentEntry = SETTINGS_INDEX.find((e) => e.id === "appearance-accent");
  check(
    "accent entry lists violet, blue, amber, mint",
    ["violet", "blue", "amber", "mint"].every((k) =>
      accentEntry?.keywords.includes(k),
    ),
  );
  for (const t of [
    "Hide from gallery",
    "Ask about copied links",
    "Parts per download",
    "Video stream parts at once",
    "Retry failed downloads",
    "Retry with no limit",
    "Read the license",
    "Built with",
    "Open-source license",
    "Release notes",
    "Source code on GitHub",
  ]) {
    check(`index has "${t}"`, SETTINGS_INDEX.some((e) => e.title === t));
  }

  // Rows added with swipe, file icons, tab swipe and stats backup are searchable.
  for (const [q, id] of [
    ["swipe", "appearance-swipe-actions"],
    ["swipe to remove a download", "appearance-swipe-actions"],
    ["file icon", "appearance-file-icons"],
    ["file type icons", "appearance-file-icons"],
    ["tab names", "appearance-tab-names"],
    ["hide labels", "appearance-tab-names"],
    ["icons only", "appearance-tab-names"],
    ["bottom bar", "appearance-tab-names"],
    ["smaller navigation bar", "appearance-tab-names"],
    ["backup stats", "backup-include-stats"],
    ["export statistics", "backup-include-stats"],
  ]) {
    check(
      `search: '${q}' finds ${id} in top 3`,
      top(q, 3).includes(id),
      top(q, 3).join(","),
    );
  }

  // The 1.3 audit: queries that used to land on the wrong row or on nothing, each with the row that must come first.
  for (const [q, id] of [
    ["update", "updates-check"],
    ["incognito", "browser-private-browsing"],
    ["sign out", "video-sites-sign-in"],
    ["log out", "video-sites-sign-in"],
    ["background", "notifications-progress"],
    ["stop seeding", "speed-stop-when-done"],
    ["stop uploading", "speed-share-for"],
    ["language app", "subtitles-languages"],
    ["sound quality", "video-sites-audio-quality"],
    ["audio quality", "video-sites-audio-quality"],
    ["mp3", "video-sites-audio-format"],
    ["format", "video-sites-audio-format"],
    ["stats", "stats-open"],
    ["forget stats", "stats-forget"],
    ["year in review", "stats-year-ticket"],
    ["clear cookies", "browser-clear-data"],
    ["cookies", "browser-block-cookies"],
    ["change link", "tips-open"],
    ["expired link", "tips-open"],
    ["sort downloads", "storage-sort-by-type"],
    ["organise files", "storage-sort-by-type"],
    ["best quality", "video-sites-quality"],
    ["ask each time", "video-sites-quality"],
    ["always ask", "video-sites-quality"],
    ["preferred quality", "video-sites-quality"],
    ["vibrate", "appearance-vibration"],
    ["vibration", "appearance-vibration"],
    ["notification vibration", "notifications-finished"],
    ["auto retry", "downloads-retry"],
    ["folder", "storage-folder"],
    ["where do downloads go", "storage-folder"],
    ["sign in", "video-sites-sign-in"],
    ["how many at once", "speed-active-downloads"],
    ["port", "network-port"],
    ["cookies.txt", "video-sites-sign-in-other"],
    ["download saves", "video-sites-type"],
    ["site choices", "browser-keep-private-site-choices"],
    ["video site reader", "video-sites-helper"],
    ["yt-dlp", "video-sites-helper"],
    ["youtube not working", "video-sites-keep-working"],
    ["block listed ips", "network-ip-blocklist"],
    ["clear site checks", "search-clear-checks"],
    ["source refuses maglev", "search-clear-checks"],
    ["stop waiting for peers", "speed-peer-timeout"],
  ]) {
    check(`audit: '${q}' finds ${id} first`, top(q, 1)[0] === id, top(q, 3).join(","));
  }
  // Someone who saves music looks a setting up by the site's name. Save as is left out: a music link starts on Audio
  // whatever it says.
  for (const site of ["SoundCloud", "Bandcamp", "Mixcloud", "Audiomack"]) {
    const found = searchSettings(site).map((x) => x.id);
    const wanted = ["video-sites-page", "video-sites-audio-quality", "video-sites-audio-format", "video-sites-playlist-folders"];
    check(
      `music sites: '${site}' finds the Video sites page, Audio quality, Audio format and the playlist folder`,
      wanted.every((id) => found.includes(id)),
      found.join(",") || "nothing",
    );
  }
  const typo = searchSettings("downlaod")[0];
  check("audit: 'downlaod' finds a row with download in its title", !!typo && /download/i.test(typo.title), typo && typo.title);
  // Two words, one of them weak: the other word alone qualifies; two strong words still both need to match.
  check("audit: 'dark zzzz' still finds nothing", searchSettings("dark zzzz").length === 0);

  // Moved, renamed and merged rows: the index points at the page that shows them, under the visible label.
  for (const [id, page, title] of [
    ["video-sites-keep-working", "video-sites", "Update automatically"],
    ["video-sites-update-mobile", "video-sites", "Update on mobile data"],
    ["video-sites-helper", "video-sites", "Video reader"],
    ["video-sites-type", "video-sites", "Save as"],
    ["browser-hide-small", "browser-more", "Hide small files in Found"],
    ["browser-https-first", "browser-more", "Use https when possible"],
    ["browser-keep-private-site-choices", "browser-privacy", "Keep pop-up and ad choices from private tabs"],
  ]) {
    const entry = SETTINGS_INDEX.find((x) => x.id === id);
    check(`entry ${id} is "${title}" on ${page}`, !!entry && entry.page === page && entry.title === title, entry && `${entry.page} / ${entry.title}`);
  }
  check("the Browser hub entries for the removed pages are gone", !SETTINGS_INDEX.some((x) => x.id === "browser-hub-media" || x.id === "browser-hub-advanced"));
  check("the removed browser pages have no file", !exists("app/settings/browser-media.tsx") && !exists("app/settings/browser-advanced.tsx") && exists("app/settings/browser-more.tsx"));
  check(
    "Private browsing: the site-choices row sits right under it and is greyed out while it is off",
    /historyCopy\.settings\.private\}[\s\S]{0,400}historyCopy\.settings\.keepSiteChoices\}[\s\S]{0,300}disabled=\{!prefs\.privateBrowsing\}/.test(read("app/settings/browser-privacy.tsx")),
  );
  const home = read("app/(tabs)/settings.tsx");
  check("Settings home: Browser has its own icon and sits outside Network and power", /icon: 'browser', title: 'Browser'/.test(home) && !/networkRows[\s\S]{0,400}title: 'Browser'/.test(home));

  if (failed > 0) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log("\nall checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
