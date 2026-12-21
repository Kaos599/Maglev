const assert = require('assert');
const fs = require('fs');
const path = require('path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// The build settings checked here are in the committed android/app/build.gradle (they came from the
// Expo config plugins before the port), so every assertion reads the real build file.
const gradle = read('android/app/build.gradle');

// ---- ABIs and APK splits
assert(/def maglevAllAbis = \['armeabi-v7a', 'arm64-v8a', 'x86_64'\]/.test(gradle), 'the three shipped ABIs');
assert(/maglevUnknownAbis = maglevAbis - maglevAllAbis/.test(gradle) && /throw new GradleException\("MAGLEV_ABIS has unknown ABI/.test(gradle), 'an unknown MAGLEV_ABIS must fail the build');
const abisLine = gradle.split('\n').find((l) => l.startsWith('def maglevAbis = '));
assert(abisLine, 'maglevAbis missing');
assert(/\.collect \{ it\.trim\(\) \}/.test(abisLine), 'MAGLEV_ABIS entries are trimmed');
assert(/\.findAll \{ it \}/.test(abisLine), 'empty MAGLEV_ABIS entries are dropped');
assert(/if \(maglevAbis\.isEmpty\(\)\) maglevAbis = maglevAllAbis/.test(gradle), 'an empty MAGLEV_ABIS falls back to every ABI, so the universal APK is kept');
assert(/splits \{\s*abi \{\s*reset\(\)/.test(gradle), 'splits block missing');
assert(/enable !gradle\.startParameter\.taskNames\.any \{ it\.toLowerCase\(\)\.contains\("bundle"\) \}/.test(gradle), 'splits must be off for bundle tasks');
// One ABI (com.maglev.pr builds): no universal APK, which would only repeat that ABI under digit 0.
assert(/universalApk maglevAbis\.size\(\) > 1/.test(gradle), 'a one-ABI build must not make a universal APK');
assert(/include\(\*maglevAbis\)/.test(gradle), 'the selected ABIs are the ones included');
assert(!/['"]x86['"]/.test(gradle), 'x86 must not be present');
assert(gradle.indexOf('splits {') < gradle.indexOf('defaultConfig {'), 'splits inside android block');

// ---- one versionCode scheme for every output: base*10 + ABI digit (universal APK and AAB use 0).
const abiLine = gradle.split('\n').find((l) => l.startsWith('def abiCodes = '));
assert(abiLine, 'abiCodes map missing');
const abiCodes = Object.fromEntries([...abiLine.matchAll(/"([^"]+)": (\d+)/g)].map((m) => [m[1], Number(m[2])]));
assert.deepStrictEqual(abiCodes, { 'armeabi-v7a': 1, x86_64: 3, 'arm64-v8a': 4 }, 'ABI digits');
assert(/def base = output\.versionCode\.getOrElse\(1\) - \(maglevBuildLabel \? 1 : 0\)/.test(gradle), 'a labelled build is one base below the release');
assert(/output\.versionCode\.set\(base \* 10 \+ abiCodes\.get\(abiFilter\?\.identifier, 0\)\)/.test(gradle), 'versionCode must be base*10 + digit (0 without an ABI)');
assert(!/abiFilter\s*!=\s*null/.test(gradle), 'versionCode must not be limited to ABI-filtered outputs');

// ---- release signing: v2 and v3 on, v1 off (minSdk 24).
const signing = gradle.slice(gradle.indexOf('signingConfigs {'), gradle.indexOf('buildTypes {'));
assert(signing.includes('storeFile new File(maglevKeystorePath)'), 'the release config reads the keystore path');
for (const [flag, value] of [['enableV1Signing', 'false'], ['enableV2Signing', 'true'], ['enableV3Signing', 'true']]) {
  assert(new RegExp(`${flag} = ${value}`).test(signing), `${flag} = ${value}`);
}

// ---- MAGLEV_BUILD_LABEL: dev and pull request builds sit below the release and say so in the name.
assert(gradle.includes('maglevBuildLabel ==~ /(dev|pr)\\.\\d+/'), 'the label must look like dev.123 or pr.45');
assert(gradle.includes('versionNameSuffix "-${maglevBuildLabel}"'), 'a labelled build gets the versionName suffix');
assert(/if \(maglevBuildLabel\) \{\s*versionNameSuffix "-\$\{maglevBuildLabel\}"\s*\}/.test(gradle), 'the suffix is guarded by the label');
assert(gradle.includes('throw new GradleException("MAGLEV_BUILD_LABEL') && gradle.includes('must look like dev.123 or pr.45'), 'an invalid label fails the build');

// ---- pull request build (com.maglev.pr): own id, own name and port, debug hooks only above level 0.
assert(/if \(maglevAppVariant == 'pr'\) \{\s*applicationIdSuffix "\.pr"/.test(gradle), 'a pull request build gets its own application id');
assert(/def maglevDebugLevel = 0/.test(gradle), 'the default level is 0');
assert(/maglevDebugLevel = \(debugLevel == '0' \|\| debugLevel == 'off'\) \? 0 : \(\(debugLevel == '2' \|\| debugLevel == 'trace'\) \? 2 : 1\)/.test(gradle), '0/off is 0, 2/trace is 2, anything else is 1');
const prManifest = gradle.slice(gradle.indexOf('def prDebugManifestXml'), gradle.indexOf('// A pull request build is a separate app'));
assert(prManifest, 'prDebugManifestXml missing');
assert(prManifest.includes('com.maglev.engine.PR_DEBUG_HOOKS'), 'the hooks marker');
assert(/if \(level >= 2\)/.test(prManifest) && prManifest.includes('com.maglev.engine.PR_DEBUG_LEVEL'), 'the level marker only at trace');
for (const cls of ['DebugDumpReceiver', 'DebugActionReceiver']) assert(prManifest.includes(`com.maglev.engine.debug.${cls}`), cls);
for (const act of ['com.maglev.pr.DEBUG_DUMP', 'com.maglev.pr.DEBUG_ACTION']) assert(prManifest.includes(act), act);
assert((prManifest.match(/android\.permission\.DUMP/g) || []).length >= 2, 'both receivers are shell-only (DUMP)');
assert(/if \(maglevDebugLevel > 0\)/.test(gradle), 'level 0 generates no debug manifest');
const prStrings = read('android/app/src/pr/res/values/strings.xml');
assert(/<integer name="maglev_default_listen_port">6882<\/integer>/.test(prStrings), 'the pull request build listens on its own port');
assert(gradle.includes("def prRes = file('src/pr/res')"), 'the pull request res/ dir is wired');
assert(/\['debug', 'release'\]\.each \{ type ->\s*android\.sourceSets\.getByName\(type\)\.res\.srcDir prRes\s*\}/.test(gradle), 'both build types read src/pr/res');
assert(/<string name="app_name">Maglev PR<\/string>/.test(prStrings), 'the pull request build is named Maglev PR');

// ---- CI: the labels reach the build, a label change starts a run, and the finished manifest is checked.
const ci = read('.github/workflows/ci.yml');
assert(/types: \[opened, synchronize, reopened, labeled, unlabeled\]/.test(ci), 'a label change must start a run');
const levelLine = ci.split('\n').find((l) => l.includes('MAGLEV_DEBUG_LEVEL: ${{'));
assert(levelLine, 'CI must set MAGLEV_DEBUG_LEVEL');
assert(levelLine.indexOf("'apk-debug-trace'") < levelLine.indexOf("'apk-debug-off'"), 'both labels: trace wins');
assert(levelLine.indexOf("base_ref == 'main'") < levelLine.indexOf("'apk-debug-trace'"), 'a pull request into main is off before any label is read');
assert(/WANT_RECEIVER/.test(ci) && /DebugDumpReceiver/.test(ci) && /PR_DEBUG_LEVEL/.test(ci), 'CI must check the built manifest');

// Level 2's screen and sheet registry (utils/debug/uiTrace.ts): redaction, sheet stack, and nothing sent below level 2.
{
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const ts = require('typescript');
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const src = read('utils/debug/uiTrace.ts');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  const stubs = { 'react-native': { Keyboard: { addListener() {} }, NativeModules: {}, Platform: { OS: 'ios' } } };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require: (n) => stubs[n], setTimeout }, { filename: 'uiTrace.ts' });
  const { createUiTrace, redactParams, safeLabel, sheetName, uiTraceOn } = mod.exports;
  const make = (level) => {
    const sent = [];
    let t = 1000;
    return { sent, trace: createUiTrace({ level, send: (j) => sent.push(JSON.parse(j)), now: () => ++t, defer: (f) => f() }) };
  };
  // Below level 2 nothing is kept or sent, and the app (no native module here) reports tracing off.
  for (const level of [0, 1]) {
    const { sent, trace } = make(level);
    trace.setRoute('/settings', { tab: 'a' });
    trace.openSheet('sheet')();
    trace.setKeyboard(true);
    trace.setFocus('Search');
    trace.setTitle('Settings', '/settings');
    assert.strictEqual(sent.length, 0, 'level ' + level + ' sends nothing');
  }
  assert.strictEqual(uiTraceOn(), false, 'no native module means no tracing');
  // Level 2: the ui section.
  const { sent, trace } = make(2);
  trace.setRoute('/torrent/[id]', { id: 'abcdef0123456789abcdef0123456789abcdef01', tab: 'files', q: 'secret search', range: 'https://x.test/a?b=1' });
  let s = sent[sent.length - 1];
  assert.strictEqual(s.route, '/torrent/[id]');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(s.params)), { id: '[redacted]', tab: 'files', q: '[redacted]', range: '[redacted]' }, 'only short choices under tab, section, range survive');
  trace.setTitle('My Movie 2024.mkv', '/torrent/[id]');
  assert.strictEqual(sent[sent.length - 1].screenTitle, null, 'a dynamic screen never reports its title');
  trace.setRoute('/settings', {});
  trace.setTitle('Settings', '/settings');
  assert.strictEqual(sent[sent.length - 1].screenTitle, 'Settings');
  trace.setRoute('/stats', {});
  assert.strictEqual(sent[sent.length - 1].screenTitle, null, 'a title left over from another route is not shown');
  const closeA = trace.openSheet('sheet');
  const closeB = trace.openSheet('add-link-sheet');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sent[sent.length - 1].sheets)), ['sheet', 'add-link-sheet'], 'top sheet is last');
  closeA();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sent[sent.length - 1].sheets)), ['add-link-sheet']);
  closeB();
  closeB();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sent[sent.length - 1].sheets)), []);
  trace.setKeyboard(true);
  trace.setFocus('Search');
  s = sent[sent.length - 1];
  assert(s.keyboard === 'open' && s.focused === 'Search' && typeof s.at === 'number' && s.at > 1000);
  trace.setFocus('https://example.com/file.mkv');
  assert.strictEqual(sent[sent.length - 1].focused, '[hidden]', 'an address-like label is hidden');
  assert.strictEqual(safeLabel('a'.repeat(41)), '[hidden]');
  assert.strictEqual(safeLabel('  '), null);
  assert.strictEqual(sheetName('sheet'), 'sheet');
  assert.strictEqual(sheetName('sheet', 'file-sheet-0123456789abcdef'), 'file-sheet-#');
  assert.strictEqual(sheetName('dialog', 'has space/and slash'), 'dialog');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(redactParams({ section: ['a'], tab: 'x y' }))), { section: 'a', tab: '[redacted]' });

  // Source contracts: the shared overlay components report once, the host is mounted, and the bridge is gated.
  for (const f of ['components/ui/Sheet.tsx', 'components/ui/Dialog.tsx', 'components/browser/FloatingSheet.tsx']) {
    assert(/useOverlayTracking\(visible, '(sheet|dialog|card)', testID\)/.test(read(f)), f + ' must report its overlay to the trace');
  }
  assert(/<UiTraceHost \/>/.test(read('app/_layout.tsx')), 'the root layout mounts the trace host');
  assert(/uiTraceOn\(\) \? <RouteTrace \/> : null/.test(read('components/debug/UiTraceHost.tsx')), 'the route trace is off below level 2');
  assert(/uiTraceOn\(\) \? uiTrace\(\)\.openSheet/.test(read('utils/overlayTracker.ts')), 'the sheet stack is touched only at level 2');
  assert(/native\?\.setUiTrace\?\.\(json\)/.test(src) && (src.match(/\.setUiTrace\?\.\(/g) || []).length === 1, 'one bridge call, in one place');
  const kt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/debug/PrDebugHooks.kt');
  assert(/fun setUi\(c: Context, json: String\) \{\s*if \(level\(c\) < 1/.test(kt), 'setUi does nothing when hooks are off');
  assert(/if \(level\(c\) >= 1\) out\.put\("ui"/.test(kt), 'the dump carries ui in builds with hooks (a dump asks the app for it at level 1)');
  assert(/fun setAppSettings\(c: Context, json: String\) \{\s*if \(level\(c\) >= 1/.test(kt), 'app settings are kept only in builds with hooks');
  assert(/fun enabled\(c: Context\): Boolean = level\(c\) >= 1/.test(kt), 'hooks stay on at level 1 and 2');
}

console.log('test-abi-splits: all assertions passed');
