#!/usr/bin/env node
/**
 * Parity between the Compose Feeds tab (ui/screens/feeds, ui/data/FeedsState.kt,
 * ui/data/FeedsStore.kt, ui/data/FeedFetcher.kt) and the React Native original
 * (app/(tabs)/feeds.tsx and the shared parts it reads: components/feeds/FeedItemRow.tsx,
 * NewFeedSheet.tsx, components/search/MobileDataSheet.tsx, SkeletonRows.tsx, Notice.tsx,
 * utils/feeds.ts, utils/feedsBadge.ts, utils/addChecks.ts, utils/addErrorNotice.ts,
 * constants/format.ts and constants/copy.ts).
 *
 * It checks the copy string by string, the order of the sections, the states the screen shows,
 * the accessibility contract (roles, labels, live regions, 44 dp targets), one source of truth
 * (the three kv keys the RN screen owns, one store, one parser, no hex outside the theme) and
 * the wiring.
 *
 * This is a source-level contract: it never renders Compose. The pure decisions are executed by
 * FeedsLogicTest, FeedsStateTest, FeedsStoreTest and FeedParserTest, and the composables are
 * compiled against the real Compose jars when the Gradle cache has them
 * (scripts/test-compose-feeds-jvm.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/feeds';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

/** Whether every bracket, brace and paren closes, outside strings and comments. */
function balanced(src) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      if (src.startsWith('"""', i)) {
        const end = src.indexOf('"""', i + 3);
        if (end < 0) return false;
        i = end + 2;
      } else {
        for (i++; i < src.length && src[i] !== '"'; i++) if (src[i] === '\\') i++;
      }
    } else if (c === "'") {
      for (i++; i < src.length && src[i] !== "'"; i++) if (src[i] === '\\') i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 1;
    } else if ('([{'.includes(c)) {
      stack.push(c);
    } else if (')]}'.includes(c)) {
      if (stack.pop() !== pairs[c]) return false;
    }
  }
  return stack.length === 0;
}

const rnScreen = read('app/(tabs)/feeds.tsx');
const rnRow = read('components/feeds/FeedItemRow.tsx');
const rnNewFeed = read('components/feeds/NewFeedSheet.tsx');
const rnMobile = read('components/search/MobileDataSheet.tsx');
const rnSkeleton = read('components/search/SkeletonRows.tsx');
const rnNotice = read('components/search/Notice.tsx');
const rnFeeds = read('utils/feeds.ts');
const rnBadge = read('utils/feedsBadge.ts');
const rnAddChecks = read('utils/addChecks.ts');
const rnAddError = read('utils/addErrorNotice.ts');
const rnFormat = read('constants/format.ts');
const rnCopy = read('constants/copy.ts');
const rnGuarded = read('utils/guardedFetch.ts');
const rnAll = [rnScreen, rnRow, rnNewFeed, rnMobile, rnSkeleton, rnNotice, rnFeeds, rnBadge, rnAddChecks, rnAddError, rnFormat, rnCopy, rnGuarded].join('\n');

const ktCopy = read(`${SCREEN}/FeedsCopy.kt`);
const ktLogic = read(`${SCREEN}/FeedsLogic.kt`);
const ktScreen = read(`${SCREEN}/FeedsScreen.kt`);
const ktRow = read(`${SCREEN}/FeedItemRow.kt`);
const ktSheets = read(`${SCREEN}/FeedsSheets.kt`);
const ktState = read(`${DATA}/FeedsState.kt`);
const ktStore = read(`${DATA}/FeedsStore.kt`);
const ktFetcher = read(`${DATA}/FeedFetcher.kt`);
const ktComposeData = read(`${DATA}/ComposeData.kt`);
const ktScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
const ktAll = [ktCopy, ktLogic, ktScreen, ktRow, ktSheets, ktState, ktStore, ktFetcher].join('\n');

// --- copy -------------------------------------------------------------------------------------
console.log('Copy: the same words');
const inventory = [
  'Feeds', 'New feed', 'Mark all seen', 'Auto-download rules', 'All', 'Feed', 'Remove feed', 'Cancel',
  'New', 'No torrent link', 'https://example.com/feed.xml', 'Feed address', 'Add feed', 'Checking',
  'Enter a web address that starts with http:// or https://.', 'You already follow this feed.',
  'Could not load this feed.', 'Loading', 'Retry',
  'No feeds yet', 'Follow a feed to see new releases here.', 'Nothing new yet', 'Pull down to check for new releases.',
  'Added to Transfers', 'View', 'Add on mobile data?', 'Add anyway', 'This waits for Wi-Fi.',
  'Already in your list', 'That link is not a valid torrent', 'The downloader stopped',
  "It couldn't be started again.", 'Could not add the torrent', 'Try again in a moment.', 'Start the downloader',
  'Torrents you already added stay in your list.', 'Paste the address of an RSS or Atom feed.',
  'The feed is too large to read.', 'This address is not an RSS or Atom feed.', 'The feed took too long to respond.',
  'Could not reach the feed. Check your connection.',
  'That link sent Maglev to a device on your own network or to this phone, so it was not followed.',
];
const missingRn = inventory.filter((s) => !rnAll.includes(s));
const missingKt = inventory.filter((s) => !ktAll.includes(s));
check(
  `every string is in both sources (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
  missingRn.length === 0 && missingKt.length === 0,
);

// The strings built around a value: one RN fragment, then the Kotlin fragments that must carry it.
const shaped = [
  ["summary singular", "'feed' : 'feeds'", ['if (feedCount == 1) "feed" else "feeds"']],
  ["summary count", ' · ${newCount} new', [' · $newCount new']],
  ["feed load failed", "Couldn't load ${toName(name)}", ['FeedsCopy.loadFailed(feed.name)', "Couldn't load $name"]],
  ["remove title", "`Remove ${removing?.name ?? 'feed'}?`", ['FeedsCopy.removeTitle(feed?.name ?: "feed")', 'Remove $name?']],
  ["add label", '`Add ${title}`', ['FeedsCopy.addLabel(item.title)', 'Add $title']],
  ["added label", '`${title}, added`', ['FeedsCopy.addedLabel(item.title)', '$title, added']],
  ["no source label", '`${title}, no torrent link`', ['FeedsCopy.noSourceLabel(item.title)', '$title, no torrent link']],
  ["mobile line", 'This is ${sizeLabel(sizeBytes, exact)}.', ['FeedsCopy.onMobileData(formatBytes(sizeBytes))', "You're on mobile data. This is $size."]],
  ["mobile body", '`${note} Add anyway?`', ['FeedsCopy.mobileBody(it.note)', '$note Add anyway?']],
  ["server answered", 'The feed server answered ${res.status}.', ['$SERVER_ANSWERED $code.']],
];
for (const [name, rnNeedle, ktNeedles] of shaped) {
  check(`${name} is in both`, rnAll.includes(rnNeedle) && ktNeedles.every((n) => ktAll.includes(n)), `RN ${rnNeedle} / KT ${ktNeedles.join(' , ')}`);
}

// --- layout -------------------------------------------------------------------------------------
console.log('Layout: the same sections, in the RN order');
const order = (src, markers) => {
  const at = markers.map((m) => src.indexOf(m));
  return at.every((i) => i >= 0) && at.every((v, i) => i === 0 || v > at[i - 1]);
};
const rnOrder = ['<Screen title="Feeds"', '<View style={styles.sub}>', '<View style={styles.autoRow}>', 'chipScroll', '<View style={styles.feedBar}>', '<RefreshTrain'];
const ktOrder = ['FeedsHeader()', 'EmptyBlock(', 'FeedsSummary(', 'FeedsActions(', 'FeedChips(', 'FeedBar(', 'FeedsList(', 'NewFeedSheet(', 'RemoveFeedSheet(', 'MobileDataSheet('];
check('the RN screen has its sections in order', order(rnScreen, rnOrder));
check('the RN sheets are in both branches', (rnScreen.match(/\{sheet\}/g) || []).length === 2);
check('the Compose screen has the same sections in order', order(ktScreen, ktOrder));
check('the empty list comes before the list branch', ktScreen.indexOf('if (feeds.isEmpty())') < ktScreen.indexOf('FeedsSummary('));
check('the chips are All first, then each feed', /Chip\(FeedsCopy\.all[\s\S]{0,200}for \(feed in feeds\)[\s\S]{0,120}Chip\(feed\.name/.test(ktScreen));
check('the header is the screen title', /FeedsCopy\.title/.test(ktScreen) && /<Screen title="Feeds"/.test(rnScreen));

// --- states --------------------------------------------------------------------------------------
console.log('States: loading, empty, error, list');
check('the RN shows skeletons while any visible feed loads', /loadingAny \? \(\s*<SkeletonRows/.test(rnScreen));
check('the Compose screen shows skeletons the same way', /loadingAny -> SkeletonRows\(\)/.test(ktScreen));
check('the RN refuses the nothing-new block while a feed errored', /errored\.length > 0 \? undefined :/.test(rnScreen));
check('the Compose screen does too', /errored\.isNotEmpty\(\) -> Unit/.test(ktScreen));
check('the RN has the no-feeds empty state with two actions', /empty\.feeds\.none\.title[\s\S]{0,400}Auto-download rules/.test(rnScreen));
check('the Compose empty state has the same two actions', /FeedsCopy\.noneTitle[\s\S]{0,300}EmptyBlockAction\(FeedsCopy\.newFeed[\s\S]{0,300}EmptyBlockAction\(FeedsCopy\.autoRules/.test(ktScreen));
check('a failed feed keeps its items and shows the reason', /FeedState\(FeedStatus\.ERROR, previous, result\.message\)/.test(ktStore));
check('the error banner has a Retry beside it', /actionLabel = FeedsCopy\.retry[\s\S]{0,80}actionBeside = true/.test(ktScreen));
check('one row per item, keyed by feed and id', /items\(items, key = \{ "\$\{it\.feedId\}:\$\{it\.id\}" \}\)/.test(ktScreen));

// --- accessibility -------------------------------------------------------------------------------
console.log('Accessibility: roles, labels and states');
check('the chips are a radio group named Feed', /accessibilityRole="radiogroup"[\s\S]{0,200}accessibilityLabel="Feed"/.test(rnScreen) && /selectableGroup\(\)[\s\S]{0,200}contentDescription = FeedsCopy\.chipsLabel/.test(ktScreen));
check('each chip is a radio', /role="radio"/.test(rnScreen) && /role = ChipRole\.Radio/.test(ktScreen) && /ChipRole\.Radio -> Role\.RadioButton/.test(read(`${KIT}/Chip.kt`)));
check('the summary line is announced politely', /accessibilityLiveRegion="polite"/.test(rnScreen) && /liveRegion = LiveRegionMode\.Polite/.test(ktScreen));
check('the title is a heading', /accessibilityRole="header"/.test(read('components/ui/Screen.tsx')) && /semantics \{ heading\(\) \}/.test(ktScreen));
check('the add control says what it does, and why it cannot', /`Add \$\{title\}` : `\$\{title\}, no torrent link`/.test(rnRow) && /FeedsCopy\.addLabel\(item\.title\) else FeedsCopy\.noSourceLabel\(item\.title\)/.test(ktRow));
check('the added control says added and is disabled', /`\$\{title\}, added`/.test(rnRow) && /addedLabel\(item\.title\)[\s\S]{0,80}disabled = true/.test(ktRow));
check('the skeleton is one Loading announcement and its bars are hidden', /accessibilityLabel="Loading"[\s\S]{0,80}accessibilityLiveRegion="polite"/.test(rnSkeleton) && /contentDescription = FeedsCopy\.loading[\s\S]{0,80}liveRegion = LiveRegionMode\.Polite/.test(ktRow) && /clearAndSetSemantics/.test(ktRow));
check('the error banner is a live region', /liveRegion = live/.test(read(`${KIT}/Banner.kt`)) && /Banner\(/.test(ktScreen));
check('the sheets are the kit sheet, whose title is a heading', /Sheet\(/.test(ktSheets) && /heading\(\)/.test(read(`${KIT}/Sheet.kt`)));
check('every action is a kit control, not a bare clickable', !/\.clickable\s*[({]/.test(strip(ktScreen + ktRow + ktSheets)));
const kitTouch = (file) => /MaglevTouch\.min/.test(read(`${KIT}/${file}`));
check('the add action is the 44 dp kit IconButton', /IconButton\(/.test(ktRow) && kitTouch('Button.kt'));
check('the chips and buttons are at least 44 dp in the kit', kitTouch('Chip.kt') && kitTouch('Button.kt'));

// --- one source of truth --------------------------------------------------------------------------
console.log('One source of truth');
const rnKeys = [...rnFeeds.matchAll(/const (FEEDS_KEY|SEEN_KEY|IDS_KEY) = '([^']+)'/g)].map((m) => m[2]);
check('the RN screen owns three kv keys', rnKeys.length === 3, rnKeys.join(', '));
check('the Kotlin store reads the same three keys', rnKeys.every((k) => ktState.includes(`"${k}"`)));
check('the seen list is capped at the RN cap', /SEEN_CAP = 300/.test(rnFeeds) && /FEEDS_SEEN_CAP = 300/.test(ktState));
check('a revisit refreshes at the RN interval', /REFRESH_MIN_MS = 2 \* 60 \* 1000/.test(rnScreen) && /FEEDS_REFRESH_MIN_MS = 2 \* 60 \* 1000L/.test(ktState));
check('the screen and its copy never touch storage', !/KvStore|maglev\.feeds/.test(strip(ktScreen + ktCopy + ktLogic + ktRow + ktSheets)));
check('one FeedsStore in ComposeData', (ktComposeData.match(/FeedsStore\(/g) || []).length === 1 && /val feeds: FeedsStore\?/.test(ktComposeData));
check('the registration reads that store, and opens none', /ComposeData\.feeds/.test(ktScreens) && !/FeedsStore\(/.test(ktScreens));
check('one parser: the fetcher calls the shared FeedParser', /FeedParser\.parseFeed\(parser\)/.test(ktFetcher) && !/<item|<entry/i.test(ktFetcher));
check('the fetcher maps the parser items, it invents none', /parsed\.items\.map \{ FeedItem\(it\.guid/.test(ktFetcher));
check('the items keep the saved fields', /val sizeBytes: Long\?[\s\S]{0,80}val publishedAt: Long\?[\s\S]{0,80}val infoHash: String\?/.test(ktState) || /val infoHash: String\?[\s\S]{0,80}val sizeBytes: Long\?[\s\S]{0,80}val publishedAt: Long\?/.test(ktState));
check('a feed is only saved after it parses', /suspend fun add\(url: String\): AddFeedResult[\s\S]*?is FeedFetch\.Failed -> AddFeedResult\.Failed[\s\S]*?is FeedFetch\.Loaded ->[\s\S]{0,1400}_feeds\.value = next[\s\S]{0,200}write\(FEEDS_LIST_KEY/.test(ktStore));
check('the first load seeds seen', /if \(seenOf\(feed\.id\) == null\) seedSeen\(feed\.id, items\.map \{ it\.id \}\)/.test(ktStore));

// --- theme only -------------------------------------------------------------------------------------
console.log('Theme only');
check('no hex or rgba in the screen, copy, logic or store', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(ktAll)));
check('no raw Color literal', !/Color\(0x/.test(strip(ktAll)));

// --- wiring -------------------------------------------------------------------------------------------
console.log('Files and wiring');
for (const [name, src] of [
  ['FeedsCopy.kt', ktCopy],
  ['FeedsLogic.kt', ktLogic],
  ['FeedsScreen.kt', ktScreen],
  ['FeedItemRow.kt', ktRow],
  ['FeedsSheets.kt', ktSheets],
  ['FeedsState.kt', ktState],
  ['FeedsStore.kt', ktStore],
  ['FeedFetcher.kt', ktFetcher],
]) {
  check(`${name}: balanced brackets`, balanced(src));
}
check('the tab is registered at its route', /"\/feeds" to ComposeScreen/.test(ktScreens));
check('the route exists in the registry', /Destination\("\/feeds"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
check('the parity check is in the ui area', read('scripts/run-checks.js').includes('test-compose-feeds|ui|'));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-feeds.js'));
check('the JVM suite runs in package.json', /"test:compose-feeds-jvm": "node scripts\/test-compose-feeds-jvm\.js"/.test(read('package.json')));

console.log('The pure contract is a JUnit test');
for (const [file, names] of [
  ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/feeds/FeedsLogicTest.kt', ['formatBytesVectors', 'relativeTimeUnits', 'metaLineJoinsWhatItKnows', 'visibleItemsMergeFeedsNewestFirst', 'normalizeFeedUrlTakesHttpAddressesOnly', 'mobileDataLineSaysWhatItKnows', 'addOutcomeMapsEveryCode']],
  ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/FeedsStateTest.kt', ['feedsRoundTrip', 'seenValueKeepsTheNewestThreeHundred', 'newCountCountsUnseenItems', 'storedItemIdsPrefersLiveItems']],
  ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/FeedsStoreTest.kt', ['firstLoadSeedsSeenAndKeepsItems', 'failedLoadKeepsTheLastItemsAndSaysWhy', 'addSavesTheFeedWithItsTitleAndSeenItems', 'publishItemIdsWritesTheIdsAndCountsNewOnes']],
  ['modules/maglev-engine/android/src/test/java/com/maglev/engine/feeds/FeedParserTest.kt', ['feedTitleAndEntryMetadata', 'atomDatesAndMagnetInfoHash']],
]) {
  const exists = fs.existsSync(path.join(ROOT, file));
  check(`${path.basename(file)} exists`, exists);
  const src = exists ? read(file) : '';
  for (const name of names) check(`it covers ${name}`, src.includes(name));
}

console.log(failed === 0 ? '\ncompose feeds: all checks passed' : `\ncompose feeds: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
