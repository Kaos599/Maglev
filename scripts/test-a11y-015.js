#!/usr/bin/env node
// 0.15 accessibility and polish: source checks for TalkBack focus, announcements, roles, tokens and motion.
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const { discoveryCopy } = require('../constants/discoveryCopy.ts');
const { browserCopy } = require('../constants/browserCopy.ts');
const { transfersCopy } = require('../constants/transfersCopy.ts');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

let failed = 0;
function check(name, cond) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`);
  }
}

const sheet = strip(read('components/ui/Sheet.tsx'));
const search = strip(read('app/(tabs)/search.tsx'));
const transfers = read('app/(tabs)/index.tsx');
const iconButton = strip(read('components/ui/IconButton.tsx'));
const tabs = strip(read('components/tabs/TabsSection.tsx'));
const detail = strip(read('app/torrent/[id].tsx'));
const ticket = strip(read('components/settings/StarTicket.tsx'));
const shell = strip(read('components/settings/TicketShell.tsx'));
const chip = strip(read('components/ui/Chip.tsx'));
const theme = read('constants/theme.ts');
const press = read('components/ui/PressableScale.tsx');
const row = strip(read('components/search/ResultRow.tsx'));
const icons = strip(read('components/settings/AppIconSection.tsx'));

console.log('Menu to sheet');
{
  // The real modules under a fake clock: a menu closes, the sheet it opens comes AFTER_CLOSE_MS later.
  const ts = require('typescript');
  const run = (reduce) => {
    let now = 0;
    let timers = [];
    const later = (fn, ms) => timers.push({ at: now + ms, fn });
    const focused = [];
    const lp = { exports: {} };
    const js = ts.transpileModule(read('utils/lastPressed.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    const rn = { AccessibilityInfo: { setAccessibilityFocus: (n) => focused.push({ n, at: now }) }, findNodeHandle: (n) => n };
    new Function('module', 'exports', 'require', 'setTimeout', 'Date', js)(lp, lp.exports, () => rn, later, { now: () => now });
    const fs2 = read('components/browser/FloatingSheet.tsx');
    const after = fs2.slice(fs2.indexOf('const AFTER_CLOSE_MS'));
    const afterJs = ts.transpileModule(after, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    const mod = { exports: {} };
    new Function('module', 'exports', 'setTimeout', 'overlayComing', afterJs)(mod, mod.exports, later, lp.exports.overlayComing);
    const advance = (to) => {
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        if (!timers.length || timers[0].at > to) break;
        const t = timers.shift();
        now = t.at;
        t.fn();
      }
      now = to;
    };
    return { lp: lp.exports, after: mod.exports.afterSheetCloses, advance, focused, reduce };
  };
  for (const [name, closeAt] of [['with the slide-out', 220], ['with reduce motion', 0]]) {
    const t = run();
    const menu = t.lp.overlayOpened();
    let next = 0;
    t.after(() => { next = t.lp.overlayOpened(); });
    t.advance(closeAt);
    t.lp.returnFocusTo({ current: 1 }, menu);
    t.advance(2000);
    check(`the menu button does not take focus back before the next sheet (${name})`, next > menu && t.focused.length === 0);
  }
  const t = run();
  const menu = t.lp.overlayOpened();
  t.after(() => {});
  t.lp.returnFocusTo({ current: 1 }, menu);
  t.advance(700);
  check('when only a notice follows, focus still returns within 0.7 s', t.focused.length > 0);
}

console.log('Browser bar');
{
  const b = strip(read('app/browser.tsx'));
  const bar = b.slice(b.indexOf('function BarPressable('), b.indexOf('const hiddenWhen'));
  check('a bar press sinks unless reduce motion is on', /pressed && !reduce/.test(bar) && /PRESS_SINK/.test(bar));
  check('a bar control draws the keyboard focus ring', /useFocusRing\(/.test(bar) && /onFocus=\{/.test(bar) && /onBlur=\{/.test(bar) && /focusStyle/.test(bar));
  check('its focus ring is drawn inside, where the address field cannot cut it off', /offset: -2/.test(bar));
  check('a bar control counts as the opener of the sheet it opens', /notePressed\(ownRef\)/.test(bar) && /ref=\{ownRef\}/.test(bar));
  check('a bar press stays a gesture-handler press, so a swipe from it still changes tabs', /<GesturePressable/.test(bar));
}

console.log('Sheet');
check('Sheet calls setAccessibilityFocus', /setAccessibilityFocus/.test(sheet));
check('Sheet takes returnFocusRef', /returnFocusRef/.test(sheet));
check('Sheet moves focus to its title', /ref=\{titleRef\}/.test(sheet));
check('Sort sheet returns focus to its button', /returnFocusRef=\{sortBtnRef\}/.test(search));
check('IconButton can hand its pressable back for focus return', /pressableRef\?: React\.Ref/.test(iconButton) && /pressableRef=\{pressableRef\}/.test(iconButton));
check('Transfers More sheet returns focus to its button', /returnFocusRef=\{moreRef\}/.test(transfers) && /pressableRef=\{moreRef\}/.test(transfers));

console.log('Search announcements');
check('announces Removed', discoveryCopy.search.recentRemoved({ query: 'Example' }) === 'Removed Example'
  && /announce\(discoveryCopy\.search\.recentRemoved\(\{ query: text \}\)\)/.test(search));
check('the remove button names its recent search', discoveryCopy.search.removeRecent({ query: 'Example' }) === 'Remove Example from recent searches'
  && /onPress=\{\(\) => removeRecent\(r\)\} accessibilityLabel=\{discoveryCopy\.search\.removeRecent\(\{ query: r \}\)\}/.test(search));
check('announces Recent searches cleared', discoveryCopy.search.recentSearchesCleared === 'Recent searches cleared'
  && /announce\(discoveryCopy\.search\.recentSearchesCleared\)/.test(search));
check('announces Searching N sources', discoveryCopy.search.searchingCount(1) === 'Searching 1 source'
  && discoveryCopy.search.searchingCount(2) === 'Searching 2 sources'
  && /announce\(discoveryCopy\.search\.searchingCount\(eligible\.length\)\)/.test(search));
check('announces results and No results', discoveryCopy.search.noResults === 'No results'
  && discoveryCopy.search.results(1) === '1 result' && discoveryCopy.search.results(2) === '2 results'
  && /announce\(shown\.length === 0 \? discoveryCopy\.search\.noResults : discoveryCopy\.search\.results\(shown\.length\)\)/.test(search));
check('announces Hidden for a day', discoveryCopy.search.hiddenForDay === 'Hidden for a day'
  && /announce\(discoveryCopy\.search\.hiddenForDay\)/.test(search));
check('recents card is labelled', discoveryCopy.search.recentSearches === 'Recent searches'
  && /<View style=\{styles\.recentsCard\} accessibilityLabel=\{discoveryCopy\.search\.recentSearches\}/.test(search));
check('fix line is one element', /accessible accessibilityLabel=\{fixLine\}/.test(search));
check('no live region left in search', !/accessibilityLiveRegion/.test(search));
check('category group is a radiogroup', discoveryCopy.search.category === 'Category'
  && /accessibilityRole="radiogroup" accessibilityLabel=\{discoveryCopy\.search\.category\}/.test(search));
check('category chips are radios', /role="radio" label=\{CATEGORY_LABEL/.test(search));
check('recents and fix banner use Reveal', /<Reveal visible=\{showRecents\}>/.test(search) && /<Reveal visible animate=/.test(search));

console.log('Tabs, detail, ticket, chip');
check('TabsSection announces "moved to position"', browserCopy.tabs.moved({ name: 'Search', position: 2, count: 6 }) === 'Search moved to position 2 of 6'
  && /AccessibilityInfo\.announceForAccessibility\(bc\.tabs\.moved\(\{ name: tabsCopy\.names\[id\], position: to \+ 1, count \}\)\)/.test(tabs));
check('peer and tracker keys do not use the render index', !/keyExtractor=\{\(item, i\)/.test(detail) && !/\}-\$\{i\}`/.test(detail));
check('StarTicket burst hidden from a11y', /s\.burst\}[^>]*accessibilityElementsHidden[^>]*no-hide-descendants/.test(ticket));
check('StarTicket text is full strength on light', /dark \? 0\.7 : 1/.test(shell) && /dark \? 0\.8 : 1/.test(shell));
check('Chip has a radio role with checked state', /role\?: 'button' \| 'radio'/.test(chip) && /checked: selected/.test(chip));

console.log('Tokens and motion');
check('every palette has an outline token', (theme.match(/outline: 'rgba\((255, 255, 255|0, 0, 0), 0\.1\)'/g) || []).length === 3);
check('light outline is black 10%', /border: '#DAD9CF'[^\n]*outline: 'rgba\(0, 0, 0, 0\.1\)'/.test(theme));
check('app icon preview uses the outline token', /borderColor: c\.outline/.test(icons));
const scale = Number((theme.match(/pressScale:\s*([0-9.]+)/) || [])[1]);
check(`press scale ${scale} is within 0.95-0.97`, scale >= 0.95 && scale <= 0.97);
check('PressableScale defaults to the token', /scaleTo = motion\.pressScale/.test(press));
const ring = strip(read('components/ui/useFocusRing.ts'));
check('focus ring is a 2 dp colors.focus outline with no layout shift', /outlineColor: colors\.focus/.test(ring) && /FOCUS_RING_WIDTH = 2/.test(ring) && !/borderWidth|elevation|shadow/.test(ring));
check('focus ring goes when the control is disabled', /focused && !disabled/.test(ring));
check('PressableScale, Toggle and SectionHeader draw the focus ring', ['components/ui/PressableScale.tsx', 'components/ui/Toggle.tsx', 'components/ui/SectionHeader.tsx'].every((f) => {
  const src = strip(read(f));
  return /useFocusRing\(/.test(src) && /onFocus=\{/.test(src) && /onBlur=\{/.test(src) && /focusStyle/.test(src);
}));
check('torrent detail retains a labelled underline tab list', /<SegmentedControl variant="underline" options=\{TABS\} value=\{tab\} onChange=\{setTab\} accessibilityLabel=\{transfersCopy\.torrentPage\.detailSection\}/.test(detail) && transfersCopy.torrentPage.detailSection === 'Detail section');
check('SegmentedControl keeps the ring inside its clipped segment', /focusRingOffset=\{-2\}/.test(strip(read('components/ui/SegmentedControl.tsx'))));
{
  // Focus goes back to the opener after every kind of overlay, and a late hand-back never takes focus from a newer one.
  const lp = read('utils/lastPressed.ts');
  check('the shared focus hand-back skips while a newer overlay is up, and that overlay falls back to its control', /export function overlayOpened\(\)/.test(lp) && /export function returnFocusTo\(to: FocusRef \| false \| null \| undefined, overlay\?: number \| null\)/.test(lp) && /if \(!fallbacks\.has\(o\)\) fallbacks\.set\(o, target\)/.test(lp) && /return own\.current \?\? fallback\.current;/.test(lp) && /fallbacks\.set\(lastOverlay, lastReturn\.target\)/.test(lp));
  check('the hand-back keeps refs and reads them when focus moves, skipping a control that is gone', /export type FocusRef = \{ readonly current: unknown \}/.test(lp) && /const fallbacks = new Map<number, FocusRef>\(\)/.test(lp) && /function focusNow\(target: FocusRef\): void \{\s*const node = target\.current;\s*if \(!node\) return;/.test(lp) && /return explicit\?\.current \?\? opener\?\.current \?\? null;/.test(lp));
  check('an overlay announced as coming, or opened since, drops an older hand-back', /export function overlayComing\(ms = COMING_MS\)/.test(lp) && /if \(lastOverlay > seen\) return;/.test(lp) && /const wait = comingUntil - Date\.now\(\);\s*if \(wait > 0\) \{\s*setTimeout\(attempt, wait\);/.test(lp) && /openOverlays\.add\(lastOverlay\);\s*comingUntil = 0;/.test(lp));
  const sw = read('components/browser/TabSwitcher.tsx');
  const gpg = read('components/browser/GroupPage.tsx');
  check('a tab that leaves a group page, or joins a group from the list, hands focus to the page title or the group card', /if \(tab\?\.group !== onPage\) return titleRef\.current;/.test(sw) && /rowRefs\.current\.get\(id\) \?\? \(tab\?\.group \? cardRefs\.current\.get\(tab\.group\) : null\)/.test(sw) && /groups\.removeFromGroup\(id\);\s*returnFocusTo\(tabRowRef\);/.test(sw) && /onRemove=\{removeFromPage\}/.test(sw));
  check('the screen reader\'s menu action on a group page row counts the row as the opener', /notePressed\(mainRef\);\s*onTabMenu\(tab\.id, 'row'\);/.test(gpg) && /return parts\?\.\[menuFrom\.current\] \?\? parts\?\.row \?\? parts\?\.more \?\? titleRef\.current;/.test(sw));
  check('the tab menu waits for the sheet it opens, and never hands focus to the list hidden under a group page', (sw.match(/openNext\(\(\) => /g) || []).length === 3 && !/afterSheetCloses\(\(\) => set(Picker|Sheet)/.test(sw) && /if \(!onPage\) return rowRefs/.test(sw));
  check('a long press also counts as the opener of what it opens', /rest\.onLongPress\s*\?\s*\(e\) => \{\s*notePressed\(ownRef\);/.test(read('components/ui/PressableScale.tsx')));
  check('an explicit null returnFocusRef gives no focus back', /if \(explicit === null\) return false;/.test(lp));
  check('Show Feeds tab gives no focus back to the screen it leaves', /returnFocusRef=\{leaving \? null : undefined\}/.test(read('components/tabs/useOpenFeeds.tsx')));
  check('Sheet uses the shared hand-back with its overlay number', /returnFocusTo\(focusTarget\(returnRef\.current, openerRef\.current\), overlayRef\.current\)/.test(sheet) && !/function returnFocusTo/.test(sheet));
  const cf = read('components/search/CloudflareSolverSheet.tsx');
  check('the Cloudflare check delegates to Sheet for title focus (including next source) and focus hand-back',
    discoveryCopy.search.cloudflareTitle({ provider: 'Source' }) === 'Check Source'
    && /<Sheet\b[\s\S]*?variant="full"/.test(cf)
    && /title=\{discoveryCopy\.search\.cloudflareTitle\(\{ provider: providerName \}\)\}/.test(cf)
    && /returnFocusRef=\{returnFocusRef\}/.test(cf)
    && /focusNode\(titleRef\.current, m\.disabled \? 100 : m\.base \+ 100\)/.test(sheet)
    && /if \(visible && !pendingOpen\.current\) \{\s*focusNode\(titleRef\.current, 100\);\s*\}\s*\}, \[title, visible, focusNode\]\)/.test(sheet));
  const srch = read('app/(tabs)/search.tsx');
  const srcs = read('app/settings/search-providers.tsx');
  check('the Cloudflare check hands focus back itself: Fix, then the sources line, in Search; the "?", row or On tab in Settings', /returnFocusRef=\{fixReturnRef\}/.test(srch) && /return fixBtnRef\.current \?\? noteBtnRef\.current \?\? inputRef\.current;/.test(srch) && !/focusView\(fixBtnRef\.current\)/.test(srch) && /returnFocusRef=\{checkReturnRef\}/.test(srcs) && /return checkBtns\.current\.get\(id\) \?\? onRows\.current\.get\(id\) \?\? onGroupRef\.current;/.test(srcs) && /value: 'on'[^}]*pressableRef: onGroupRef/.test(srcs));
  const bar = read('components/transfers/MessageBar.tsx');
  check('an open message that a swipe hides also has a Hide button', /\{canHide \? <Button label=\{copy\.hide\} variant="ghost" accessibilityLabel=\{copy\.hideOne\} onPress=\{hideByButton\} \/> : null\}/.test(bar));
}
check('progress and count text use tabular-nums', /summary: \{[^}]*tabular-nums/.test(search) && /age: \{[^}]*tabular-nums/.test(row));

const groupStrip = read('components/browser/GroupStrip.tsx');
for (const name of ['tile', 'chip']) {
  check(name + ' uses a high-contrast idle edge', new RegExp(name + ': [{][^}]*borderColor: c[.]borderStrong').test(groupStrip));
}
check('warning captions announce changes', read('components/settings/SettingsParts.tsx').includes("accessibilityLiveRegion={tone === 'warning' ? 'polite' : 'none'}"));
const languages = read('components/subtitles/SubtitleSheet.tsx');
check('subtitle tabs name the list and select languages as tabs', discoveryCopy.search.subtitleTabsLabel === 'Subtitle languages' && /accessibilityRole="tablist" accessibilityLabel=\{discoveryCopy\.search\.subtitleTabsLabel\}/.test(languages) &&
  /label=\{languageName\(code\)\} role="tab"/.test(languages) && /label=\{OTHER_LANGUAGE_TAB\} role="tab"/.test(languages));
const listRow = read('components/ui/ListRow.tsx');
check('settings/VideoSiteUpdates keeps the visible label in the accessible name', read('components/settings/VideoSiteUpdates.tsx').includes('accessibilityLabel={settingsBCopy.videoUpdates.autoUpdateAccessibility}')
  && /autoUpdate: "Update automatically",\s*autoUpdateAccessibility: "Update automatically"/.test(read('constants/settingsBCopy.ts')));
check('disclosures speak and display their expanded state', /accessibilityState=\{[^\n]*expanded/.test(listRow)
  && /expanded \? 'chevron-down' : 'chevron-right'/.test(listRow));
for (const file of ['app/settings/browser-blocklists', 'app/settings/video-sites-sign-in', 'app/settings/search-providers']) {
  const count = file.endsWith('search-providers') ? 2 : 1;
  check(file + ' passes disclosure state', (read(file + '.tsx').match(/expanded=\{/g) ?? []).length >= count);
}
for (const file of ['app/add-download', 'app/download-options', 'app/settings/browser-general', 'app/settings/browser-blocking',
  'components/add/SaveToCard', 'components/detail/PrioritySheet', 'components/browser/StreamSheet']) {
  const groups = read(file + '.tsx').match(/<View[^>]*accessibilityRole="radiogroup"[^>]*>/g) ?? [];
  check(file + ' labels every radio group', groups.length && groups.every(view => view.includes('accessibilityLabel=')));
}
// The accessible name starts with (or is) the words on screen.
for (const [file, label, name, visible, spoken] of [
  ['search/ResultPreviewSheet', 'openPage', 'openSourcePage', discoveryCopy.search.openPage, discoveryCopy.search.openSourcePage],
  ['feeds/RuleEditorSheet', 'skipLabel', 'skipLabel', discoveryCopy.feeds.skipLabel, discoveryCopy.feeds.skipLabel],
]) {
  const group = file.startsWith('search') ? 'search' : 'feeds';
  check(file + ' keeps the visible label in the accessible name', spoken.startsWith(visible)
    && visible === (group === 'search' ? 'Open page' : 'Skip titles with')
    && new RegExp('label=\\{discoveryCopy\\.' + group + '\\.' + label + '\\}[^\\n]*?(\\n[^<]*?)?accessibilityLabel=\\{discoveryCopy\\.' + group + '\\.' + name + '\\}').test(read('components/' + file + '.tsx')));
}
if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
