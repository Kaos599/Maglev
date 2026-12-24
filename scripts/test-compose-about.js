#!/usr/bin/env node
/**
 * Parity between the Compose Settings › About screen and the React Native sources it ports:
 *
 * - the copy: every string in AboutCopy.kt is the same text as the React Native literal, and
 *   every string the ported screen shows is in AboutCopy.kt (no second copy in AboutScreen.kt);
 * - the structure: the same rows, sections and order as app/settings/about.tsx;
 * - the one source: the crash log key, the entry cap, the redaction passes and the bug form match
 *   utils/crashLog.ts and utils/update/check.ts, and the update row still waits on US55;
 * - the accessibility: the hints, the footer's one label and the external accessory;
 * - the wiring: the screen is registered for /settings/about.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose and never executes Kotlin. The pure logic is executed by AboutLogicTest
 * and AboutCrashLogTest through scripts/test-compose-about-jvm.js, which this does not replace.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ABOUT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/about';
const ABOUT_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/about';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

// --- the two sides ------------------------------------------------------------------------------

const aboutTsx = read('app/settings/about.tsx');
const aboutCopyTs = read('constants/aboutCopy.ts');
const copyTs = read('constants/copy.ts');
const starTicketTs = read('components/settings/StarTicket.tsx');
const crashLogTs = read('utils/crashLog.ts');
const checkTs = read('utils/update/check.ts');
const rn = [aboutTsx, aboutCopyTs, copyTs, starTicketTs, crashLogTs, checkTs].join('\n');

const copyKt = read(`${ABOUT}/AboutCopy.kt`);
const logicKt = read(`${ABOUT}/AboutLogic.kt`);
const crashKt = read(`${ABOUT}/AboutCrashLog.kt`);
const screenKt = read(`${ABOUT}/AboutScreen.kt`);
const partsKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/SettingsParts.kt');
const pageKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/SettingsPage.kt');
const screensKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
const kt = [copyKt, logicKt, crashKt, screenKt, partsKt].join('\n');

/** `const val NAME = "value"` from the copy file, unescaped. */
function kotlinConst(name) {
  const m = new RegExp(`const val ${name} =\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(copyKt);
  return m ? m[1].replace(/\\"/g, '"').replace(/\\$/g, '$') : null;
}

const norm = (s) => s.replace(/`/g, '').replace(/\$\{[^}]+\}/g, '{}').replace(/\$\w+/g, '{}');

// --- the copy, one string at a time --------------------------------------------------------------

console.log('Copy: every About string is the React Native text');
// [Kotlin constant, the React Native value]. Every literal `const val` in AboutCopy.kt has to be
// here, so a new string cannot skip the contract.
const COPY = [
  ['pageTitle', 'About'],
  ['brandLabel', 'Maglev'],
  ['tagline', 'Downloads almost any link: videos, files, magnets and torrents.'],
  ['repoUrl', 'https://github.com/Kaos599/Maglev'],
  ['redditUrl', 'https://www.reddit.com/r/MaglevDownloader/'],
  ['upiId', 'dayal.28@superyes'],
  ['help', 'Help'],
  ['community', 'Community'],
  ['legal', 'Legal'],
  ['websiteTitle', 'Website'],
  ['websiteHint', 'Opens the Maglev website in your browser'],
  ['privacyTitle', 'Privacy policy'],
  ['privacyHint', 'Opens the privacy policy in your browser'],
  ['redditTitle', 'Reddit community'],
  ['redditSubtitle', 'r/MaglevDownloader'],
  ['redditHint', 'Opens the Maglev community on Reddit'],
  ['builtByTitle', 'Built by Kaos'],
  ['builtBySubtitle', 'Source code on GitHub'],
  ['builtByHint', 'Opens the Maglev source code on GitHub'],
  ['licenceTitle', 'Open-source license'],
  ['licenceValue', 'GPL-3.0'],
  ['licenceHint', 'Opens the license page'],
  ['releaseNotes', 'Release notes'],
  ['reportTitle', 'Report a bug'],
  ['reportSubtitle', 'Opens GitHub'],
  ['issuesUrl', 'https://github.com/Kaos599/Maglev/issues/new'],
  ['openFailed', "Couldn't open that link. Try again in a browser."],
  ['crashCopy', 'Copy crash report'],
  ['crashCopySlow', 'Copy slow start report'],
  ['crashSubtitle', 'Saved on this phone only. Nothing is sent.'],
  ['crashClear', 'Clear crash log'],
  ['crashClearSlow', 'Clear slow start notes'],
  ['debugLogTitle', 'Export debug log'],
  ['debugLogSubtitle', 'For bug reports'],
  ['debugLogDialogTitle', 'Share debug log?'],
  ['debugLogDialogBody', 'The log can include file names and website addresses. Send it only to someone you trust.'],
  ['debugLogShare', 'Share'],
  ['debugLogCancel', 'Cancel'],
  ['debugLogFailed', "Couldn't make the debug log."],
  ['supportTitle', 'Support Maglev'],
  ['supportSubtitle', 'Help keep it free and ad-free'],
  ['supportHint', 'Opens the ways to support Maglev'],
  ['supportSheetTitle', 'Support Maglev'],
  ['supportIntro', 'Maglev is free and open source, with no ads and no paid version. Support pays for the time that goes into fixing bugs, testing on real phones and building what people ask for.'],
  ['sponsorsTitle', 'GitHub Sponsors'],
  ['sponsorsSubtitle', 'Monthly or one-time'],
  ['sponsorsHint', 'Opens GitHub Sponsors'],
  ['sponsorsUrl', 'https://github.com/sponsors/Kaos599'],
  ['kofiTitle', 'Ko-fi'],
  ['kofiSubtitle', 'One-time tips'],
  ['kofiHint', 'Opens Ko-fi'],
  ['kofiUrl', 'https://ko-fi.com/kaos599'],
  ['supportLinkCopied', "Couldn't open the link. Link copied."],
  ['upiTitle', 'UPI'],
  ['upiSubtitle', 'Scan the code or copy the ID'],
  ['upiHint', 'Shows the UPI code and ID'],
  ['upiBack', 'Back'],
  ['upiBackHint', 'Returns to the support options'],
  ['upiCopied', 'ID copied'],
  ['upiCopy', 'Copy ID'],
  ['upiNote', 'Scan this code or copy the ID into your payment app.'],
  ['engineUnknown', 'Unavailable'],
  ['engineDash', '—'],
  ['crashReportTitle', 'Maglev crash report'],
  ['crashReportSlowTitle', 'Maglev slow start report'],
];
const declared = [...copyKt.matchAll(/const val (\w+) =\s*"((?:[^"\\]|\\.)*)"/g)].filter((m) => !m[2].includes('$')).map((m) => m[1]);
const mapped = COPY.map(([name]) => name);
check(`every literal constant is in the contract (${declared.length})`, declared.every((n) => mapped.includes(n)), declared.filter((n) => !mapped.includes(n)).join(', '));
check('the contract names no constant the copy file lost', mapped.every((n) => declared.includes(n)), mapped.filter((n) => !declared.includes(n)).join(', '));
for (const [name, value] of COPY) {
  const got = kotlinConst(name);
  check(`${name} is the same text`, got === value && rn.includes(value), got === value ? 'not in the RN sources' : `Kotlin: ${JSON.stringify(got)}`);
}

// Functions and templates: the React Native template and the Kotlin expression normalise to the
// same shape, with ${name} and $name both written {name}.
console.log('Copy: the templates render the same');
const TEMPLATES = [
  ['updateAvailable', /fun updateAvailable\(version: String\) = "([^"]+)"/, /available: \(version: string\) => `([^`]+)`/],
  ['versionLine', /fun versionLine\(appVersion: String, engine: String\) = "([^"]+)"/, /(`Version \$\{appVersion\} · \$\{engine\}`)/],
  ['versionA11y', /fun versionA11y\(appVersion: String\) = "([^"]+)"/, /(`Version \$\{appVersion\}\. Opens Updates`)/],
  ['supportLinkFailed', /fun supportLinkFailed\(url: String\) = "([^"]+)"/, /linkFailed: \(url: string\) => `([^`]+)`/],
  ['reportAppVersion', /fun reportAppVersion\(version: String\) = "([^"]+)"/, /(`App version: \$\{env\.appVersion\}`)/],
  ['reportAndroid', /fun reportAndroid\(android: String\) = "([^"]+)"/, /(`Android: \$\{env\.androidVersion\}`)/],
  ['reportDevice', /fun reportDevice\(device: String\) = "([^"]+)"/, /(`Device: \$\{env\.deviceModel\}`)/],
  ['reportCrashes', /fun reportCrashes\(count: Int\) = "([^"]+)"/, /(`Crashes: \$\{crashes\}`)/],
  ['reportSlowStarts', /fun reportSlowStarts\(count: Int\) = "([^"]+)"/, /(`Slow starts: \$\{slow\}`)/],
  ['reportVersion', /fun reportVersion\(version: String\) = "([^"]+)"/, /(`Version: \$\{c\.appVersion\}`)/],
];
for (const [name, ktRe, rnRe] of TEMPLATES) {
  const k = ktRe.exec(copyKt);
  const r = rnRe.exec(rn);
  check(`${name} is the same template`, !!k && !!r && norm(k[1]) === norm(r[1]), k && r ? `${norm(k[1])} vs ${norm(r[1])}` : 'missing on one side');
}

// The pieces assembled from conditionals, checked as shared fragments.
const FRAGMENTS = [
  ['the entry number', '#${i + 1} ', '"#$index '],
  ['the slow start tag', "'Slow start '", 'Slow start '],
  ['the entry time', '${c.time}', '$time'],
  ['the fatal tag', "' (fatal)'", '(fatal)'],
  ['the screen label', 'Screen: ', 'Screen: '],
  ['the caught-by label', '  Caught by: ', '  Caught by: '],
  ['an unknown screen', "|| 'unknown'", 'ifEmpty { "unknown" }'],
];
for (const [name, rnPart, ktPart] of FRAGMENTS) {
  check(`the report keeps ${name}`, rn.includes(rnPart) && (kt.includes(ktPart) || logicKt.includes(ktPart)), `${rnPart} / ${ktPart}`);
}

// Every leaf of aboutExtrasCopy is ported or documented: the RN screen tree and the Kotlin copy
// cannot drift apart by one side adding a key. The object is evaluated (its import removed) so
// the check sees the real nested keys, not a hand-kept list.
console.log('Copy: every aboutExtrasCopy key is ported or documented');
function aboutExtras() {
  let src = aboutCopyTs.replace(/^import .*$/m, '').replace(/export const/g, 'const').replace(/ as const/g, '').replace(/:\s*(string|number|boolean)\b/g, '');
  return new Function('REPO_URL', `${src}; return aboutExtrasCopy;`)('https://github.com/Kaos599/Maglev');
}
function flatten(value, prefix = '', out = []) {
  for (const [key, each] of Object.entries(value)) {
    const p = prefix ? `${prefix}.${key}` : key;
    if (each && typeof each === 'object') flatten(each, p, out);
    else out.push([p, each]);
  }
  return out;
}
const PORTED_KEYS = {
  'aboutExtrasCopy.tagline': 'tagline',
  'aboutExtrasCopy.licence.title': 'licenceTitle',
  'aboutExtrasCopy.licence.value': 'licenceValue',
  'aboutExtrasCopy.licence.hint': 'licenceHint',
  'aboutExtrasCopy.website.title': 'websiteTitle',
  'aboutExtrasCopy.website.hint': 'websiteHint',
  'aboutExtrasCopy.privacy.title': 'privacyTitle',
  'aboutExtrasCopy.privacy.hint': 'privacyHint',
  'aboutExtrasCopy.reddit.title': 'redditTitle',
  'aboutExtrasCopy.reddit.subtitle': 'redditSubtitle',
  'aboutExtrasCopy.reddit.hint': 'redditHint',
  'aboutExtrasCopy.sections.help': 'help',
  'aboutExtrasCopy.sections.community': 'community',
  'aboutExtrasCopy.sections.legal': 'legal',
  'aboutExtrasCopy.releaseNotes': 'releaseNotes',
  'aboutExtrasCopy.openFailed': 'openFailed',
  'aboutExtrasCopy.debugLog.title': 'debugLogTitle',
  'aboutExtrasCopy.debugLog.subtitle': 'debugLogSubtitle',
  'aboutExtrasCopy.debugLog.dialogTitle': 'debugLogDialogTitle',
  'aboutExtrasCopy.debugLog.dialogBody': 'debugLogDialogBody',
  'aboutExtrasCopy.debugLog.share': 'debugLogShare',
  'aboutExtrasCopy.debugLog.cancel': 'debugLogCancel',
  'aboutExtrasCopy.debugLog.failed': 'debugLogFailed',
  'aboutExtrasCopy.support.row.title': 'supportTitle',
  'aboutExtrasCopy.support.row.subtitle': 'supportSubtitle',
  'aboutExtrasCopy.support.row.hint': 'supportHint',
  'aboutExtrasCopy.support.sheetTitle': 'supportSheetTitle',
  'aboutExtrasCopy.support.intro': 'supportIntro',
  'aboutExtrasCopy.support.sponsors.title': 'sponsorsTitle',
  'aboutExtrasCopy.support.sponsors.subtitle': 'sponsorsSubtitle',
  'aboutExtrasCopy.support.sponsors.hint': 'sponsorsHint',
  'aboutExtrasCopy.support.sponsors.linkCopied': 'supportLinkCopied',
  'aboutExtrasCopy.support.sponsors.linkFailed': 'supportLinkFailed',
  'aboutExtrasCopy.support.kofi.title': 'kofiTitle',
  'aboutExtrasCopy.support.kofi.subtitle': 'kofiSubtitle',
  'aboutExtrasCopy.support.kofi.hint': 'kofiHint',
  'aboutExtrasCopy.support.kofi.linkCopied': 'supportLinkCopied',
  'aboutExtrasCopy.support.kofi.linkFailed': 'supportLinkFailed',
  'aboutExtrasCopy.support.upi.title': 'upiTitle',
  'aboutExtrasCopy.support.upi.subtitle': 'upiSubtitle',
  'aboutExtrasCopy.support.upi.hint': 'upiHint',
  'aboutExtrasCopy.support.upi.back': 'upiBack',
  'aboutExtrasCopy.support.upi.backHint': 'upiBackHint',
  'aboutExtrasCopy.support.upi.copied': 'upiCopied',
  'aboutExtrasCopy.support.upi.copyFailed': 'upiCopyFailed',
  'aboutExtrasCopy.support.upi.copy': 'upiCopy',
  'aboutExtrasCopy.support.upi.note': 'upiNote',
};
const DOCUMENTED_KEYS = {
  'aboutExtrasCopy.carousel': 'the About carousel, not ported',
  'aboutExtrasCopy.support.ticket': 'the support ticket, not ported',
  'aboutExtrasCopy.support.upi.qrLabel': 'the UPI QR image, not ported',
  'aboutExtrasCopy.licences': 'the Licenses screen (US40)',
  'aboutExtrasCopy.notes': "the What's new screen (US59)",
  'aboutExtrasCopy.releaseNotesFor': "the What's new screen (US59)",
};
const leaves = flatten(aboutExtras(), 'aboutExtrasCopy');
for (const [key, value] of leaves) {
  const ktName = PORTED_KEYS[key];
  const documented = Object.keys(DOCUMENTED_KEYS).find((p) => key === p || key.startsWith(`${p}.`));
  if (ktName) {
    // A function leaf (a template) is proved by the template checks below, not by equality here.
    const isKtFun = new RegExp(`fun ${ktName}\\(`).test(copyKt);
    const same = typeof value === 'function' || isKtFun ? true : kotlinConst(ktName) === value;
    check(`${key} → ${ktName}`, same, typeof value === 'function' || isKtFun ? '' : `${JSON.stringify(value)} vs ${JSON.stringify(kotlinConst(ktName))}`);
  } else {
    check(`${key} is documented (${documented ? DOCUMENTED_KEYS[documented] : 'MISSING'})`, !!documented);
  }
}
const leafKeys = leaves.map(([key]) => key);
check('the ported-key map is not stale', Object.keys(PORTED_KEYS).every((key) => leafKeys.includes(key)), Object.keys(PORTED_KEYS).filter((key) => !leafKeys.includes(key)).join(', '));


// Computed constants: the Kotlin expression and the React Native expression build the same value.
console.log('Copy: the computed values');
check('licenceUrl is REPO_URL + /blob/main/LICENSE',
  /const val licenceUrl = "\$repoUrl\/blob\/main\/LICENSE"/.test(copyKt) && /LICENCE_URL = `\$\{REPO_URL\}\/blob\/main\/LICENSE`/.test(aboutCopyTs));
check('upiCopyFailed is the UPI ID line',
  /fun upiCopyFailed\(\) = "UPI ID: \$upiId"/.test(copyKt) && /copyFailed: `UPI ID: \$\{UPI_ID\}`/.test(aboutCopyTs));

// --- what is not ported -------------------------------------------------------------------------

console.log('Not ported: every divergence is real and documented');
// [what, the React Native source that still has it, a marker the Kotlin screen must not have].
const NOT_PORTED = [
  ['the About carousel', /<AboutCarousel onSupport=/, /AboutCarousel|Carousel/],
  ['its star ticket', /<StarTicket/, /StarTicket/],
  ['its support ticket', /<SupportTicket/, /SupportTicket/],
  ['the UPI QR image', /UPI_QR_XML/, /UPI_QR|upiQr|QrCode/],
  ['the animated brand mark', /<MaglevMark height=\{64\}/, /MaglevMark/],
  ['the Settings search highlight', /SettingsFocusProvider/, /SettingsFocusProvider|FocusAnchor/],
];
const rnAll = [aboutTsx, aboutCopyTs, copyTs, read('constants/upiQr.ts'), read('components/settings/SettingsParts.tsx'), starTicketTs, read('components/settings/AboutCarousel.tsx'), read('components/settings/SupportTicket.tsx')].join('\n');
for (const [what, rnHas, ktHas] of NOT_PORTED) {
  check(`${what} is still in the RN sources`, rnHas.test(rnAll));
  check(`${what} has no half port`, !ktHas.test(strip(screenKt + partsKt)));
}

// --- structure ----------------------------------------------------------------------------------

console.log('Structure: the same rows, sections and order');
const order = [
  ['the support row', 'AboutCopy.supportTitle'],
  ['the update row', 'updateVersion(update != null, update?.version)'],
  ['the Update copy', 'AboutCopy.updateAvailable(version)'],
  ['Release notes', 'AboutCopy.releaseNotes'],
  ['Report a bug', 'AboutCopy.reportTitle'],
  ['Export debug log', 'AboutCopy.debugLogTitle'],
  ['the crash copy row', 'crashCopyTitle(crash)'],
  ['the crash clear row', 'crashClearTitle(crash)'],
  ['Website', 'AboutCopy.websiteTitle'],
  ['Reddit', 'AboutCopy.redditTitle'],
  ['Built by Kaos', 'AboutCopy.builtByTitle'],
  ['Privacy policy', 'AboutCopy.privacyTitle'],
  ['the licences row', 'AboutCopy.licenceTitle'],
  ['the version footer', 'AboutCopy.versionLine(appVersion, engine)'],
];
let last = -1;
for (const [what, marker] of order) {
  const at = screenKt.indexOf(marker);
  check(`${what} is on the screen, in order`, at > last, at < 0 ? `missing ${marker}` : 'out of order');
  last = at;
}
check('the sections are Help, Community, Legal',
  screenKt.indexOf('SettingsSection(AboutCopy.help)') < screenKt.indexOf('SettingsSection(AboutCopy.community)') &&
  screenKt.indexOf('SettingsSection(AboutCopy.community)') < screenKt.indexOf('SettingsSection(AboutCopy.legal)') &&
  screenKt.indexOf('SettingsSection(AboutCopy.help)') > 0);
check('Release notes opens What\'s new', /AboutCopy\.releaseNotes[\s\S]{0,400}navigation\.open\("\/settings\/whats-new"\)/.test(screenKt));
check('the licences row opens the licences page', /AboutCopy\.licenceTitle[\s\S]{0,400}navigation\.open\("\/settings\/licenses"\)/.test(screenKt));
check('the update row and the footer open Updates',
  (screenKt.match(/navigation\.open\("\/settings\/updates"\)/g) || []).length === 2);

// The screen must not hold English of its own: every literal is an icon name, a route, a
// resource or JSON key, or a platform label already in the shell.
const ALLOWED_LITERALS = new Set([
  '', ' ', 'Maglev', 'android {}', 'maglev_homepage', 'maglev_privacy_url', 'maglev.crashLog.v1', 'engine', 'version', 'uri', 'ok', 'string',
  'back', 'heart', 'download', 'clock', 'github', 'copy', 'trash', 'network', 'peers', 'code', 'shield', 'file', 'external', 'coffee', 'upi',
  '/settings/updates', '/settings/whats-new', '/settings/licenses',
  // The one templated join: both holes are AboutCopy values, the rest is the separator.
  '{}. {}',
]);
const literals = [...strip(screenKt).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\$\{[^}]*\}/g, '{}'));
const stray = [...new Set(literals)].filter((l) => !ALLOWED_LITERALS.has(l));
check('AboutScreen.kt has no English of its own (all copy is in AboutCopy)', stray.length === 0, stray.join(', '));
check('SettingsPage\'s one shell label is the RN Screen label', /IconButton\(icon = "back", accessibilityLabel = "Go back"/.test(pageKt) && /accessibilityLabel="Go back"/.test(read('components/ui/Screen.tsx')));

// --- one source ---------------------------------------------------------------------------------

console.log('One source: the same crash log, cap, redaction and bug form');
const rnCrashKey = /const CRASH_LOG_KEY = '([^']+)'/.exec(crashLogTs);
const ktCrashKey = /private const val CRASH_KEY = "([^"]+)"/.exec(screenKt);
check('the crash log key is the React Native key', rnCrashKey && ktCrashKey && rnCrashKey[1] === ktCrashKey[1], `${rnCrashKey?.[1]} vs ${ktCrashKey?.[1]}`);
check('the entry cap is the React Native cap', Number(/const MAX_CRASHES = (\d+)/.exec(crashLogTs)?.[1]) === Number(/const val MAX_CRASHES = (\d+)/.exec(crashKt)?.[1]));
check('a slow start is the one source that is not a crash', /entry\.source !== 'startup'/.test(crashLogTs) && /fun isCrash\(source: String\): Boolean = source != "startup"/.test(logicKt));

const rnPatterns = crashLogTs.split('\n').map((l) => /\.replace\(\/(.*)\/([a-z]*),/.exec(l)).filter(Boolean).map((m) => m[1].replace(/\\\//g, '/'));
const ktPatterns = [...logicKt.matchAll(/Regex\("""(.*?)"""(, RegexOption\.IGNORE_CASE)?\)/g)].map((m) => m[1]);
check(`the four redaction passes match (${rnPatterns.length} RN, ${ktPatterns.length} Kotlin)`,
  rnPatterns.length === 4 && ktPatterns.length === 4 && rnPatterns.every((p, i) => p === ktPatterns[i]),
  rnPatterns.map((p, i) => (p === ktPatterns[i] ? '' : `#${i + 1} ${p} vs ${ktPatterns[i]}`)).filter(Boolean).join('; '));
check('the case-insensitive passes stay case-insensitive',
  (logicKt.match(/RegexOption\.IGNORE_CASE/g) || []).length === 2 && /magnet:\\\?\\S\*""", RegexOption\.IGNORE_CASE/.test(logicKt) && /:\/\/\\S\*""", RegexOption\.IGNORE_CASE/.test(logicKt));
check('the ISSUES_URL is the React Native one', /const ISSUES_URL = '([^']+)'/.exec(checkTs)?.[1] === kotlinConst('issuesUrl'));
check('the bug form has the same fields, in order', /"template" to "bug\.yml",\s*"version" to version,\s*"android" to android,\s*"device" to device/.test(logicKt) && /\[\s*'template', 'bug\.yml'\]/.test(checkTs));
check('the update row waits on the update state, not a second store',
  /AboutUpdate\? = null/.test(screenKt) && /US55/.test(screenKt) && !/useHasUpdate|updateMachine|UpdateState/.test(strip(screenKt) + strip(logicKt) + strip(crashKt) + strip(partsKt)));

// --- accessibility -------------------------------------------------------------------------------

console.log('Accessibility: the same labels, hints and targets');
for (const hint of ['supportHint', 'websiteHint', 'redditHint', 'builtByHint', 'privacyHint', 'licenceHint', 'sponsorsHint', 'kofiHint', 'upiHint']) {
  check(`${hint} reaches its row`, new RegExp(`accessibilityHint = AboutCopy\\.${hint}`).test(screenKt));
}
check('the footer is one button labelled with the version and Opens Updates',
  /contentDescription = AboutCopy\.versionA11y\(appVersion\)/.test(screenKt) && /Modifier\.a11yHidden\(\)/.test(screenKt) && /heightIn\(min = MaglevTouch\.min\)/.test(screenKt));
check('the external accessory is the RN icon in the faint colour',
  /PixelIcon\("external", size = 16\.dp, color = MaglevTheme\.colors\.textFaint\)/.test(screenKt) && /name="external" size=\{16\} color=\{colors\.textFaint\}/.test(aboutTsx));
check('the sheet is a modal dialog with a consuming surface',
  /DialogProperties\(usePlatformDefaultWidth = false\)/.test(screenKt) && /indication = null,\s*onClick = \{\}/.test(screenKt));
check('the debug log buttons are a pair: Cancel left, Share right',
  screenKt.indexOf('AboutCopy.debugLogCancel') < screenKt.indexOf('AboutCopy.debugLogShare'));

// --- wiring ---------------------------------------------------------------------------------------

console.log('Wiring: the destination is registered');
check('ComposeScreens registers /settings/about', /"\/settings\/about" to ComposeScreen \{ _, navigation -> AboutScreen\(navigation, context\) \}/.test(screensKt));
check('the import is there', /import com\.maglev\.engine\.ui\.screens\.settings\.about\.AboutScreen/.test(screensKt));

// --- style and shape -----------------------------------------------------------------------------

console.log('Style: tokens only, no hex, balanced');
for (const [name, src] of [['AboutScreen.kt', screenKt], ['SettingsParts.kt', partsKt], ['AboutLogic.kt', logicKt], ['AboutCrashLog.kt', crashKt], ['AboutCopy.kt', copyKt]]) {
  check(`${name} has no hex or rgba`, !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(src)));
}
check('the screen draws no border of its own colour', !/Color\(0x/.test(screenKt + partsKt));

// --- tests ----------------------------------------------------------------------------------------

console.log('The contract is a JUnit test');
for (const file of ['AboutLogicTest.kt', 'AboutCrashLogTest.kt']) check(`${file} exists`, fs.existsSync(path.join(ROOT, ABOUT_TEST, file)));
const logicTest = read(`${ABOUT_TEST}/AboutLogicTest.kt`);
for (const name of ['engineLabelNamesTheEngine', 'versionLineMatchesTheFooter', 'updateRowNeedsAnUpdateAndAVersion', 'crashCountsSplitCrashesFromSlowStarts', 'sectionsAreHelpCommunityLegalInThatOrder', 'redactHidesStoragePaths', 'anEmptyLogIsStillACrashReport', 'issueUrlFillsTheBugForm']) {
  check(`the logic test covers ${name}`, logicTest.includes(name));
}
const crashTest = read(`${ABOUT_TEST}/AboutCrashLogTest.kt`);
for (const name of ['isoTimeIsJavaScriptsToISOString', 'theCapDropsTheOldest', 'moreNotesThanTheCapKeepTheNewest', 'theStoreMergesOnceAndClears']) {
  check(`the crash log test covers ${name}`, crashTest.includes(name));
}

console.log(failed === 0 ? '\ncompose About: all checks passed' : `\ncompose About: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
