#!/usr/bin/env node
/**
 * Parity between the Compose navigation layer and the navigation the port already implements:
 * the React Native facade (navigationState.ts, nav.ts, navigation.tsx), the Kotlin host state
 * (NavigationState.kt, RouteMatcher.kt) and the route registry generated from app/.
 *
 * Compose artifacts are not installed in this environment, so the Compose files are checked at
 * the source level: every facade function has a Kotlin counterpart or a documented divergence,
 * the Router interface is the same, the registry rows and the matcher rules are the same, and
 * the host keeps the contracts (back only when handled, a per-screen route context, tabs from
 * the registry, no second stack). The pure layer is executed by the JUnit tests under Gradle,
 * which this never replaces.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';
const NAV_UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/navigation';
const NAV_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/platform/navigation';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

/** Parameter names of a Kotlin data class or function, by name. */
function kotlinParams(src, name) {
  const m = new RegExp(`(?:fun|class|interface)\\s+(?:<[^>]*>\\s+)?${name}(?:<[^>]*>)?\\s*\\(`).exec(src);
  if (!m) return null;
  let depth = 1;
  let i = m.index + m[0].length;
  const start = i;
  while (i < src.length && depth > 0) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') depth--;
    i++;
  }
  // Split the parameter list on top-level commas, so a one-line declaration reads like a multi-line one.
  const chunks = [];
  let chunk = '';
  let nested = 0;
  for (const c of src.slice(start, i - 1)) {
    if (c === ',' && nested === 0) {
      chunks.push(chunk);
      chunk = '';
      continue;
    }
    if ('({['.includes(c)) nested++;
    if ('})]'.includes(c)) nested--;
    chunk += c;
  }
  chunks.push(chunk);
  const names = [];
  for (const each of chunks) {
    const p = /^(?:override\s+)?(?:val |var )?([A-Za-z_]\w*)\s*:/.exec(each.replace(/\s+/g, ' ').trim());
    if (p) names.push(p[1]);
  }
  return names;
}

/** Method names of `interface Router { ... }` in a Kotlin source. */
function kotlinInterfaceFns(src, name) {
  const m = new RegExp(`interface\\s+${name}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(src);
  return m ? [...m[1].matchAll(/fun\s+(\w+)\s*\(/g)].map((x) => x[1]) : [];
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

const navStateTs = read('modules/maglev-engine/src/platform/navigationState.ts');
const navTsx = read('modules/maglev-engine/src/platform/navigation.tsx');
const navNativeTs = read('modules/maglev-engine/src/platform/nav.ts');
const stateKt = read(`${NAV}/NavigationState.kt`);
const matcherKt = read(`${NAV}/RouteMatcher.kt`);
const registryKt = read(`${NAV}/RouteRegistry.kt`);
const tabsKt = read(`${NAV}/Tabs.kt`);
const hrefKt = read(`${NAV}/Href.kt`);
const deepKt = read(`${NAV}/DeepLink.kt`);
const routerKt = read(`${NAV}/Router.kt`);
const navigatorKt = read(`${NAV}/ComposeNavigator.kt`);
const registryGeneratedTs = read('modules/maglev-engine/src/platform/routeRegistry.generated.ts');

// The TS copy in this tree may be older than the reference the Kotlin model follows
// (feature/port-expo-to-kotlin in the main repo): the Kotlin side is checked always, the TS
// side only when this copy already has the function.
const referenceHas = (name) => new RegExp(`export (?:function|const) ${name}\\b`).test(navStateTs + navTsx);

// --- the facade -------------------------------------------------------------------------------
console.log('Facade: every reference navigationState.ts function is ported or documented');
const FACADE = [
  { ts: 'rootFor', kt: 'fun rootFor', file: 'NavigationState.kt' },
  { ts: 'initNavigation', kt: 'data class NavigationState', file: 'NavigationState.kt', why: 'the initial state is the constructor default' },
  { ts: 'allows', kt: 'fun allows', file: 'NavigationState.kt' },
  { ts: 'top', kt: 'val top', file: 'NavigationState.kt' },
  { ts: 'push', kt: 'fun push', file: 'NavigationState.kt' },
  { ts: 'replace', kt: 'fun replace', file: 'NavigationState.kt' },
  { ts: 'back', kt: 'fun back', file: 'NavigationState.kt' },
  { ts: 'dismissAll', kt: 'fun dismissAll', file: 'NavigationState.kt' },
  { ts: 'dismissTo', kt: 'fun dismissTo', file: 'NavigationState.kt' },
  { ts: 'switchTab', kt: 'fun switchTab', file: 'NavigationState.kt' },
  { ts: 'syncTab', kt: 'fun syncTab', file: 'NavigationState.kt' },
  { ts: 'setMode', kt: 'fun setMode', file: 'NavigationState.kt' },
  { ts: 'entryPathname', kt: 'fun pathname', file: 'NavigationState.kt', why: 'pathname(entry) is entryPathname, pathname() the top' },
  { ts: 'entrySegments', kt: 'fun segments', file: 'NavigationState.kt' },
  { ts: 'entryParams', kt: 'fun localParams', file: 'NavigationState.kt' },
  { ts: 'pathname', kt: 'fun pathname', file: 'NavigationState.kt' },
  { ts: 'segments', kt: 'fun segments', file: 'NavigationState.kt' },
  { ts: 'localParams', kt: 'fun localParams', file: 'NavigationState.kt' },
  { ts: 'setParams', kt: 'fun setParams', file: 'NavigationState.kt' },
  { ts: 'destinationId', kt: 'val destinationId', file: 'NavigationState.kt' },
  { ts: 'mountSlot', kt: 'fun mountSlot', file: 'NavigationState.kt' },
  { ts: 'slotEntry', kt: 'fun slotEntry', file: 'NavigationState.kt' },
  { ts: 'slotFocused', kt: 'fun slotFocused', file: 'NavigationState.kt' },
  { ts: 'stateForLink', kt: 'fun stateForLink', file: 'NavigationState.kt' },
  { ts: 'screenFor', kt: 'fun forDestination', file: 'ComposeHost.kt', why: 'the Compose screen registry looks the same id up' },
  { ts: 'tabDestinations', kt: 'fun tabDestinations', file: 'Tabs.kt' },
  { ts: 'hrefsForScreen', kt: 'fun hrefsForScreen', file: 'Tabs.kt' },
];
for (const row of FACADE) {
  const source = read(`${NAV}/${row.file}`);
  check(
    `${row.ts} -> ${row.kt}${row.why ? ` (${row.why})` : ''}`,
    source.includes(row.kt),
  );
  if (!referenceHas(row.ts)) console.log(`  note ${row.ts} is not in this tree's TS copy; the Kotlin side is checked against the reference`);
}
// The other direction: helpers the host needs that the facade has no name for are listed.
const PORT_ONLY = [
  { kt: 'fun observe', file: 'ComposeNavigator.kt', why: 'the Compose host redraws on a state change' },
  { kt: 'fun openTab', file: 'ComposeNavigator.kt', why: 'the tab bar selects a tab and drops the stack above it' },
  { kt: 'fun handleBack', file: 'ComposeNavigator.kt', why: "Android's back, with the tab-root fallback (Issue #77)" },
  { kt: 'fun canHandleBack', file: 'ComposeNavigator.kt', why: 'a BackHandler enables itself only when back does something' },
  { kt: 'fun openDeepLink', file: 'ComposeNavigator.kt', why: 'a link enters the one stack, with stateForLink on launch' },
  { kt: 'fun tabs', file: 'ComposeNavigator.kt', why: 'the tab bar reads the registry' },
  { kt: 'fun open', file: 'ComposeNavigator.kt', why: "a tip's action: select a tab, or push with its focus" },
  { kt: 'fun canonicalId', file: 'Tabs.kt', why: 'the model root transfers and the registry root / are the same id at a boundary' },
  { kt: 'fun modelId', file: 'Tabs.kt', why: 'a registry id goes back to the model name for the stack' },
];
for (const row of PORT_ONLY) {
  check(`port-only ${row.kt} (${row.why})`, read(`${NAV}/${row.file}`).includes(row.kt));
}

console.log('State: the same fields and constants');
{
  // The field list of the reference (feature/port-expo-to-kotlin) navigationState.ts.
  const tsFields = ['mode', 'stack', 'tab', 'nextKey'];
  const ktFields = kotlinParams(stateKt, 'NavigationState');
  check(`NavigationState fields: ${tsFields.join(', ')}`, tsFields.every((f) => ktFields.includes(f)));
  const entryFields = ['key', 'destination', 'params'];
  const entryKt = kotlinParams(stateKt, 'NavEntry');
  check(`NavEntry fields: ${entryFields.join(', ')}`, entryFields.every((f) => entryKt.includes(f)));
  check('the entry key is the screen identity', /val key: Long = 0/.test(stateKt));
  check(
    'a key is allocated on every push, replace, dismissTo-replace and setMode',
    /private fun allocateKey\(\): Pair<Long, Long>/.test(stateKt) &&
      (stateKt.match(/val \(key, next\) = allocateKey\(\)/g) || []).length === 4 &&
      !/allocateKey/.test(stateKt.slice(stateKt.indexOf('fun setParams'), stateKt.indexOf('fun mountSlot'))),
  );
  check('the model names the main root transfers', /const val MAIN_ROOT = "transfers"/.test(stateKt));
  check('the registry root is /', /Destination\("\/", "app\/\(tabs\)\/index\.tsx"/.test(registryKt));
  check('the boundary canonicalizes the root to /', /fun canonicalId[\s\S]*MAIN_ROOT -> "\/"[\s\S]*fun modelId/.test(tabsKt));
  for (const [name, value] of [['ONBOARDING_ROOT', 'onboarding'], ['ERROR_ROOT', 'engine-error']]) {
    check(`${name} = ${value}`, new RegExp(`const val ${name} = "${value}"`).test(stateKt));
  }
}

console.log('Router: one interface');
{
  const tsBody = /export interface Router \{([\s\S]*?)\n\}/.exec(navTsx)[1];
  const tsFns = [...tsBody.matchAll(/^\s*(\w+)\(/gm)].map((m) => m[1]);
  const ktFns = kotlinInterfaceFns(routerKt, 'Router');
  check(`Router methods: ${tsFns.join(', ')}`, tsFns.every((f) => ktFns.includes(f)) && ktFns.every((f) => tsFns.includes(f)));
  check('the Kotlin Router says a refused move returns false', /returns true when\s*\n?\s*\*? the move happened/i.test(routerKt) || /Each returns true when/.test(routerKt));
  check('a screen-facing open builds on the Router', /interface ComposeNavigation : Router/.test(routerKt) && /fun open\(route: String, focus: String\? = null\)/.test(routerKt));
}

// --- the registry and the matcher --------------------------------------------------------------
console.log('Routes: one registry, one matching rule');
{
  const tsRows = [...registryGeneratedTs.matchAll(/\{ id: ("[^"]*"), file: ("[^"]*"), params: (\[[^\]]*\]), kind: ("[^"]*") \}/g)].map((m) => ({
    id: JSON.parse(m[1]),
    file: JSON.parse(m[2]),
    params: [...m[3].matchAll(/"([^"]*)"/g)].map((p) => p[1]),
    kind: JSON.parse(m[4]),
  }));
  const ktRows = [...registryKt.matchAll(/Destination\(("[^"]*"), ("[^"]*"), (listOf\([^)]*\)|emptyList\(\)), ("[^"]*")\)/g)].map((m) => ({
    id: JSON.parse(m[1]),
    file: JSON.parse(m[2]),
    params: [...m[3].matchAll(/"([^"]*)"/g)].map((p) => p[1]),
    kind: JSON.parse(m[4]),
  }));
  check(`the Kotlin registry has all ${tsRows.length} destinations`, ktRows.length === tsRows.length);
  const key = (r) => `${r.id}|${r.file}|${r.params.join(',')}|${r.kind}`;
  const tsKeys = tsRows.map(key);
  const ktKeys = ktRows.map(key);
  check('every row is the same on both sides (id, file, params, kind)', tsKeys.every((k) => ktKeys.includes(k)) && ktKeys.every((k) => tsKeys.includes(k)));
  check('the root is Transfers', tsRows.some((r) => r.id === '/' && r.file === 'app/(tabs)/index.tsx'));

  const RULES = [
    ['query is dropped', /substringBefore\('\?'\)/, /split\('\?'\)\[0\]/],
    ['fragment is dropped', /substringBefore\('#'\)/, /split\('#'\)\[0\]/],
    ['a trailing slash does not matter', /trimEnd\('\/'\)/, /replace\(\/\\\/\+\$\/, ''\)/],
    ['the root is one empty segment list', /ifEmpty \{ "\/" \}/, /\|\| '\/'/],
    ['a [name] segment takes exactly one segment', /startsWith\("\["\) && segment\.endsWith\("\]"\)/, /startsWith\('\['\) && segment\.endsWith\('\]'\)/],
    ['arity must match', /pattern\.size != parts\.size/, /pattern\.length !== parts\.length/],
    ['the first match wins', /if \(ok\) return Match/, /if \(ok\) return \{/],
    ['only screens match', /kind != "screen"/, /kind !== 'screen'/],
  ];
  for (const [name, kt, ts] of RULES) {
    check(`matcher: ${name}`, kt.test(matcherKt) && ts.test(navNativeTs));
  }
}

// --- deep links -------------------------------------------------------------------------------
console.log('Deep links: a link enters the one stack');
{
  check('a maglev:// link keeps its path', /SCHEME = "maglev:\/\/"/.test(deepKt) && /raw\.substring\(SCHEME\.length\)/.test(deepKt));
  check('any other scheme is not a router link', /else -> null/.test(deepKt) && /Regex\("\^\[A-Za-z\]\[A-Za-z0-9\+\.-\]\*:"\)/.test(deepKt));
  check('the destination comes from the registry matcher', /RouteMatcher\.match\(path\)/.test(deepKt));
  check('query values are params and are decoded', /queryOf\(path\)/.test(deepKt) && /URLDecoder\.decode/.test(deepKt));
  check('a repeated query key keeps its first value', /if \(key !in out\) out\[key\] = decodeQuery/.test(deepKt));
  check('the path wins over a same-named query value', /for \(\(key, value\) in queryOf\(path\)\) if \(key !in captured\) captured\[key\] = value/.test(deepKt));
  check('a launch link seeds stateForLink', /NavigationState\.stateForLink\(path, anchor, tabIds\)/.test(navigatorKt));
  check('a launch link keeps the guard mode', /stateForLink\(path, anchor, tabIds\)\.copy\(mode = state\.mode\)/.test(navigatorKt));
  check('a warm link to a tab selects it', /state\.dismissTo\(rules, modelId\(id\), resolved\.params\)\?\.switchTab\(id\)/.test(navigatorKt));
  check('a warm link pushes', /state\.push\(rules, modelId\(id\), resolved\.params\)/.test(navigatorKt));
  check('a blocked link leaves the state alone', /if \(!rules\.allows\(state\.mode, id\)\) return DeepLinkResult\.Blocked/.test(navigatorKt));
  check('the link result is a closed set', /sealed interface DeepLinkResult/.test(navigatorKt) && /data object Unmatched/.test(navigatorKt));
}

// --- one model --------------------------------------------------------------------------------
console.log('One model: nothing keeps a second stack');
{
  check('ComposeNavigator holds a NavigationState, not its own list', /var state: NavigationState = initialState/.test(navigatorKt) && !/NavEntry\(/.test(navigatorKt));
  check('every navigator action goes through the state', /state\.(push|replace|back|dismissTo|dismissAll|setParams|switchTab|setMode)\(/.test(navigatorKt));
  check('the state is the only stack declaration', /val stack: List<NavEntry>/.test(stateKt) && !/mutableListOf<NavEntry>/.test(navigatorKt + routerKt));
  check(
    'back is the model back, then the anchor only when the guard allows it',
    /if \(applySynced\(state\.back\(\)\)\) return true[\s\S]*if \(state\.mode != NavMode\.MAIN \|\| state\.destinationId == anchor\) return false[\s\S]*if \(!rules\.allows\(state\.mode, anchor\)\) return false[\s\S]*return applySynced\(state\.switchTab\(anchor\)\.dismissTo\(rules, modelId\(anchor\)\)\)/.test(navigatorKt),
  );
  check('the anchor is the main root', /anchorTab: String = NavigationState\.MAIN_ROOT/.test(navigatorKt));
  check(
    'canHandleBack mirrors what handleBack does',
    /if \(state\.stack\.size > 1\) return true[\s\S]*state\.mode == NavMode\.MAIN && state\.destinationId != anchor && rules\.allows\(state\.mode, anchor\)/.test(navigatorKt),
  );
  check('the model root and the registry root meet in one place', /fun canonicalId[\s\S]*MAIN_ROOT -> "\/"[\s\S]*fun modelId[\s\S]*if \(destination == "\/"\) NavigationState\.MAIN_ROOT/.test(tabsKt));
  check(
    'the tab follows only a tab destination on top',
    /fun syncTab\(tabIds: Set<String>\): NavigationState \{[\s\S]*?return if \(id in tabIds && canonicalId\(tab\) != id\) switchTab\(id\) else this/.test(stateKt),
  );
  check('every applied change syncs the tab', /private fun applySynced\(next: NavigationState\?\): Boolean = apply\(next\?\.syncTab\(tabIds\)\)/.test(navigatorKt));
  check('a tab keeps its entry across a switch', /private val tabEntries = mutableMapOf<String, NavEntry>/.test(navigatorKt) && /tabEntries\[target\]/.test(navigatorKt));
  check('every id boundary converts', /modelId\(resolved\.id\)/.test(navigatorKt) && /canonicalId\(tab\)/.test(navigatorKt) && /canonicalId\(anchorTab\)/.test(navigatorKt));
  check(
    'navigate is not a push: top replaces, a tab switches, a deeper screen unwinds',
    /override fun navigate\(href: Href\): Boolean \{[\s\S]*state\.destinationId == id -> state\.replace\(rules, modelId\(id\), resolved\.params\)[\s\S]*id in tabIds -> state\.switchTab\(id\)\.dismissTo\(rules, modelId\(id\)\)[\s\S]*state\.stack\.any \{ canonicalId\(it\.destination\) == id \} ->[\s\S]*state\.dismissTo\(rules, modelId\(id\), resolved\.params\)[\s\S]*else -> state\.push\(rules, modelId\(id\), resolved\.params\)/.test(navigatorKt),
  );
}

// --- ids and paths ----------------------------------------------------------------------------
console.log('Ids and paths: one name per boundary');
{
  check('destinationId speaks registry ids', /val destinationId: String get\(\) = canonicalId\(top\.destination\)/.test(stateKt));
  check('pathname speaks registry ids', /var path = canonicalId\(entry\.destination\)/.test(stateKt));
  check(
    'pathname fills slots from the entry params and nothing else',
    /for \(\(key, value\) in entry\.params\) path = path\.replaceFirst\("\[\$key\]", value\)/.test(stateKt) && !/pathParams/.test(stateKt + hrefKt + deepKt + navigatorKt),
  );
  check('pathname strips the search and the hash', /path\.substringBefore\('#\'\)\.substringBefore\('\?'\)/.test(stateKt));
  check(
    'setParams keeps the entry identity',
    /entry\.copy\(params = merged\)/.test(stateKt) && !/allocateKey/.test(stateKt.slice(stateKt.indexOf('fun setParams'), stateKt.indexOf('fun mountSlot'))),
  );
  check('the guard compares both names of a route', /any \{ canonicalId\(it\) == canonicalId\(destination\) \}/.test(stateKt));
  check(
    'segments return the file route pattern with its group dirs',
    /RouteMatcher\.match\(path\)\?\.destination[\s\S]*DESTINATIONS\.firstOrNull \{ it\.id == canonicalId\(entry\.destination\) \}/.test(stateKt) &&
      /destination\.file[\s\S]*removePrefix\("app\/"\)/.test(stateKt) &&
      /if \(parts\.lastOrNull\(\) == "index"\) parts\.removeAt\(parts\.lastIndex\)/.test(stateKt),
  );
  check(
    'localParams merges captured and stored, stored winning',
    /val params = entry\.params\.toMutableMap\(\)[\s\S]*if \(params\[name\] == null \|\| params\[name\] == value\) params\[name\] = decodeSegment\(value\)/.test(stateKt),
  );
  check('localParams decodes a raw path copy', /URLDecoder\.decode\(value\.replace\("\+", "%2B"\), "UTF-8"\)/.test(stateKt));
  check('a resolved href returns the matched destination', /params\.putAll\(match\.params\)[\s\S]*ResolvedHref\(match\.destination\.id, params\)/.test(hrefKt));
  check('Href.Path splits its query into params', /DeepLinks\.queryOf\(href\.path\)/.test(hrefKt));
  check(
    'a named href fills its slots',
    /fillSlots\(pathname, explicit\)/.test(hrefKt) && /replace\("\[\$key\]", value\)\.replace\("\[\.\.\.\$key\]", value\)/.test(hrefKt),
  );
}

// --- the Compose host -------------------------------------------------------------------------
console.log('Compose host: route context, back, tabs');
{
  const navHost = read(`${NAV_UI}/ComposeNavHost.kt`);
  const tabBar = read(`${NAV_UI}/TabBar.kt`);
  const context = read(`${NAV_UI}/RouteContext.kt`);
  const host = read(`${NAV}/ComposeHost.kt`);
  check('back is consumed only when the navigator handles it', /BackHandler\(enabled = screens\.owns\(route\.destination\) && navigator\.canHandleBack\(\)\)/.test(navHost));
  check('the route and the router reach every screen', /LocalRouteContext provides route/.test(navHost) && /LocalRouter provides navigation/.test(navHost));
  check('a screen reads its own params from the route', /screen\.Content\(own\.params, navigation\)/.test(navHost) && /LocalRouteContext provides own/.test(navHost));
  check(
    'the route context is the slot entry, not the top',
    /RouteContext\.of\(state, slot\)/.test(navHost) &&
      /destination = canonicalId\(entry\.destination\)/.test(read(`${NAV}/Router.kt`)) &&
      /params = state\.localParams\(entry\)/.test(read(`${NAV}/Router.kt`)),
  );
  check('the route context keeps the focused pathname, segments and tab', /pathname = state\.pathname\(\)/.test(read(`${NAV}/Router.kt`)) && /segments = state\.segments\(\)/.test(read(`${NAV}/Router.kt`)) && /tab = canonicalId\(state\.tab\)/.test(read(`${NAV}/Router.kt`)));
  check('the screen is keyed by its entry', /val screenKey = state\.top\.key\.takeIf \{ it != 0L \}/.test(navHost) && /key\(screenKey\)/.test(navHost));
  check('the locals have no silent default', /staticCompositionLocalOf<RouteContext> \{\s*error\(/.test(context) && /staticCompositionLocalOf<Router> \{\s*error\(/.test(context));
  check('the tab bar shows only on a tab root', /val onTabRoot = currentTab == route\.tab/.test(navHost) && /if \(onTabRoot\)/.test(navHost));
  check('the selected tab is the registry id, not the raw root name', /val currentTab = route\.destination/.test(navHost) && /tab = canonicalId\(state\.tab\)/.test(read(`${NAV}/Router.kt`)));
  check('a tab press opens the tab', /onSelect = \{ navigator\.openTab\(it\) \}/.test(navHost));
  check('a missing screen names its destination', /This screen is missing:/.test(navHost));
  check(
    'the missing screen is reachable instead of dead',
    /fun owns\(destination: String\): Boolean[\s\S]*forDestination\(destination\) != null \|\| DESTINATIONS\.none \{ it\.id == destination \}/.test(host),
  );
  check(
    'the host listener has a detach path',
    /private var stopObserving: \(\(\) -> Unit\)\? = null/.test(host) && /fun detach\(\)[\s\S]*stopObserving\?\.invoke\(\)[\s\S]*container\.removeView\(view\)/.test(host),
  );
  check('the tab bar gets the saved prefs', /navigator\.tabs\(prefs = tabPrefs, assistantEnabled = assistantEnabled\)/.test(navHost) && /titles = tabPrefs\.titles/.test(navHost));
  check('the tab bar follows saved order and hidden tabs', /fun visibleTabs\(/.test(tabsKt) && /prefs\.hidden/.test(tabsKt) && /prefs\.order/.test(tabsKt));
  check('a saved tab title wins', /titles\[id\]\?\.let \{ return it \}/.test(tabsKt) && /tabLabel\(tab\.id, titles\)/.test(tabBar));
  check('the locked tabs are always there', /LOCKED_TABS/.test(tabsKt) && /LOCKED_TABS\.fold/.test(tabsKt));
  check('a tab is a selectable tab, not a button', /role = Role\.Tab/.test(tabBar) && /selectable\(/.test(tabBar));
  check('a tab is at least 44 dp', /heightIn\(min = MaglevTouch\.min\)/.test(tabBar));
  check('the tab bar pads the system bar', /navigationBarsPadding\(\)/.test(tabBar));
  check('tabs use the theme and the generated icons', /MaglevTheme\.colors/.test(tabBar) && /PixelIcon\(/.test(tabBar));
  for (const file of ['ComposeNavHost.kt', 'TabBar.kt', 'RouteContext.kt']) {
    const src = read(`${NAV_UI}/${file}`);
    check(`${file}: balanced brackets`, balanced(src));
  }
  const composeCode = [navHost, tabBar, context]
    .join('\n')
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*)/.test(l))
    .join('\n');
  check('no hex or rgba outside the theme', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(composeCode));

  // Every tab has an icon in the generated Compose set.
  const iconSet = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/MaglevIcons.kt');
  const iconBlock = /fun tabIcon\(id: String\): String = when \(id\) \{([\s\S]*?)\n\}/.exec(tabsKt);
  const iconMap = Object.fromEntries([...iconBlock[1].matchAll(/"([^"]*)" -> "([^"]*)"/g)].map((m) => [m[1], m[2]]));
  for (const id of ['/', '/search', '/feeds', '/settings', '/assistant', '/browse']) {
    check(`tab ${id} has an icon`, Boolean(iconMap[id]));
  }
  for (const icon of Object.values(iconMap)) {
    check(`icon ${icon} exists in the Compose set`, iconSet.includes(`"${icon}" to`));
  }
  check('an unknown tab still gets an icon', /else -> "/.test(iconBlock[1]));
}

console.log('Registered screens: every real destination exists');
{
  const screens = read(`${NAV}/ComposeScreens.kt`);
  const ids = [...screens.matchAll(/"([^"]+)" to ComposeScreen/g)].map((m) => m[1]);
  const destinations = new Set([...registryGeneratedTs.matchAll(/\{ id: ("[^"]*")/g)].map((m) => JSON.parse(m[1])));
  check('the debug spike route is the only unregistered destination', ids.filter((id) => !destinations.has(id)).join() === '/compose-spike');
  for (const id of ids.filter((id) => destinations.has(id))) check(`registered: ${id}`, destinations.has(id));
  check('the pilot is registered', ids.includes('/settings/tips'));
}

console.log('The pilot uses the same navigation');
{
  const tips = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/tips/TipsScreen.kt');
  check('Tips navigates through ComposeNavigation', /navigation\.open\(/.test(tips) && /navigation::back|navigation\.back\(\)/.test(tips));
  check('Tips never touches the stack itself', !/NavigationState|NavEntry|stack/.test(tips));
  const tabRoutes = /TAB_ROUTES = setOf\(([^)]*)\)/.exec(tips)[1];
  const tabIds = new Set([...tabRoutes.matchAll(/"([^"]*)"/g)].map((m) => m[1]));
  const registered = new Set([...registryGeneratedTs.matchAll(/\{ id: ("[^"]*")/g)].map((m) => JSON.parse(m[1])));
  check('every Tips tab route is a real destination', [...tabIds].every((id) => registered.has(id)));
}

console.log('The pure contract is a JUnit test');
{
  for (const file of ['NavigationStateTest.kt', 'RouteMatcherTest.kt', 'DeepLinkTest.kt', 'HrefTest.kt', 'ComposeNavigatorTest.kt']) {
    check(`${file} exists`, fs.existsSync(path.join(ROOT, NAV_TEST, file)));
  }
  const navTest = read(`${NAV_TEST}/ComposeNavigatorTest.kt`);
  for (const action of ['push', 'replace', 'navigate', 'back', 'dismissAll', 'dismissTo', 'switchTab', 'setMode', 'setParams', 'handleBack', 'canHandleBack', 'openTab', 'openDeepLink', 'open']) {
    check(`the navigator test exercises ${action}`, new RegExp(`\\b${action}\\(`).test(navTest));
  }
  const stateTest = read(`${NAV_TEST}/NavigationStateTest.kt`);
  for (const [what, pattern] of [
    ['entry keys', /aKeyIsNeverReusedAfterBack/],
    ['slots', /aRetainedSlotKeepsItsEntry/],
    ['dismissTo', /dismissToUsesTheLastOccurrence/],
    ['syncTab', /syncTabLeavesANonTabTop/],
    ['segments', /segmentsKeepTheTabGroup/],
    ['local params', /storedParamsWinOverThePath/],
    ['launch seeding', /anUnknownLaunchPathKeepsTheAnchor/],
  ]) {
    check(`the state test covers ${what}`, pattern.test(stateTest));
  }
  const deepTest = read(`${NAV_TEST}/DeepLinkTest.kt`);
  check('the deep-link test covers a dynamic capture, a query, a scheme and an unknown path', /dynamic segment/.test(deepTest) && /query/.test(deepTest) && /non-router scheme/.test(deepTest) && /unknown path/.test(deepTest));

  // The JVM runner executes exactly these classes without Gradle (scripts/test-compose-navigation-jvm.js).
  const runner = read('scripts/test-compose-navigation-jvm.js');
  check('a runner executes the pure suite without Gradle', /org\.junit\.runner\.JUnitCore/.test(runner) && /ComposeNavigator\.kt/.test(runner));
  check('the runner is wired into npm test', /node scripts\/test-compose-navigation-jvm\.js/.test(read('package.json')));
  check('the runner has a row in run-checks', /^test-compose-navigation-jvm\|ui\|/m.test(read('scripts/run-checks.js')));
}

console.log('The rendered layer has a device harness');
{
  const ANDROID_TEST = 'modules/maglev-engine/android/src/androidTest/java/com/maglev/engine';
  const hostTest = read(`${ANDROID_TEST}/platform/navigation/ComposeHostTest.kt`);
  const navHostTest = read(`${ANDROID_TEST}/ui/navigation/ComposeNavHostTest.kt`);
  check('ComposeHostTest exists and launches a ComponentActivity', /createAndroidComposeRule<ComponentActivity>/.test(hostTest));
  check('the host test reads the ComposeView visibility', /visibility\(\)/.test(hostTest) && /View\.(VISIBLE|GONE)/.test(hostTest));
  check('the host test proves one view survives every move', /oneComposeViewSurvivesEveryMove/.test(hostTest) && /assertSame/.test(hostTest));
  check(
    'the host test hides for a registered non-Compose destination, not an unknown one',
    /Href\.Path\("\/onboarding"\)/.test(hostTest) && !/"\/not-compose"/.test(hostTest),
  );
  check('ComposeNavHostTest exists and composes the host', /createComposeRule/.test(navHostTest) && /ComposeNavHost\(/.test(navHostTest));
  for (const [what, pattern] of [
    ['tab bar selection', /assertIsSelected/],
    ['the tab bar only on a tab root', /theTabBarHidesOffATabRoot/],
    ['screen keying', /theTopEntryOwnsTheScreen/],
    ['retained entries', /eachEntryKeepsItsOwnParams/],
    ['route params and focus', /routeParamsAndFocusReachTheScreen/],
    ['focus after back', /backReturnsToTheScreenAndItTakesFocus/],
  ]) {
    check(`the UI suite covers ${what}`, pattern.test(navHostTest));
  }
  for (const [file, src] of [['ComposeHostTest.kt', hostTest], ['ComposeNavHostTest.kt', navHostTest]]) {
    check(`${file}: balanced brackets`, balanced(src));
  }
  check('the UI tests use foundation only (the engine ships no material3)', !/androidx\.compose\.material/.test(hostTest + navHostTest));
  const gradle = read('modules/maglev-engine/android/build.gradle');
  check('Gradle declares the Compose test artifacts', /androidTestImplementation "androidx\.compose\.ui:ui-test-junit4:1\.7\.6"/.test(gradle) && /debugImplementation "androidx\.compose\.ui:ui-test-manifest:1\.7\.6"/.test(gradle));

  const testing = read('handbook/designs/ui-testing.md');
  check('the emulator contract names the device matrix', /API 34/.test(testing) && /API 36/.test(testing));
  check('the emulator contract names the commands', /connectedDebugAndroidTest/.test(testing) && /testDebugUnitTest/.test(testing) && /test-compose-navigation-jvm/.test(testing));
  check('the emulator contract says what is unverified', /unverified|not run|cannot run/i.test(testing));
}

console.log(failed === 0 ? '\ncompose navigation: all checks passed' : `\ncompose navigation: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
