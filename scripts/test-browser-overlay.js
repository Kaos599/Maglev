#!/usr/bin/env node
process.removeAllListeners('warning');
// Static checks: the browser's controls float over the page, and the download sheets are floating cards.
const fs = require('fs');
const path = require('path');
const { browserCopy } = require('../constants/browserCopy.ts');
const { commonCopy } = require('../constants/commonCopy.ts');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, cond) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}`); }
}
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const styleBlock = (src, key) => {
  const m = src.match(new RegExp(`\\n    ${key}: \\{[\\s\\S]*?\\n    \\},?\\n|\\n    ${key}: \\{[^\\n]*\\},?\\n`));
  return m ? m[0] : '';
};
const HEX = /#[0-9a-fA-F]{3,8}\b/;

const scr = read('app/browser.tsx');
console.log('overlay');
check('no full-width footer bar is left', !/styles\.footer\b/.test(scr) && !/\n    footer: \{/.test(scr));
const overlay = styleBlock(scr, 'overlay');
check('the overlay fills the page area the Found button moves in', /overlay: \{ \.\.\.StyleSheet\.absoluteFill \}/.test(scr));
check('the refused-page banner is drawn above the Found button, so its Dismiss can be pressed, and not over a page that covers it', scr.indexOf('<FilesButton') < scr.indexOf('banners.browser.sslRefused.title') && /\{data\.refused && !pageCovered \?/.test(scr));
check('the Files button and its hint stay off blocked, failed and crashed pages', /\{hasPage && !pageCovered \? \(\s*<View style=\{styles\.overlay\} pointerEvents="box-none">\s*<FilesButton\b/.test(scr));
check('the overlay lets touches through to the page', /styles\.overlay\} pointerEvents="box-none"/.test(scr));
check('the overlay sits inside the body, above the web view', scr.indexOf('<TabWebView') < scr.indexOf('styles.overlay}') && scr.indexOf('styles.overlay}') < scr.indexOf('<FoundTray'));
check('the button gets the one found count and the page in front, and its spoken name gives the count', /found=\{foundCount\}\s+pageUrl=\{page\?\.url \?\? ''\}/.test(scr) && /accessibilityLabel=\{foundTray\.buttonLabel\(found, counts\)\}/.test(read('components/browser/FilesButton.tsx')));

console.log('address and layers');
{
  const idle = read('components/browser/IdleAddress.tsx');
  check('the resting address is one keyboard stop with a focus ring, and Enter starts typing', /<IdleAddress text=\{idleText\} ready=\{ready\} onEdit=\{startEditing\} \/>/.test(scr) && /focusable=\{ready\}\s+onClick=\{edit\}/.test(idle) && /useFocusRing\(\{ disabled: !ready, borderRadius: radius\.sm, offset: -2 \}\)/.test(idle) && /onFocus=\{ring\.onFocus\}/.test(idle) && /onBlur=\{ring\.onBlur\}/.test(idle));
  check('a screen reader still hears the address and can activate it',
    browserCopy.idleAddress.withText({ text: 'maglev.test' }) === 'Address, maglev.test' &&
    browserCopy.idleAddress.empty === 'Address, search or type an address' &&
    /accessibilityLabel=\{text \? bc\.idleAddress\.withText\(\{ text \}\) : bc\.idleAddress\.empty\}/.test(idle) &&
    /actionName === 'activate'\) edit\(\)/.test(idle));
  const at = (s) => scr.indexOf(s);
  check('a page under a blocked, failed or crashed notice is hidden from screen readers', /const pageCovered = !!data\.crashed \|\| \(hasPage && \(!!blockedPage \|\| !!loadError\)\)/.test(scr) && at('{...hiddenWhen(pageCovered)}') > 0 && at('{...hiddenWhen(pageCovered)}') < at('<TabWebView') && at('<StartPage') < at('<BlockedPage'));
  check('everything under the address suggestions is hidden while typing', at('{...hiddenWhen(editing)}') > 0 && at('{...hiddenWhen(editing)}') < at('{...hiddenWhen(pageCovered)}') && at('<FilesButton') < at('<HistorySuggestions'));
  check('the layers that hide are never collapsed, so no web view moves to another parent', (scr.match(/style=\{styles\.layer\} pointerEvents="box-none" collapsable=\{false\} \{\.\.\.hiddenWhen\(/g) || []).length === 2 && /    layer: \{ \.\.\.StyleSheet\.absoluteFill \}/.test(scr));
}

console.log('files button');
const fb = read('components/browser/FilesButton.tsx');
check('the overlay draws the Found button with its remembered spot unless Found is pinned', /<FilesButton\b/.test(scr) && /showButton=\{prefs\.showFilesButton && prefs\.toolbarShortcut !== 'found'\}/.test(scr) && /spot=\{prefs\.filesButtonSpot\}/.test(scr) && /updateBrowserPrefs\(\{ filesButtonSpot \}\)/.test(scr));
check('the button is dragged with a pan and opened with a tap', /usePanGesture\(/.test(fb) && /useTapGesture\(/.test(fb) && /useExclusiveGestures\(pan, tap\)/.test(fb));
check('a hold of 400 ms picks it up; a swipe before that never moves it, also one that covers exactly the touch slop', /activateAfterLongPress: HOLD_MS,\s*minDistance: NEVER_DP,/.test(fb) && /HOLD_MS = 400/.test(fb) && !/activeOffset/.test(fb));
check('held: a tint', /styles\.lifted/.test(fb));
check('a drop snaps to a side and is stored', /pointToSpot\(/.test(fb) && /live\.current\.onMove\(to\)/.test(fb));
check('Reduce Motion: no slide', /useMotion\(\)/.test(fb) && /if \(still\.value\) \{\s*x\.value = at\.x;/.test(fb));
const panCfg = fb.slice(fb.indexOf('usePanGesture({'), fb.indexOf('useTapGesture({'));
check('the drag runs on the UI thread: worklet callbacks, no runOnJS', !/runOnJS/.test(panCfg) && (panCfg.match(/'worklet';/g) || []).length === 3 && /scheduleOnRN\(dropped/.test(panCfg));
const spotSrc = read('utils/browser/filesButton.ts');
check('the spot maths the drag calls are worklets', ['otherSide', 'span', 'spotToPoint', 'clampPoint', 'pointToSpot'].every((n) => new RegExp(`function ${n}\\([^\\n]*\\{\\n\\s*'worklet';`).test(spotSrc)));
check('placement is laid out left to right in every language, the side mirrored in right-to-left', /area: \{ \.\.\.StyleSheet\.absoluteFill, direction: 'ltr' \}/.test(fb) && /const RTL = I18nManager\.isRTL/.test(fb) && /RTL \? \{ side: otherSide\(to\.side\)/.test(fb));
check('the found-files note shows with the button turned off too', /\{hint && rest && placed && !dragging \?/.test(fb) && /const placed = showButton \? ready : !!rest;/.test(fb) && /const startDrag = useCallback\(/.test(fb) && /const dropped = useCallback\(/.test(fb) && !/hint && showButton/.test(fb));
check('screen readers can open and move it', /name: 'activate'/.test(fb) && /name: 'moveSide'/.test(fb) && /accessibilityRole="button"/.test(fb));
check('the screen reader hint only says how to open the list; moves are actions (side, up, down) that announce the result', !/drag|long-press/i.test(read('constants/copy.ts').match(/buttonHint: '[^']*'/)[0]) && /name: 'moveUp'/.test(fb) && /name: 'moveDown'/.test(fb) && /announceForAccessibility\(foundTray\.buttonMoved\[up \? 'up' : 'down'\]\)/.test(fb) && /announceForAccessibility\(foundTray\.buttonMoved\[otherSide\(place\.side\)\]\)/.test(fb));
check('a keyboard reaches the button once, with a focus ring, and Enter opens the list', /focusable\s+onClick=\{onOpen\}/.test(fb) && /useFocusRing\(\{ borderRadius: radius\.md \}\)/.test(fb) && /onFocus=\{ring\.onFocus\}/.test(fb) && /onBlur=\{ring\.onBlur\}/.test(fb) && /styles\.holder, ring\.focusStyle/.test(fb));
check('a screen reader gets one element: the holder has the name, the sign and the number inside are hidden', /<View\s+collapsable=\{false\}\s+pointerEvents="box-only"\s+accessible\s/.test(fb) && (fb.match(/<View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden /g) || []).length === 2);
check('the button is a 48 dp icon with no words, no hex and no shadow', /const FACE = 48;/.test(fb) && /holder: \{ width: FACE, height: FACE/.test(fb) && !/<Button\b/.test(fb) && !HEX.test(fb) && !/shadow|elevation/.test(fb));
check('the sign and its colour come from one table', /<PixelIcon name=\{FOUND_SIGNS\[sign\]\.icon\} size=\{24\} color=\{colors\[FOUND_SIGNS\[sign\]\.color\]\} \/>/.test(fb) && /const sign = foundSign\(counts, found\);/.test(fb));
{
  // The number stands over the corner, and its bottom edge never moves down.
  const tag = fb.match(/const TAG = \{ height: (\d+), bottom: (\d+), side: (\d+) \}/).slice(1).map(Number);
  const max = Number(fb.match(/const TAG_MAX_SCALE = ([\d.]+);/)[1]);
  const icons = read('components/icons.generated.ts');
  // The highest point of an icon's path. The icons use straight lines only.
  const top = (name) => {
    let x = 0, y = 0, start = [0, 0], min = Infinity;
    for (const [, c, args] of icons.match(new RegExp(`"${name}": "([^"]*)"`))[1].matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
      const n = (args.match(/-?[\d.]+/g) || []).map(Number);
      if (c === 'M') { [x, y] = n; start = [x, y]; } else if (c === 'm') { x += n[0]; y += n[1]; start = [x, y]; }
      else if (c === 'H') x = n[0]; else if (c === 'h') x += n[0]; else if (c === 'V') y = n[0]; else if (c === 'v') y += n[0];
      else if (/z/i.test(c)) [x, y] = start; else throw new Error(`${name}: path command ${c}`);
      min = Math.min(min, y);
    }
    return min;
  };
  const tops = ['download', 'pause', 'check', 'warning'].map((n) => (48 - 24) / 2 + top(n));
  check('the number never covers the sign, however tall the text makes it', tops.every((t) => t >= tag[1]) && Math.min(...tops) === 14 && /top: TAG\.bottom - height/.test(fb));
  check('the number is never cut: the button keeps room for it above, with or without one, and beside it the edge margin is wider than what hangs over', /showButton && \{ paddingTop: height - FACE \}/.test(fb) && /buttonHeight = \(fontScale: number\) => FACE \+ tagHeightAt\(fontScale\) - TAG\.bottom;/.test(fb) && /const EDGE = spacing\.md;/.test(fb) && tag[2] < 12);
  check('the button rests at the same distance from both edges, as nothing beside it is part of its size', !/padding(Right|Left|Horizontal|End|Start):/.test(fb.slice(fb.indexOf('styles.group,'), fb.indexOf('groupStyle,'))));
  check('the "Blocking is off" note clears the button and its number at any text size', /bottom: spacing\.md \+ foundButtonHeight \+ spacing\.sm/.test(scr) && /const foundButtonHeight = useFoundButtonHeight\(\);/.test(scr) && !/visitNote: \{[^}]*bottom/.test(scr));
  check('the line height of the number is scaled once, by the phone', /lineHeight: TAG\.height/.test(fb) && !/lineHeight: height/.test(fb));

  const styleOf = (name) => fb.match(new RegExp(`\\n    ${name}: \\{([^\\n]*)\\}`))[1];
  check('"99+" at the largest size still fits the button and its margin',
    /<Text style=\{styles\.tagText\} numberOfLines=\{1\} maxFontSizeMultiplier=\{TAG_MAX_SCALE\}/.test(fb) &&
    /paddingHorizontal: spacing\.xs \+ 1,/.test(styleOf('tag')) &&
    /fontSize: type\.size\.sm,/.test(styleOf('tagText')) &&
    3 * 0.66 * 12 * max + 10 <= 48 + tag[2]);
  check('the 48 dp square, its focus ring and its lifted tint share the same corners',
    ['holder', 'face', 'lifted'].every((name) => /borderRadius: radius\.md\b/.test(styleOf(name))) &&
    /width: FACE, height: FACE/.test(styleOf('face')));
  check('the count hugs the top right corner with at most 5 dp above and 3 dp beside the face at default size',
    /borderRadius: radius\.sm\b/.test(styleOf('tag')) && /right: -TAG\.side\b/.test(styleOf('tag')) &&
    tag[0] >= 18 && tag[0] - tag[1] <= 5 && tag[2] <= 3);
  check('the grey count and the button keep their plain surfaces without borders or accent tints', ['face', 'tag', 'tagTint', 'lifted'].every((n) => !/border(Width|Color)|outline/.test(styleOf(n))) && ['face', 'tag', 'tagTint', 'tagText'].every((n) => !/accent/i.test(styleOf(n))) && ['face', 'tag'].every((n) => /backgroundColor: c\.surfaceRaised/.test(styleOf(n))) && /backgroundColor: alpha\(c\.text, 0\.16\)/.test(styleOf('tagTint')) && /color: c\.text,/.test(styleOf('tagText')));
  check('the line shows only a known percent', /if \(percent === null\) return null;/.test(fb) && /sign === 'downloading' \? <ProgressLine/.test(fb));
}
check('the setting row exists in Found files', /prefs\.showFilesButton/.test(read('app/settings/browser-more.tsx')));
const menuStart = scr.indexOf('<IconActionRow');
const menuRow = scr.slice(menuStart, scr.indexOf('/>', scr.indexOf(']}', menuStart)));
check('menu icon row: Bookmark, Reload, Share, Block ads, Found in that order; no Back or Forward', ['bookmark', 'reload', 'share', 'ads', 'files'].every((k, n, a) => menuRow.includes(`key: '${k}'`) && (n === 0 || menuRow.indexOf(`key: '${a[n - 1]}'`) < menuRow.indexOf(`key: '${k}'`))) && !/key: 'back'|key: 'forward'/.test(menuRow));
const cookieRow = /<ListRow\s+icon="browser"\s+title=\{pageMenuCopy\.siteCookies\}[\s\S]*?\/>\s*\) : null\}/.exec(scr)?.[0] ?? '';
check('Allow cookies from other sites is in Site controls and says which site it is for',
  /menuSection === 'site' && hasPage[\s\S]*?title=\{pageMenuCopy\.siteCookies\}/.test(scr) && /siteCookiesOn\(cookieSite\)/.test(cookieRow) && /siteCookiesOff/.test(cookieRow));
check('that switch is hidden where it would do nothing: every site allowed, or a tab opened for a sign-in or a check',
  /const cookieSwitch = [^;]*isWebPage[^;]*prefs\.blockThirdPartyCookies && !isOpenedUp\(activeId\)/.test(scr));
{
  // The expression itself, on each kind of tab.
  const src = (scr.match(/const cookieSwitch = ([^;]+);/) || [])[1] || 'null';
  const shown = ({ privateOn, normalTab, openedUp }) => new Function('pageHost', 'isWebPage', 'prefs', 'isOpenedUp', 'activeId', 'privateTab', `return ${src};`)(
    'files.test', true, { blockThirdPartyCookies: true, privateBrowsing: privateOn }, () => openedUp, 't', privateOn && !normalTab);
  check('a tab of your own has the switch, private or not', shown({ privateOn: false }) === true && shown({ privateOn: true }) === true);
  check('and so has the page of a download the site only refused', shown({ privateOn: false, normalTab: true }) === true);
  check('but not with private browsing on: that tab is a normal one, so the choice would be saved for good', shown({ privateOn: true, normalTab: true }) === false);
  check('a page opened for a sign-in never has it', !shown({ privateOn: false, normalTab: true, openedUp: true }) && !shown({ privateOn: true, normalTab: true, openedUp: true }));
}
check('it reloads once, after the menu has closed', /toggleSiteCookies\(\);\s*closeSiteSettings\(\);/.test(scr) && /cookiesAllowedIn\(r\.id\) !== r\.cookies/.test(scr));
check('in Site settings the cookie switch has a heading of its own, with ad blocking off too',
  /\{onToggleCookies \? \(\s*<>\s*<Text style=\{styles\.section\} accessibilityRole="header">\s*\{c\.cookiesSection\}\s*<\/Text>\s*<ListRow\s+icon="browser"\s+title=\{pageMenuCopy\.siteCookies\}/.test(read('components/browser/SiteSettingsSheet.tsx')));
check('sign-in tabs are left as they were', /blockThirdPartyCookies=\{prefs\.blockThirdPartyCookies && !isOpenedUp\(t\.id\)\}/.test(scr) && /crossSiteAllowHosts=\{crossSiteHosts\(t\.id, prefs\.privateBrowsing && !signInForTab\(t\.id\), prefs\.crossSiteAllowHosts\)\}/.test(scr));
check('menu Block ads reuses the site switch and its reload', /onPress: toggleAdsFromMenu/.test(menuRow) && /toggleAds\(\);\s*closeSiteSettings\(\);/.test(scr));
check('Forward is a row shown only with a page ahead', /page\?\.canGoForward \? \(\s*<ListRow\s+icon="forward"/.test(scr));
check('the blocked count is not an overlay pill', !/blockedPill/.test(scr));
check('the blocked count shows in Site settings (ads toggle subtitle) and in the menu summary', /adsBlockedCount > 0 \? c\.blockedOnPage\(adsBlockedCount\)/.test(read('components/browser/SiteSettingsSheet.tsx')) && /blockedHereTotal > 0 \? pageMenuCopy\.blockedHere\(blockedHereTotal\)/.test(scr));
check('the separate hint has a card background and a hairline border', /backgroundColor: c\.surface,/.test(styleBlock(fb, 'hint')) && /borderWidth: 1/.test(styleBlock(fb, 'hint')));

console.log('floating sheets');
const fl = read('components/browser/FloatingSheet.tsx');
const sh = read('components/ui/Sheet.tsx');
check('FloatingSheet takes the same props as Sheet', ['visible', 'onClose', 'title', 'subtitle', 'children', 'testID', 'returnFocusRef'].every((p) => new RegExp(`\\b${p}\\??:`).test(fl.split('export function FloatingSheet')[0])));
check('FloatingSheet wraps Sheet with variant="floating" and no raw Modal', /<Sheet\b[\s\S]*?variant="floating"/.test(fl) && !/<Modal\b/.test(fl));
check('Sheet floating variant is inset 16 px with radius.xl corners and sits above the bottom inset', /paddingHorizontal: spacing\.lg/.test(sh) && /borderRadius: radius\.xl/.test(sh) && /const bottomMargin = isFloating \? \(kb > 0 \? spacing\.lg : Math\.max\(insets\.bottom, spacing\.lg\)\) : 0/.test(sh) && /marginBottom: bottomMargin/.test(sh));
check('Sheet closes from the scrim and from Back', /onPress=\{onClose\}/.test(sh) && commonCopy.actions.close === 'Close' && /accessibilityLabel=\{commonCopy\.actions\.close\}/.test(sh) && /onRequestClose=\{\(\) => \{\s*if \(!onBack\?\.\(\)\) onClose\(\);\s*\}\}/.test(sh));
check('Sheet follows its content height and moves TalkBack focus', /setAccessibilityFocus/.test(sh) && /accessibilityViewIsModal/.test(sh));
check('Sheet honours reduce motion', /m\.disabled/.test(sh));
{
  const strip = (sh.match(/<GestureDetector gesture=\{pan\}>([\s\S]*?)<\/GestureDetector>/) || [])[1] || '';
  check('Sheet drag to close has one detector, on the handle and title strip only', (sh.match(/<GestureDetector\b/g) || []).length === 1 && /grabber/.test(strip) && /styles\.title/.test(strip));
  check('Sheet body (scroll view, children, footer) has no close gesture', strip !== '' && !/children|ScrollView|footer/.test(strip) && (sh.match(/usePanGesture\(/g) || []).length === 1);
}
check('a canceled gesture never dismisses', /if \(!e\.canceled && shouldDismissSheet\(/.test(sh));
check('Sheet hands TalkBack focus back to its opener once it is gone', /recentlyPressed\(\)/.test(sh) && /overlayOpened\(\)/.test(sh) && /returnFocusTo\(focusTarget\(returnRef\.current, openerRef\.current\), overlayRef\.current\)/.test(sh) && /scheduleOnRN\(unmount\)/.test(sh));
// A card that opens by itself must not send focus to whatever was pressed last.
for (const [f, re] of [['components/browser/PopupCard.tsx', /<FloatingSheet[^>]*returnFocusRef=\{null\}/], ['components/HighlightSheet.tsx', /returnFocusRef=\{null\}/]]) {
  check(`${f} opens by itself and gives no focus back`, re.test(read(f)));
}
check('FoundDownload cards give no focus back', (read('components/browser/FoundDownload.tsx').match(/<FloatingSheet[^>]*returnFocusRef=\{null\}/g) || []).length === 2);
{
  // Reordering a group by drag has a tap and keyboard way too: each row's ⋮ opens the tab menu with Move up and Move down.
  const gp = read('components/browser/GroupPage.tsx');
  const tm = read('components/browser/TabMenu.tsx');
  const sw = read('components/browser/TabSwitcher.tsx');
  const preview = read('components/browser/TabPreviewCard.tsx');
  check('a group card has a ⋮ button that opens its tab menu and says its position',
    /onMore=\{\(\) => onTabMenu\(tab.id, 'more'\)\}/.test(gp) &&
    /moreLabel=\{G\.tabMenuLabel\(title, index \+ 1, count\)\}/.test(gp) &&
    /<IconButton\s+icon="more"\s+accessibilityLabel=\{moreLabel\}[\s\S]{0,100}onPress=\{onMore\}/.test(preview));
  check('the tab menu offers Move up and Move down when given them', /onMoveUp \? <ListRow icon="arrow-up" title=\{G\.moveUp\}/.test(tm) && /onMoveDown \? <ListRow icon="arrow-down" title=\{G\.moveDown\}/.test(tm));
  check('the tab switcher moves the tab in its group from the menu, and announces nothing over the focus hand-back', /onMoveUp=\{menuAt > 0 \?/.test(sw) && /groups\.moveInGroup\(tab\.id, to\)/.test(sw) && !/announceForAccessibility/.test(sw));
  check('the tab menu and the group picker hand focus back to the tab row as it is now, found by tab id', /rowRefs\.current\.set\(item\.id, node\)/.test(sw) && (sw.match(/returnFocusRef=\{tabRowRef\}/g) || []).length === 2 && /returnFocusRef=\{returnFocusRef\}/.test(tm) && /returnFocusRef=\{returnFocusRef\}/.test(read('components/browser/GroupPicker.tsx')));
}
check('FloatingSheet has no hex colour and no shadow', !HEX.test(fl) && !/shadow|elevation/.test(fl));
check('the quiet note row uses a PixelIcon and has no tinted fill', /<PixelIcon name=\{warn \? 'warning' : 'about'\}/.test(fl) && !/alpha\(/.test(fl));
check('FloatingSheet keeps NoteRow and afterSheetCloses exports', /export function NoteRow\b/.test(fl) && /export function afterSheetCloses\b/.test(fl));
check('Sheet itself is untouched in kind: still exports Sheet', /export function Sheet\b/.test(sh));

for (const f of ['FoundDownload', 'StreamSheet', 'BatchSheet']) {
  const src = read(`components/browser/${f}.tsx`);
  check(`${f} uses FloatingSheet`, /<FloatingSheet visible/.test(src) && /from '\.\/FloatingSheet'/.test(src));
  check(`${f} no longer uses the bottom Sheet`, !/<Sheet\b/.test(src) && !/\bSheet \}|, Sheet\b/.test(src.replace(/FloatingSheet/g, '')));
  check(`${f} has no tone="info" banner`, !/tone="info"/.test(src));
  // The no-space banner is NoSpaceBanner, a danger Banner of its own.
  check(`${f} keeps its warning/danger banners`, /tone="danger"|<NoSpaceBanner /.test(src));
  check(`${f} has no hex colour`, !HEX.test(src));
}


console.log('notices');
const host = fs.readFileSync(path.join(root, 'components/ui/NoticeHost.tsx'), 'utf8');
const banner = fs.readFileSync(path.join(root, 'components/ui/Banner.tsx'), 'utf8');
check('notices use the neutral card tone, not the cyan info tint', /tone="neutral"/.test(host) && !/tone="info"/.test(host));
check('the neutral tone is a solid card (surface + border)', /tone === 'neutral' \? \{ backgroundColor: colors\.surface, borderColor: colors\.border \}/.test(banner));
for (const f of ['FoundDownload', 'StreamSheet']) {
  const src = fs.readFileSync(path.join(root, `components/browser/${f}.tsx`), 'utf8');
  const i = src.indexOf('notices.browser.addedToTransfers');
  const before = src.slice(Math.max(0, i - 260), i);
  check(`${f}: "Added to Transfers." is raised after the sheet closes`, i > 0 && /afterSheetCloses\(\(\) => showNotice\(\{ message: notices\.browser\.addedToTransfers/.test(src) && /onClose|onStarted/.test(before));
}

(async () => {
  console.log('files button spot');
  const s = await import('../utils/browser/filesButton.ts');
  const prefs = await import('../utils/prefs/browser.ts');
  const area = { w: 400, h: 600 };
  const size = { w: 120, h: 44 };
  const d = prefs.defaultBrowserPrefs();
  check('on by default, bottom right', d.showFilesButton === true && d.filesButtonSpot.side === 'right' && d.filesButtonSpot.y === 1);
  check('a missing or bad value reads as on, bottom right', prefs.normalizeBrowserPrefs({ filesButtonSpot: { side: 'up', y: 'x' } }).showFilesButton === true && JSON.stringify(prefs.normalizeBrowserPrefs({ filesButtonSpot: { side: 'up', y: 'x' } }).filesButtonSpot) === '{"side":"right","y":1}');
  check('off and a left spot survive a parse', prefs.normalizeBrowserPrefs({ showFilesButton: false, filesButtonSpot: { side: 'left', y: 0.25 } }).showFilesButton === false && prefs.normalizeBrowserPrefs({ filesButtonSpot: { side: 'left', y: 0.25 } }).filesButtonSpot.y === 0.25);
  check('Say when files are found: on by default, a missing or bad value reads as on, off survives a parse', d.sayFilesFound === true && prefs.normalizeBrowserPrefs({}).sayFilesFound === true && prefs.normalizeBrowserPrefs({ sayFilesFound: 'x' }).sayFilesFound === true && prefs.normalizeBrowserPrefs({ sayFilesFound: false }).sayFilesFound === false);
  check('Say when files are found has a row in Found files', /value=\{prefs\.sayFilesFound\}/.test(read('app/settings/browser-more.tsx')) && /setPrefs\(\{ sayFilesFound \}\)/.test(read('app/settings/browser-more.tsx')));
  check('a height outside 0..1 is clamped', s.normalizeFilesButtonSpot({ side: 'left', y: 7 }).y === 1 && s.normalizeFilesButtonSpot({ y: -2 }).y === 0);
  const br = s.spotToPoint({ side: 'right', y: 1 }, area, size, 12);
  check('bottom right sits 12 px in from both edges', br.x === 400 - 120 - 12 && br.y === 600 - 44 - 12);
  check('a drop left of the middle snaps left', s.pointToSpot(100, 300, area, size, 12, 1).side === 'left' && s.pointToSpot(200, 300, area, size, 12, 1).side === 'right');
  const back = s.spotToPoint(s.pointToSpot(250, 200, area, size, 12, 1), area, size, 12);
  check('a drop keeps its height', Math.abs(back.y - 200) < 1 && back.x === 268);
  const c = s.clampPoint(-50, 900, area, size, 12);
  check('a drag never leaves the page area', c.x === 12 && c.y === 600 - 44 - 12);
  const kb = s.spotToPoint({ side: 'right', y: 1 }, { w: 400, h: 300 }, size, 12);
  check('a smaller page area (keyboard open) keeps the button inside it', kb.y + 44 <= 300 - 12);
  const flat = { w: 400, h: 60 };
  check('with no free height a drop keeps the saved height', s.pointToSpot(300, 8, flat, size, 12, 0.4).y === 0.4 && s.pointToSpot(300, 8, flat, size, 12, 0.4).side === 'right');
  const tight = s.spotToPoint({ side: 'right', y: 1 }, flat, size, 12);
  const tc = s.clampPoint(500, 500, flat, size, 12);
  check('a page area too short for the margins still keeps the button inside', tight.y >= 0 && tight.y + 44 <= 60 && tc.y + 44 <= 60 && tc.x + 120 <= 400);
  // Moving it needs no drag: Settings has the same places as chips.
  const places = s.FILES_BUTTON_PLACES;
  check('six places, each the spot it names', places.length === 6 && JSON.stringify(s.spotForPlace('top-left', false)) === '{"side":"left","y":0}' && JSON.stringify(s.spotForPlace('middle-right', false)) === '{"side":"right","y":0.5}');
  check('the default is the bottom right chip', s.placeOfSpot(s.DEFAULT_FILES_BUTTON_SPOT, false) === 'bottom-right');
  check('every place reads back as itself, in both directions of text', places.every((p) => [false, true].every((rtl) => s.placeOfSpot(s.spotForPlace(p, rtl), rtl) === p)));
  check('in a right-to-left language a chip names the side seen on screen', s.spotForPlace('top-left', true).side === 'right');
  check('a height it was dragged to matches no chip', s.placeOfSpot({ side: 'left', y: 0.37 }, false) === null);
  const more = read('app/settings/browser-more.tsx');
  check('Settings always offers the places: with the button off they still move the note about found files, and settings search finds them', /<ChipGroup\s+label=\{c\.filesButtonPlace\}/.test(more) && !/prefs\.showFilesButton (\?|&&)/.test(more) && /caption=\{c\.filesButtonPlaceCaption\}/.test(more) && /value=\{placeOfSpot\(prefs\.filesButtonSpot, I18nManager\.isRTL\)\}/.test(more) && /spotForPlace\(place, I18nManager\.isRTL\)/.test(more));
  check('the other side of left is right', s.otherSide('left') === 'right' && s.otherSide('right') === 'left');
  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log('\nall ok');
})();
