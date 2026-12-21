#!/usr/bin/env node
/**
 * Parity between the Compose Search tab (ui/screens/search, the Search prefs in ui/data) and the
 * React Native original (app/(tabs)/search.tsx and the parts it reads: components/search/*,
 * utils/search/{aggregate,answered,offSources,age,mediaType,match,sizeRange}.ts,
 * utils/prefs/search.ts and constants/copy.ts).
 *
 * It checks the same copy on both sides, the category and sort lists in order, the constants the
 * screen is built on, the saved prefs key, the provider catalog (generated from the TS list), the
 * accessibility contract, and the wiring (one search store, the route only with a runner, no
 * second search implementation). Compose artifacts are not installed here, so this is a
 * source-level contract: it never renders Compose. The pure decisions run under JUnit in
 * scripts/test-compose-search-jvm.js.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/search';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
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

const rnFiles = [
    'app/(tabs)/search.tsx',
    'components/search/ResultRow.tsx',
    'components/search/SortFilterSheet.tsx',
    'components/search/CustomSizeSheet.tsx',
    'components/search/UnansweredSheet.tsx',
    'components/search/ResultPreviewSheet.tsx',
    'components/search/SizeFilterChip.tsx',
    'components/search/SkeletonRows.tsx',
    'components/search/stableOrder.ts',
    'components/search/sharing.ts',
    'components/search/sizeRange.ts',
    'components/search/meta.ts',
    'utils/search/aggregate.ts',
    'utils/search/answered.ts',
    'utils/search/offSources.ts',
    'utils/search/age.ts',
    'utils/search/mediaType.ts',
    'utils/search/match.ts',
    'utils/search/magnet.ts',
    'utils/prefs/search.ts',
    'constants/copy.ts',
];
const ktFiles = [
    `${SCREEN}/SearchModels.kt`,
    `${SCREEN}/SearchProviders.kt`,
    `${SCREEN}/SearchCopy.kt`,
    `${SCREEN}/SearchLogic.kt`,
    `${SCREEN}/SearchSizeRange.kt`,
    `${DATA}/SearchSession.kt`,
    `${DATA}/SearchPrefsState.kt`,
    `${DATA}/SearchStore.kt`,
    `${SCREEN}/SearchScreen.kt`,
    `${SCREEN}/SearchResultRow.kt`,
    `${SCREEN}/SearchSheets.kt`,
];

(async () => {
    const rn = rnFiles.map(read).join('\n');
    const kt = ktFiles.map(read).join('\n');
    // Kotlin escapes a quote inside a string; the copy compared is what a person reads.
    const ktText = kt.replace(/\\"/g, '"').replace(/\\n/g, '\n');

    // --- copy ---------------------------------------------------------------------------------
    console.log('Copy: the same words');
    const inventory = [
        // The header and the box.
        'Search', 'Name, show, file…', 'Search torrents', 'Clear search', 'Browser', 'Open the browser', 'Sources, ', ', some need a quick check', 'Category',
        // The idle screen and the disclaimer.
        "Maglev doesn't host or index anything. You're responsible for what you download.",
        'Change sources', 'Add sources',
        'Search is unavailable right now', 'Check your connection and try again.',
        'No source covers this category', 'Turn on a source that searches it.',
        'No sources are on', 'Turn on a source in Settings → Search sources.',
        ' at once', 'Add more sources for wider results. Tap the box for recent searches.', 'Tap the box to see your recent searches.',
        // Recents.
        'Recent', 'Clear', 'Clear recent searches', 'Search ', 'Remove ', ' from recent searches', 'Recent searches',
        // The results line.
        'Searching… ', ' of ', ' sources', 'Stop', 'Stop searching', 'Stopped · ', 'result', 'results',
        'No source answered', 'Show which sources did not respond', 'Watch', 'Watch this search',
        '1 needs a quick check', ' need a quick check', "1 didn't respond", " didn't respond",
        // The fix line.
        'source needs', 'sources need', " a quick check. They'll add more results.", '1 source needs a quick check', ' sources need a quick check',
        "They'll add more results.", 'Fix', 'Fix sources that need a quick check', 'Dismiss',
        // No results.
        'No results', 'Nothing matches "', '". Try fewer words or another category.', '1 more source is off.', ' more sources are off.',
        'Check your connection or try other sources.', 'Turn on more sources',
        // The row.
        'seeders unknown', 'downloaders unknown', ' seeding', ' downloading', 'uploaded ', 'via ', 'Show details', 'Press and hold for the same details',
        ', added', 'Add ', 'Adding ', 'Follow ', 'Risky source: ', '0 seeders', 'Low seeders: 1',
        // Sort and filter.
        'Best match', 'Most shared', 'Newest', 'Largest', 'Name',
        'Names with all your words first, then the most shared.', 'Most people sharing first. Usually the fastest.', 'Most recently added first.',
        'Biggest files first.', 'A to Z.', 'Sort and filter', 'Sort by', 'Source', 'Show results from one source.', 'All', 'Size',
        'Smallest size', 'Largest size', 'Files of unknown size always show.', 'Hide torrents no one is sharing', 'They rarely finish.',
        'Showing ', ' results', 'Done', 'Reset',
        // Custom size.
        'Custom size', 'Smallest', 'Largest', 'No minimum', 'No maximum', 'Clear smallest', 'Clear largest', 'Smallest unit', 'Largest unit',
        'Apply', 'Cancel', 'Remove size filter', 'Enter a number, like 1.5', "That's more than 1024 TB", 'Largest must be more than 0', 'Smallest must be less than largest',
        // The unanswered sheet.
        "Didn't respond", 'These sources gave no results this time.', 'Close',
        // The reasons a source gives.
        "Didn't answer in time", 'Blocked by a bot check', 'Needs a quick check', 'Down for maintenance', 'Not answering right now', 'No connection',
        // The preview.
        'Size', 'People', 'Source', 'Added', 'Unknown', ' ago', 'Already added', 'Add', 'Share', 'Copy', 'Open page', 'magnet link', 'link',
        'Open source page in browser', 'Getting the ', "Couldn't get the ", '. Try again.',
        'Sharing count unknown', '0 sharing', ' sharing', ' downloading',
        'Torrents download from seeders, the people sharing them. This one has none right now.',
        'Torrents download from seeders, the people sharing them. With one seeder, the speed depends on that person.',
        // The risky confirm and the skeleton.
        'Add from a risky source?', 'Add anyway', 'Loading',
        // Sizes.
        'Any', 'Any size', 'Over ', 'Under ', ' GB', ' MB', '–',
    ];
    const missingRn = inventory.filter((s) => !rn.includes(s));
    const missingKt = inventory.filter((s) => !ktText.includes(s));
    check(
        `every Search string is in both sources (${inventory.length})` +
            `${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
        missingRn.length === 0 && missingKt.length === 0,
    );

    // --- categories and sorts, in order ---------------------------------------------------------
    console.log('Lists: the same values, in the same order');
    const rnCategories = [...(/CATEGORY_ORDER[^=]*=\s*\[([^\]]*)\]/.exec(read('utils/search/types.ts'))[1].matchAll(/'([a-z]+)'/g))].map((m) => m[1]);
    const ktModels = read(`${SCREEN}/SearchModels.kt`);
    const categoryBlock = /enum class Category[\s\S]*?\n\}/.exec(ktModels)[0];
    const ktCategories = [...categoryBlock.matchAll(/^\s*([A-Z]+)\("([a-z]+)"\)/gm)].map((m) => m[2]);
    check(`the ${rnCategories.length} categories are the same, in order`, JSON.stringify(rnCategories) === JSON.stringify(ktCategories), `RN ${rnCategories} KT ${ktCategories}`);

    const sortSrc = read('components/search/SortFilterSheet.tsx');
    const rnSortOrder = [...(/SORT_ORDER[^=]*=\s*\[([^\]]*)\]/.exec(sortSrc)[1].matchAll(/'(\w+)'/g))].map((m) => m[1]);
    const sortBlock = /enum class SortKey[\s\S]*?\n\}/.exec(ktModels)[0];
    const ktSortOrder = [...sortBlock.matchAll(/^\s*([A-Z]+)\("([a-z]+)"\)/gm)].map((m) => m[2]);
    check('the sort values are the same enum order', ktSortOrder.join(',') === rnSortOrder.join(','), `RN ${rnSortOrder} KT ${ktSortOrder}`);

    const rnSortLabels = Object.fromEntries([...(/const SORT_LABEL[^=]*=\s*\{([^}]*)\}/.exec(sortSrc)[1].matchAll(/(\w+):\s*'([^']+)'/g))].map((m) => [m[1], m[2]]));
    const ktCopy = read(`${SCREEN}/SearchCopy.kt`);
    const sortLabelBlock = /fun sortLabel[\s\S]*?(?=\n    fun sortCaption)/.exec(ktCopy)[0];
    const ktSortLabels = Object.fromEntries([...sortLabelBlock.matchAll(/SortKey\.([A-Z]+)\s*->\s*"([^"]+)"/g)].map((m) => [m[1].toLowerCase(), m[2]]));
    check('every sort label is the same', JSON.stringify(rnSortLabels) === JSON.stringify(ktSortLabels), `RN ${JSON.stringify(rnSortLabels)} KT ${JSON.stringify(ktSortLabels)}`);

    const rnCategoryLabels = Object.fromEntries([...(/\{\s*all:\s*'All',[\s\S]*?adult:\s*'Adult',\s*\}/.exec(read('components/search/meta.ts'))[0].matchAll(/(\w+):\s*'([^']+)'/g))].map((m) => [m[1], m[2]]));
    const ktCategoryLabels = Object.fromEntries([...ktCopy.matchAll(/Category\.([A-Z]+)\s*->\s*"([^"]+)"/g)].map((m) => [m[1].toLowerCase(), m[2]]));
    check('every category label is the same', JSON.stringify(rnCategoryLabels) === JSON.stringify(ktCategoryLabels), `RN ${JSON.stringify(rnCategoryLabels)} KT ${JSON.stringify(ktCategoryLabels)}`);

    // --- the constants the screen is built on ---------------------------------------------------
    console.log('Rules: the same constants');
    const rnScreen = read('app/(tabs)/search.tsx');
    const ktLogic = read(`${SCREEN}/SearchLogic.kt`);
    const ktScreen = read(`${SCREEN}/SearchScreen.kt`);
    const pairs = [
        ['the debounce (400 ms)', /const DEBOUNCE_MS = 400;/.test(rnScreen), /SEARCH_DEBOUNCE_MS: Long = 400/.test(ktScreen)],
        ['the shortest query (2)', /const MIN_QUERY = 2;/.test(rnScreen), /MIN_QUERY = 2\b/.test(ktLogic)],
        ['the fix line after 3 rows', /const FIX_AFTER = 3;/.test(rnScreen), /FIX_AFTER = 3\b/.test(ktLogic)],
        ['5 skeletons first', /SKELETON_FIRST_COUNT = 5/.test(read('components/search/SkeletonRows.tsx')), /SKELETON_FIRST_COUNT = 5\b/.test(ktLogic)],
        ['2 more under results', /SKELETON_MORE_COUNT = 2/.test(read('components/search/SkeletonRows.tsx')), /SKELETON_MORE_COUNT = 2\b/.test(ktLogic)],
        ['the shortest row (80 px)', /MIN_ROW_PX = 80/.test(read('components/search/stableOrder.ts')), /MIN_ROW_PX = 80\b/.test(ktLogic)],
        ['the fix line stays away a day', /FIX_HINT_QUIET_MS = 24 \* 60 \* 60 \* 1000/.test(read('utils/search/answered.ts')), /FIX_HINT_QUIET_MS: Long = 24 \* 60 \* 60 \* 1000/.test(ktLogic)],
    ];
    for (const [name, inRn, inKt] of pairs) check(name, inRn && inKt);

    // --- the saved prefs, one payload ------------------------------------------------------------
    console.log('Prefs: one payload');
    check('the RN key is the one Kotlin reads', read('utils/prefs/search.ts').includes("const KEY = 'maglev.search.prefs.v2'") && read(`${DATA}/SearchPrefsState.kt`).includes('SEARCH_PREFS_KEY = "maglev.search.prefs.v2"'));
    check('the legacy recents key is the same', read('utils/prefs/search.ts').includes("const LEGACY_RECENTS_KEY = 'maglev.search.recents.v1'") && read(`${DATA}/SearchPrefsState.kt`).includes('SEARCH_LEGACY_RECENTS_KEY = "maglev.search.recents.v1"'));
    check('the store opens in the one data layer', /val search: SearchStore = SearchStore\.open\(context\)/.test(read(`${DATA}/ComposeData.kt`)));
    check('the screen does not open its own store', !/SearchStore\.open/.test(ktScreen + read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
    check('the screen has no kv or payload key of its own', !/KvStore|maglev\.search|SEARCH_PREFS_KEY/.test(ktScreen + ktLogic + read(`${SCREEN}/SearchCopy.kt`)));
    check('the migrations are the RN ones', ['LATER_DEFAULTS', 'REMOVED_DEFAULTS', 'sortMigrated', 'defaultsAdded', 'defaultsRemoved'].every((k) => read(`${DATA}/SearchPrefsState.kt`).includes(k)));

    // --- the provider catalog, generated from the TS list ---------------------------------------
    console.log('Sources: generated, never typed');
    const gen = spawnSync('node', ['scripts/gen-search-providers.js', '--check'], { cwd: ROOT, encoding: 'utf8' });
    check('SearchProviders.kt is up to date with utils/search/providers/index.ts', gen.status === 0, (gen.stdout || '') + (gen.stderr || ''));

    // --- accessibility --------------------------------------------------------------------------
    console.log('Accessibility: roles, labels and states');
    check('the box is labelled and clears', /accessibilityLabel = SearchCopy\.fieldLabel/.test(ktScreen) && /clearable = true/.test(ktScreen) && /clearLabel = SearchCopy\.clearField/.test(ktScreen));
    check('the box is the large one', /size = FieldSize\.Lg/.test(ktScreen) && /size="lg"/.test(rnScreen));
    check('the categories are a labelled radio group', /selectableGroup\(\)/.test(ktScreen) && /contentDescription = SearchCopy\.categoryGroup/.test(ktScreen) && /ChipRole\.Radio/.test(ktScreen) && /role="radio"/.test(rnScreen) && /accessibilityRole="radiogroup"/.test(rnScreen));
    check('the sources note is a labelled button', /showUnanswered/.test(ktScreen) && /resultsSummary\(shownCount, tally, stopped\)/.test(ktScreen) && /Show which sources did not respond/.test(rnScreen));
    const rowKt = read(`${SCREEN}/SearchResultRow.kt`);
    check('the result row is one labelled button with a details hint', /contentDescription = "\$\{result\.name\}\. \$label\. \$\{SearchCopy\.showDetails\}"/.test(rowKt) && /accessibilityRole="button"/.test(read('components/search/ResultRow.tsx')));
    check('the add states are named: added, adding, add', [', added', 'Adding ', 'Add '].every((s) => kt.includes(s)) && /disabled/.test(rowKt));
    check('the busy add is a named busy state', /stateDescription = "Busy"/.test(rowKt) && /accessibilityState=\{\{ busy: true \}\}/.test(read('components/search/ResultRow.tsx')));
    check('the low-share row is dimmed, and the badge says why', /isLowShare/.test(rowKt) && /sharingBadge/.test(rowKt));
    check('the risky line names its sources', /contentDescription = SearchCopy\.risky/.test(rowKt));
    check('the skeleton is a polite Loading region, hidden rows', /liveRegion = LiveRegionMode\.Polite/.test(rowKt) && /contentDescription = SearchCopy\.loading/.test(rowKt) && /a11yHidden/.test(rowKt) && /accessibilityLiveRegion="polite"/.test(read('components/search/SkeletonRows.tsx')));
    check('the progress track is hidden from the reader', /height\(2\.dp\)[\s\S]{0,120}a11yHidden\(\)/.test(ktScreen));
    check('Stop is labelled', /accessibilityLabel = SearchCopy\.stopSearching/.test(ktScreen));
    check('Sort and Watch carry their own labels', /sortAction\(sort\)/.test(ktScreen) && /watchHint/.test(ktScreen));
    check('the browser action is labelled', /contentDescription = SearchCopy\.openBrowser/.test(ktScreen));
    check('every target is at least 44 dp', /MaglevTouch\.min/.test(ktScreen) && /MaglevTouch\.min/.test(rowKt));
    check('the empty actions reach EmptyBlock', /EmptyBlockAction/.test(ktScreen));
    check('a sheet row is merged with its name and reason', /mergeDescendants = true/.test(read(`${SCREEN}/SearchSheets.kt`)));

    // --- one source of truth ---------------------------------------------------------------------
    console.log('One source of truth');
    check('the search runs on the host session, not the screen', /session\.start\(scope, trimmed, category, saved\)/.test(ktScreen) && /fun interface SearchRunner/.test(read(`${DATA}/SearchSession.kt`)));
    check('there is no second search implementation in Kotlin', !/fun searchAll|runProvider|OkHttp|HttpClient/.test(kt));
    check('the providers come from the generated catalog', /SEARCH_PROVIDERS/.test(ktLogic) && /SEARCH_PROVIDERS/.test(read(`${SCREEN}/SearchProviders.kt`)));
    check('the row names come from the one provider map', /fun providerMap\(/.test(ktLogic) && /sourceName = nameOf/.test(ktScreen));
    const wiring = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
    check('the route is drawn only when the host can search', /if \(searchPrefs != null && searchRunner != null\)/.test(wiring) && /screens\["\/search"\]/.test(wiring));
    check('the runner comes from ComposeData', /var searchRunner: SearchRunner\? = null/.test(read(`${DATA}/ComposeData.kt`)));
    check('the add goes through the one router', /navigation\.push\(Href\.Named\("\/add-torrent"/.test(wiring));

    // --- theme only ------------------------------------------------------------------------------
    console.log('Theme only');
    check('no hex or rgba in the search sources', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(kt)));
    check('no raw Color literal', !/Color\(0x/.test(strip(kt)));

    // --- files and wiring ------------------------------------------------------------------------
    console.log('Files and wiring');
    for (const file of ktFiles) check(`${path.basename(file)}: balanced brackets`, balanced(read(file)));
    check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-search|ui|'));
    check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-search.js'));
    check('the JVM suite runs in package.json', /"test:compose-search-jvm": "node scripts\/test-compose-search-jvm\.js"/.test(read('package.json')));

    console.log('The pure contract is a JUnit test');
    for (const [file, names] of [
        ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/search/SearchLogicTest.kt', ['mergeResults', 'passesResultFilter', 'stableOrder', 'tallySources', 'availableCategories', 'sourceCounts', 'sharingWords', 'mediaKind', 'formatBytes']],
        ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/search/SearchSizeRangeTest.kt', ['sizeLabel', 'readSize', 'checkCustomSize', 'fieldFor', 'stopsFor']],
        ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/SearchPrefsStateTest.kt', ['default sources', 'later defaults', 'removed default', 'Most shared', 'adult off', 'recents', 'patches only what changed']],
        ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/SearchSessionTest.kt', ['streams its updates', 'failing run', 'stop keeps', 'without a runner']],
    ]) {
        const exists = fs.existsSync(path.join(ROOT, file));
        check(`${path.basename(file)} exists`, exists);
        const src = exists ? read(file) : '';
        for (const name of names) check(`it covers ${name}`, src.includes(name));
    }

    console.log(failed === 0 ? '\ncompose search: all checks passed' : `\ncompose search: ${failed} check(s) failed`);
    process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
