#!/usr/bin/env node
// 0.15 Search UX: media kinds, long age, the fix line, needs-check prefs, and the wiring of the new Search tab
// and Settings > Search sources. Needs Node 22.18+ (runs TypeScript directly).
process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const Module = require('module');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

(async () => {
  // Stub the native storage modules so prefs load in Node.
  Module.registerHooks({
    resolve(spec, ctx, next) {
      if (spec === 'expo-sqlite/kv-store' || spec === 'expo-secure-store') return { url: `stub:${spec}`, shortCircuit: true, format: 'commonjs' };
      return next(spec, ctx);
    },
    load(url, ctx, next) {
      if (url.startsWith('stub:')) {
        return { format: 'commonjs', shortCircuit: true, source: 'module.exports = { default: { getItemSync: () => null, setItemSync() {} }, getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} };' };
      }
      return next(url, ctx);
    },
  });

  console.log('[mediaKind]');
  const { mediaKind } = await import('../utils/search/mediaType.ts');
  const k = (name, category) => mediaKind({ name, category });
  check('category movies/tv/anime are video', k('x', 'movies') === 'video' && k('x', 'tv') === 'video' && k('x', 'anime') === 'video');
  check('category music is audio, books is book', k('x', 'music') === 'audio' && k('x', 'books') === 'book');
  check('category apps is app, games is game', k('x', 'apps') === 'app' && k('x', 'games') === 'game');
  check('category beats the name', k('Album.flac', 'movies') === 'video');
  check('category other falls through to the name', k('Some.Show.S01E02.720p', 'other') === 'video');
  check('video: 1080p', k('Movie.2020.1080p.BluRay.x264') === 'video');
  check('video: S01E02 and .mkv', k('Show S01E02') === 'video' && k('clip.mkv') === 'video');
  check('video: WEB-DL, HEVC, 4k', k('A WEB-DL') === 'video' && k('A HEVC') === 'video' && k('A 4k') === 'video');
  check('audio: flac, mp3, discography', k('Band - Album [FLAC]') === 'audio' && k('Song.mp3') === 'audio' && k('Band Discography') === 'audio');
  check('book: epub, pdf, audiobook', k('Book.epub') === 'book' && k('Manual PDF') === 'book' && k('Dune audiobook') === 'book');
  check('app: apk, exe, dmg', k('App.apk') === 'app' && k('setup.exe') === 'app' && k('Tool.dmg') === 'app');
  check('app: linux distro iso', k('ubuntu-24.04-desktop-amd64.iso') === 'app' && k('archlinux-2024.iso') === 'app');
  check('game: repack, fitgirl, gog', k('Game [FitGirl Repack]') === 'game' && k('Game GOG') === 'game' && k('Game-CODEX') === 'game');
  check('archive: zip, rar, 7z', k('stuff.zip') === 'archive' && k('stuff.rar') === 'archive' && k('stuff.7z') === 'archive');
  check('image: jpg, wallpaper', k('photo.jpg') === 'image' && k('4 Wallpaper pack') === 'image');
  check('unknown name is unknown', k('random thing') === 'unknown');

  console.log('\n[age]');
  const meta = await import('../utils/search/age.ts');
  const NOW = Date.UTC(2026, 10, 13);
  const DAY = 86400000;
  check('age long: just now', meta.formatAgeLong(NOW - 30000, NOW) === 'just now');
  check('age long: 2 days ago', meta.formatAgeLong(NOW - 2 * DAY, NOW) === '2 days ago');
  check('age long: 1 day ago (singular)', meta.formatAgeLong(NOW - DAY, NOW) === '1 day ago');
  check('age long: 3 months ago', meta.formatAgeLong(NOW - 95 * DAY, NOW) === '3 months ago');
  check('age long: 1 year ago', meta.formatAgeLong(NOW - 365 * DAY, NOW) === '1 year ago');
  check('age long: 3 hours ago', meta.formatAgeLong(NOW - 3 * 3600000, NOW) === '3 hours ago');
  check('age long: unknown is empty', meta.formatAgeLong(undefined, NOW) === '');

  console.log('\n[fix line]');
  const ans = await import('../utils/search/answered.ts');
  check('hint: nothing to fix hides it', ans.shouldShowFixHint(NOW, 0, 0) === false);
  check('hint: never closed shows it', ans.shouldShowFixHint(NOW, 0, 2) === true);
  check('hint: closed an hour ago hides it', ans.shouldShowFixHint(NOW, NOW - 3600000, 1) === false);
  check('hint: closed 25 hours ago shows it again', ans.shouldShowFixHint(NOW, NOW - 25 * 3600000, 1) === true);
  check('hint: closed exactly 24 hours ago shows it again', ans.shouldShowFixHint(NOW, NOW - DAY, 1) === true);
  const st = (providerId, state) => ({ providerId, state, count: 0, ms: 0 });
  const nn = ans.nextNeedsCheck(['a', 'b'], [st('a', 'done'), st('b', 'timeout'), st('c', 'challenge')]);
  check('needs-check: answered ids leave, challenged ids join, others stay', nn.join() === 'b,c', nn.join());

  const copy = await import('../constants/copy.ts');
  const { discoveryCopy: { search: searchCopy } } = await import('../constants/discoveryCopy.ts');
  const { resultsCopy } = await import('../constants/resultsCopy.ts');
  const status = { providerId: 'example', count: 0, ms: 5, message: 'Localized diagnostic' };
  check('source reason uses typed failures for localized diagnostics',
    ans.unansweredReason({ ...status, state: 'blocked', failureReason: 'key-refused' }) === resultsCopy.providers.keyRefused &&
    ans.unansweredReason({ ...status, state: 'blocked', failureReason: 'refused' }) === resultsCopy.providers.refused &&
    ans.unansweredReason({ ...status, state: 'blocked', failureReason: 'refused-after-check' }) === copy.refusedSourceCopy.reason &&
    ans.unansweredReason({ ...status, state: 'error', failureReason: 'network' }) === searchCopy.noConnection);
  const { settingsBCopy: { searchProviders: providerCopy, states: settingsBStates } } = await import('../constants/settingsBCopy.ts');
  check('refused: the line names the source and the way out', copy.refusedSourceCopy.line('Ext') === 'Ext still refuses Maglev after the check. You can search it in the browser.' && copy.refusedSourceCopy.open('Ext') === 'Open Ext');
  const refusedList = [st('a', 'done'), ans.asRefused(st('b', 'challenge')), st('c', 'challenge')];
  const rt = ans.tallySources(refusedList);
  check('refused: counts as a source that did not respond, not as one Fix can help', rt.needsCheck === 1 && rt.failed === 1 && rt.answered === 1);
  check('refused: the list of silent sources says why', ans.unansweredSources(refusedList, (id) => id).map((s) => s.reason).join('|') === 'Refused Maglev after the check|Needs a quick check');
  check('refused: a check or a plain refusal, never a timeout', ans.isRefusal(st('a', 'challenge')) && ans.isRefusal(st('a', 'blocked')) && !ans.isRefusal(st('a', 'timeout')) && !ans.isRefusal(st('a', 'error')));

  console.log('\n[prefs]');
  const prefs = await import('../utils/prefs/search.ts');
  const d = prefs.normalizeSearchPrefs({}, []);
  check('prefs: needsCheck defaults to []', Array.isArray(d.needsCheck) && d.needsCheck.length === 0);
  check('prefs: fixHintDismissedAt defaults to 0', d.fixHintDismissedAt === 0);
  const n = prefs.normalizeSearchPrefs({ needsCheck: ['a', 3, 'a', 'b'], fixHintDismissedAt: 1234 }, []);
  check('prefs: needsCheck keeps unique strings', n.needsCheck.join() === 'a,b');
  check('prefs: fixHintDismissedAt kept', n.fixHintDismissedAt === 1234);
  check('prefs: bad fixHintDismissedAt becomes 0', prefs.normalizeSearchPrefs({ fixHintDismissedAt: 'x' }, []).fixHintDismissedAt === 0);
  prefs.updateSearchPrefs({ recents: ['One', 'two', 'Three'] });
  check('recents: removeRecentSearch drops one, case-insensitively', prefs.removeRecentSearch('TWO').join() === 'One,Three');

  console.log('\n[search tab wiring]');
  const search = read('app/(tabs)/search.tsx');
  const code = strip(search);
  check('search: no SourceScoreboard', !/SourceScoreboard/.test(code) && !exists('components/search/SourceScoreboard.tsx'));
  check('search: no SourcesCard', !/SourcesCard/.test(code) && !exists('components/search/SourcesCard.tsx'));
  check('search: Browser button, labelled, hidden when the Browser tab shows', searchCopy.browser === 'Browser' && searchCopy.openBrowser === 'Open the browser' &&
    /!browserTabShown \? \(/.test(code) && /accessibilityLabel=\{discoveryCopy\.search\.openBrowser\}/.test(code) &&
    /\{discoveryCopy\.search\.browser\}/.test(code) && /useTabPrefs/.test(code) && /'browse'/.test(code));
  check('search: header dot instead of a count badge', /dot=\{/.test(code) && !/badge=\{prefs\.enabled/.test(code));
  const { idle } = require('../constants/copy.ts').empty.search;
  check('search: idle prompt uses saved searches and Add sources uses disabled sources',
    /empty\.search\.idle\(enabledCount, recents.length > 0\)/.test(code) && /offCount > 0 \? \{ label: SEARCH_ADD_SOURCES/.test(code));
  check('search: show the recent searches hint only with history',
    idle(1, false).title === 'Search 1 source' && !idle(1, false).body &&
    idle(2, true).title === 'Search 2 sources' && idle(2, true).body === 'Tap the search bar for recent searches.');
  check('search: recent dropdown on focus, with remove and Clear', /onFocus/.test(code) && /onBlur/.test(code) && /removeRecentSearch/.test(code) && /Clear/.test(code));
  check('search: one progress line while searching', searchCopy.searching({ answered: 1, total: 3 }) === 'Searching… 1 of 3 sources' &&
    (code.match(/discoveryCopy\.search\.searching\(/g) ?? []).length === 1 &&
    /searching\(\{ answered, total: total \|\| eligible\.length \}\)/.test(code) && !/sources answered, results appear/.test(code));
  check('search: exactly one Stop button', searchCopy.stop === 'Stop' && (code.match(/label=\{discoveryCopy\.search\.stop\}/g) || []).length === 1);
  check('search: result count line', searchCopy.results(1) === '1 result' && searchCopy.results(2) === '2 results' &&
    /\{stopped \? discoveryCopy\.search\.stoppedResults\(shown\.length\) : discoveryCopy\.search\.results\(shown\.length\)\}/.test(code));
  check('search: source filter lives in the sort sheet', /Source/.test(code) && /sourceFilter/.test(code) && /setSourceFilter/.test(code));
  check('search: fix line copy and actions', searchCopy.fixLine(1) === "1 source needs a quick check. They'll add more results." &&
    searchCopy.fixTitle(2) === '2 sources need a quick check' && searchCopy.addMoreResults === "They'll add more results." &&
    searchCopy.fix === 'Fix' && /discoveryCopy\.search\.fixTitle\(challenged\.length\)/.test(code) &&
    /\{discoveryCopy\.search\.addMoreResults\}/.test(code) && /label=\{discoveryCopy\.search\.fix\}[^>]+onPress=\{startFix\}/.test(code) &&
    /fixHintDismissedAt/.test(code) && /shouldShowFixHint/.test(code));
  check('search: remembers needsCheck after a search and on solve', /nextNeedsCheck/.test(code) && /needsCheck/.test(code));
  check('search: one tap on Fix keeps the sources it opened, and never the built-in check page', /nextToFix\(/.test(code) && /fixRun\.current = new Set\(\)/.test(code) && !/solverUrl\b(?!=\{solving\.page\})/.test(code));
  check('search: a refused source shows its line and a way into the browser', /refusedSourceCopy\.line\(name\)/.test(code) && /refusedSourceCopy\.open\(name\)/.test(code) && /openBrowser\(router, \{ url \}\)/.test(code));
  check('search: an add that meets a check offers the page of that result', /addErrorNotice\(e, undefined, detailUrl \? \{ source: [^}]*open: \(\) => openBrowser\(router, \{ url: detailUrl \}\) \} : undefined\)/.test(code));
  check('search: a closed line about a refusal, and what was said of it, belong to the address asked', /hiddenRefusals\.has\(keyOfRefusal\(s\.providerId\)\)/.test(code) && /new Set\(prev\)\.add\(keyOfRefusal\(id\)\)/.test(code) && /refusalSaid\.current\.has\(key\)/.test(code));
  const opensSite = (src) => /onOpenSite=\{\(\) => \{\s*(?:closeCheck\(\)|setSolving\(null\));\s*openBrowser\(router, \{ url: solving\.page \}\);\s*\}\}/.test(src);
  check('check sheet: its way into the browser opens the page of that check, from Search and from Settings', opensSite(code) && opensSite(read('app/settings/search-providers.tsx')) &&
    copy.sourceCheckCopy.noCheck?.('Ext') === 'No check on this page? Try again, or search Ext in the browser.');
  check('search: a closed line is forgotten with its refusal', /\.filter\(stillRefused\)/.test(code) && /refusalSaid\.current\.delete\(key\)/.test(code));
  const sourceSettings = strip(read('app/settings/search-providers.tsx'));
  check('settings: clearing the passes drops "passed, but it didn\'t answer"', /clearSiteChecks\(\);\s*setPassedHere\(new Set\(\)\)/.test(sourceSettings));
  check('settings: a source that asks for a check again is told to tap, not that it passed', /r\.state === 'challenge'\)\s*setPassedHere/.test(sourceSettings));
  check('only the destructive confirmation clears passes', providerCopy.clearSiteChecks === 'Clear robot-check passes' && /destructive\s+title=\{settingsBCopy\.searchProviders\.clearSiteChecks\}[^]*?haptic\('warn'\);\s*setConfirmClear\(true\)/.test(sourceSettings) &&
    /<Dialog\s+visible=\{confirmClear\}[^]*?variant="dangerFilled"[^]*?clearSiteChecks\(\)/.test(sourceSettings) &&
    sourceSettings.match(/clearSiteChecks\(\)/g)?.length === 1);
  for (const sheet of ['components/search/SortFilterSheet.tsx', 'components/browser/FoundFilterSheet.tsx']) {
    const filter = read(sheet);
    check(sheet + ' edits custom size within one visible sheet', filter.match(/<Sheet\b/g)?.length === 1 &&
      /<CustomSizeForm/.test(filter) && !/showsVerticalScrollIndicator=\{false\}/.test(filter) && !/<CustomSizeSheet/.test(filter));
  }
  const ib = read('components/ui/IconButton.tsx');
  check('IconButton: dot prop, badge kept', /dot\?: boolean/.test(ib) && /badge\?: number/.test(ib));

  console.log('\n[result row]');
  const row = read('components/search/ResultRow.tsx');
  const rowCode = strip(row);
  const visible = rowCode.replace(/accessibilityLabel=\{[^}]*\}/g, '');
  check('row: media tile via mediaKind', /mediaKind/.test(rowCode) && /file-video/.test(rowCode));
  check('row: no seeding/downloading words on screen', !/>[^<{]*(seeding|downloading)[^<]*</.test(visible) &&
    !/>\s*\{(?:seedWords|leechWords|label|discoveryCopy\.search\.(?:seeders|downloaders))\b/.test(visible));
  check('row: accessibility label spells out seeding, downloading, uploaded and via', searchCopy.mediaDetailsWithAge({
      action: 'Torrent', kind: 'Video', size: '1 MB', seeders: searchCopy.seeders({ count: '2' }), downloaders: searchCopy.downloaders({ count: '3' }),
      age: 'today', via: 'Example',
    }) === 'Torrent, Video, 1 MB, 2 seeding, 3 downloading, uploaded today, via Example' &&
    /discoveryCopy\.search\.seeders\(\{ count: formatGroupedNumber\(seeders\) \}\)/.test(rowCode) &&
    /discoveryCopy\.search\.downloaders\(\{ count: formatGroupedNumber\(leechers\) \}\)/.test(rowCode) &&
    /: age \? discoveryCopy\.search\.mediaDetailsWithAge\(\{ \.\.\.torrent, age \}\) : discoveryCopy\.search\.mediaDetails\(torrent\)/.test(rowCode) &&
    /accessibilityLabel=\{discoveryCopy\.search\.resultDetails\(\{ name, label \}\)\}/.test(rowCode));
  check('row: title is one line', /numberOfLines=\{1\}/.test(rowCode));
  check('row: keeps follow, add, added, and warning labels', /onFollow/.test(rowCode) && /sharingBadge\(seeders\)/.test(rowCode) &&
    searchCopy.addResult({ name: 'Example' }) === 'Add Example' && /discoveryCopy\.search\.addResult\(\{ name \}\)/.test(rowCode) &&
    searchCopy.addedResult({ name: 'Example' }) === 'Example, added' && /discoveryCopy\.search\.addedResult\(\{ name \}\)/.test(rowCode) &&
    searchCopy.riskySource({ sources: 'Example' }) === 'Risky source: Example' && /discoveryCopy\.search\.riskySource\(/.test(rowCode));

  console.log('\n[settings: search sources]');
  const sp = read('app/settings/search-providers.tsx');
  const on = settingsBStates.on;
  check('sources: filter names and switch between counted source tabs',
    providerCopy.findSource === 'Find a source' && providerCopy.sourceGroups === 'Source groups' && on === 'On' && providerCopy.disabledSources === 'Off' && providerCopy.riskySources === 'Risky' &&
    /accessibilityLabel=\{settingsBCopy\.searchProviders\.findSource\}/.test(sp) && /<SegmentedControl\s+variant="underline"[^>]*accessibilityLabel=\{settingsBCopy\.searchProviders\.sourceGroups\}[^>]*value=\{group\}[^>]*onChange=\{setGroup\}/.test(sp) &&
    /value: 'on', label: settingsBCopy\.states\.on, count: onList\.length \+ checkList\.length/.test(sp) &&
    /value: 'off', label: settingsBCopy\.searchProviders\.disabledSources, count: offList\.length/.test(sp) && /value: 'risky', label: settingsBCopy\.searchProviders\.riskySources, count: riskyList\.length/.test(sp));
  const needsCheck = sp.indexOf('settingsBCopy.searchProviders.needsSiteCheck');
  check('sources: add either kind before the list', providerCopy.connectIndexer === 'Connect Jackett or Prowlarr' && providerCopy.webSources === 'Web sources' &&
    ['connectIndexer', 'webSources'].every(key => sp.includes('settingsBCopy.searchProviders.' + key) && sp.indexOf('settingsBCopy.searchProviders.' + key) < needsCheck));
  check('sources: needs-a-check section on top', providerCopy.needsSiteCheck === 'Needs a quick check' && needsCheck !== -1 && /sourceCheckCopy\.tap/.test(sp) && copy.sourceCheckCopy.tap === 'Tap ? to open the site once' && needsCheck < sp.indexOf('shownOn.map'));
  const beforeRows = sp.slice(sp.indexOf('accessibilityLabel={settingsBCopy.searchProviders.sourceGroups}'), sp.indexOf('shownOn.map'));
  check('sources: counted tabs lead straight to rows without setup or duplicate headings',
    !/searchOptions|mediaKinds|<SectionHeader title=\{.On|<SectionHeader title=\{settingsBCopy\.states\.on/.test(beforeRows) &&
    !/<SectionHeader title=(?:"(?:Off|Risky)"|\{settingsBCopy\.searchProviders\.(?:disabledSources|riskySources)\})|<ScrollView horizontal/.test(sp));
  check('sources: management is collapsed by default and search links expand the relevant settings',
    providerCopy.manageSources === 'Manage sources' && providerCopy.mediaKinds === 'Show sources for' &&
    sp.includes('title={settingsBCopy.searchProviders.manageSources}') && sp.includes('{managing ?') && sp.includes("focus !== 'search-category'") &&
    sp.includes('rowKey(settingsBCopy.searchProviders.mediaKinds)') && sp.includes('returnFocusRef={filterRef}'));
  check('sources: opens the solver', /CloudflareSolverSheet/.test(sp) && /solverUrl=\{solving\.page\}/.test(sp));
  const onSolved = sp.slice(sp.indexOf('onSolved={'), sp.indexOf('/>', sp.indexOf('onSolved={')));
  check('sources: a passed check asks the source, and only an answer takes the mark away', /askAfterCheck\(/.test(onSolved) && !/needsCheck/.test(onSolved) && /if \(r\.ok\) update\(\(p\) => \(\{ needsCheck:/.test(sp));
  check('sources: the row that clears passes also shows while a refusal is held, and says what it forgets', /prefs\.clearances\.length > 0 \|\| hasRefusals\(\) \?/.test(sp) && /subtitle=\{sourceCheckCopy\.clear\(prefs\.clearances\.length\)\}/.test(sp) &&
    copy.sourceCheckCopy.clear?.(2) === "Forget the checks you passed on 2 sites. You'll be asked again." && copy.sourceCheckCopy.clear?.(1) === "Forget the checks you passed on 1 site. You'll be asked again." && copy.sourceCheckCopy.clear?.(0) === "Forget which sources refused Maglev. You'll be asked again.");
  const pr = read('components/search-providers/ProviderRow.tsx');
  check('provider row: a ? button', /onCheck/.test(pr) && /\?/.test(pr));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed || process.exitCode ? 1 : 0);
})();

// The Browser button hides when the Browser tab is shown (it would be a duplicate).
{
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app/(tabs)/search.tsx'), 'utf8');
  const ok = /\{!browserTabShown \? \(/.test(src) && /browserTabShown = !tabs\.hidden\.includes\('browse'\)/.test(src);
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} header: Browser button hidden while the Browser tab is shown`);
  if (!ok) process.exitCode = 1;
}
