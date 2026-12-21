# UI → Compose port

**Status:** spike. **Branch:** `spike/compose-ui`, never merged into `feature/port-expo-to-kotlin`.
**Goal:** move the React Native UI to Jetpack Compose screen by screen, on top of the Kotlin-hosted app the Expo port leaves behind.

The Expo port and the UI port are separate goals. The UI port starts from a branch of its own, and its code never lands on the integration branch of the Expo port.

## Tracking

- Tasks: `handbook/designs/ui-port-tasks.seed.json` (foundation U0.1–U0.6, screens US01–US61).
- Live state: `<git-common-dir>/ui-port-tasks.json`, shared by every worktree.
- Run: `PORT_TASKS_SEED=handbook/designs/ui-port-tasks.seed.json node scripts/port-tasks.js status|ready|claim <id> --agent <name>|done <id> --commit <sha>`.

## How the work runs

- At least five agents stay in flight while the port is active: implementation, adversarial review, emulator checks, verification, research and UX-flow work all count.
- One owner per task and per file. Worktrees share dependencies through `scripts/share-node-modules.js`.
- Every batch gets an adversarial review before it is accepted (the `audit` or `bug-hunt-review` posture), not just a typecheck.
- Local commits only: no push, no tag, no PR.
- Nothing is "done" until a contract proves it: Compose UI test, emulator run, or a screen-by-screen parity check.

## Milestones

1. **Foundation (U0):** Compose host inside the Kotlin navigation host, theme bridge, data access, shared kit, navigation, test harness.
2. **Pilot:** one small real screen, plus an effort estimate for the rest.
3. **Batches by flow:** order comes from the flow map (tabs, add, browser, detail, settings, assistant, feeds).
4. **Parity gate per batch:** same copy, layout intent, states, accessibility, back handling and performance as the React Native screen.
5. **Removal:** a React Native screen is deleted only when its Compose batch is green.

## Definition of done

Every screen has a Compose implementation, no React Native screen remains, the emulator pass is green, and the adversarial review signs off.

## Shared kit (U0.4)

The Compose primitives live in `modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/`, one RN primitive at a time from `components/ui/`: `PressableScale` (and its focus ring), `Button`, `IconButton`, `ListRow`, `Toggle`, `Chip`, `SegmentedControl`, `TextField`, `SectionHeader`, `Banner`, `ProgressBar` and `EmptyBlock`, plus `PixelIcon` and the generated `MaglevIcons.kt` (`node scripts/gen-compose-icons.js`, from `components/icons.generated.ts`).

- **Theme only.** `MaglevTheme.colors`, `MaglevTheme.type`, `MaglevSpacing`, `MaglevRadius`, `MaglevTouch`. No hex outside `ui/theme`.
- **Accessibility.** Each control has its role (`Role.Button`, `Role.Switch`, `Role.RadioButton`, `Role.Tab`), a label, and the state a person hears: `stateDescription` for a busy button, a range for a bar, live regions on errors and banners. Text inside a control that sets its own label is hidden from the tree. A row with an accessory is not merged. Every target is at least 44 dp (RN widens a small control with `hitSlop`; Compose has no slop, so the layout is the target), and the 2 dp focus ring is drawn, never a border.
- **Verification.** `scripts/test-compose-kit.js` (in `npm test`) checks every RN prop against the Kotlin API or a documented divergence, the tokens, and the accessibility contract; `KitTokensTest.kt` checks the pure decisions (labels, roles, geometry, selection contrast) under Gradle. Compose is not installed in every environment, so the composables themselves are only parse-checked, never rendered.
- **Known divergences.** A `pressableRef`/`buttonRef` becomes a `FocusRequester` at the call site. `hitSlop` becomes layout (`minTouchTarget`), since Compose has no slop. `ProgressBar.flow` (racing chevrons and the bolt) waits on a FlowChevrons port. Text field autocorrect/spellcheck is not switched off for mono fields (only capitalization).

## Navigation (U0.5)

The Compose layer navigates the one Kotlin model, `NavigationState` in `platform/navigation/`, and adds nothing parallel to it:

- `NavigationState` now carries the whole expo-router facade the TypeScript port already implements: `pathname`, `segments`, `localParams`, `setParams`, `dismissAll`; `Tabs.kt` brings `tabDestinations`, `hrefsForScreen`, `tabLabel` and `tabIcon`; `Href.kt` is expo-router's `Href` union (`Path` or `Named`) with `resolveHref` resolving to the registry's pattern (`/torrent/[id]`, never `/torrent/abc`) and keeping the path-captured params apart, so only they fill the pathname.
- `DeepLink.kt` turns a path or a `maglev://` link into a registered destination and its params (captured segments plus decoded query values). Any other scheme belongs to the share/native-intent policy, exactly where `app/+native-intent.tsx` rewrites it before the router.
- `ComposeNavigator` is the state holder: the same `push`, `replace`, `navigate`, `back`, `dismissTo`, `dismissAll`, `setParams` as `navigation.tsx` (it implements `Router`), plus the tab actions, Android back and deep-link entry. A launch link keeps expo-router's `(tabs)` anchor under it; a link to a tab selects that tab; Back on a tab root returns to Transfers (Issue #77).
- On the Compose side (`ui/navigation/`), `LocalRouteContext` and `LocalRouter` let a screen, or any composable under it, read its own params and navigate; the tab bar draws only on a tab root. `ComposeHost` renders the top screen when a Compose screen owns it and stays hidden otherwise.

**Verification.** `scripts/test-compose-navigation.js` checks the facade mapping in both directions, the state fields and constants, the `Router` interface, the Kotlin and TypeScript registries row by row, the matcher rules, deep-link entry, the single-stack rule, the host contracts (back only when handled, route context, tabs, 44 dp tab targets, no hex) and that the JUnit suite names every action. `NavigationStateTest`, `RouteMatcherTest`, `DeepLinkTest` and `ComposeNavigatorTest` run the pure layer: `scripts/test-compose-navigation-jvm.js` executes them with JUnit and no Gradle, and `:maglev-engine:testDebugUnitTest` runs them in CI. The rendered layer has Compose UI tests (`ComposeNavHostTest`, `ComposeHostTest`) and an emulator contract in [ui-testing.md](ui-testing.md). Compose artifacts are absent here, so `ComposeNavHost`, `TabBar`, `RouteContext` and the reworked `ComposeHost` are source-checked only, never compiled or rendered, and no emulator exists for the back gesture.

**Known divergences.** `Router` methods return a Boolean (did the guard accept the move) where expo-router returned void. `tabIcon("/browse")` uses the browser page icon: the animated React Native tab glyph has no Compose icon yet. The Compose bar applies the saved tab prefs (order, hidden tabs, titles) through `visibleTabs` when the host passes them, and keeps registry order with no prefs; the host's settings bridge is what reads them from the kv store. The model's main root is named `transfers` while the registry calls it `/`; `canonicalId` and `modelId` are the one pair of aliases between the two names, applied at every boundary (route context, pathname, screen lookup, tab bar, links, rules), so `transfers` stays only the model's name. The TypeScript facade still compares the two names directly (`state.tab === tab.id`), fills `[name]` slots into the destination id in `resolveHref`, keeps `Href.Path`'s query in the id, fills the pathname from every param, leaves the tab field alone on a push, and drops a tab's stack on a switch; the Kotlin side fixes each of those (the full per-tab stack waits for the model task) and says why in the code.

## Data access (U0.3)

A Compose screen reads the engine and the settings through host-owned state holders in `modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/`, never by polling or by keeping its own copy:

- `TransfersState.kt` maps one `onTelemetry` body to rows (torrents, link downloads, debrid jobs) and the totals `aggregateSnapshots` computes; `TransfersStore` publishes it as a `StateFlow`. The module hands `ComposeData` every event after JavaScript gets it, so both UIs see one poll.
- `EngineStatus.kt` is the `EngineStatus` union (`Ready` has no `simulated`: no simulator runs on the host) and `EngineStatusStore`, fed by the init and restart results.
- `SettingsState.kt` and `SettingsStore.kt` read and write the one saved payload (`maglev_settings` in the shared SQLite kv store) with `ThemeContext`'s fallback rules for mode, accent and font style. There is no second schema: a write keeps every other field and the schema version as they were.

**Verification.** `scripts/test-compose-data.js` checks the row fields against `MaglevEngine.types.ts`, the mapping defaults against `snapshotMapping.ts`, the appearance rules and defaults against `ThemeContext.tsx` and `MaglevSettings.types.ts`, and the module wiring. `TransfersStateTest`, `SettingsStateTest` and `EngineStatusTest` run the pure layer (26 JUnit tests with the cached Kotlin compiler against `android.jar`).

**Known limits.** Both settings caches (JavaScript and Kotlin) live in memory while the React Native screens still run, so a change written by one can be overwritten by the next change in the other; one writer per field is the rule until the JavaScript store is retired. Compose artifacts are absent here, so the holders are compiled and tested but nothing collects them in a composition yet.

## Home screen (US04)

The Transfers home is the second real Compose screen (`ui/screens/transfers/`): the header and its selection form, the name filter, the six filter chips with counts, the Done filter's Clear finished row, the merged list (torrents, link downloads, debrid jobs) with the not-started group, the teaching empty state, the no-match block, a link download's card, a torrent's and a debrid job's card line, the + menu, and the sort, more, clear-finished and delete sheets. It reads the one `TransfersStore` and asks a `TransfersActions` interface the host implements over `EngineHost`; it keeps no transfers of its own.

The pure layer (`TransfersHomeLogic.kt`, `TransfersHomeCopy.kt`) ports model.ts, downloadCopy.ts, reasons.ts, rates.ts, format.ts, fileKind.ts and the debrid row copy. `TransfersHomeLogicTest` runs 42 JUnit tests through `scripts/test-compose-transfers-jvm.js` (the cached Kotlin compiler against android.jar); `scripts/test-compose-transfers.js` checks the filter ids and labels, the sort keys, every static copy line against the RN sources, and re-runs the format vectors through constants/format.ts.

**Known limits.** The screen is source-checked only: no Compose artifacts here, so it has never been compiled or rendered. Not ported yet: the message bar and its arrivals, the speed totals, pull to refresh, swipe actions, the bulk bar's animations, the subtitle sheet, Stop Maglev, the clipboard offer above the list, the finish flip, and saving the sort. The status line has no fixed-width value slot or large-font stacking, the search field does not take focus, the brand mark is the wordmark alone, the empty state's hint is not word-highlighted, Browser opens `/browser` instead of `openBrowser`'s URL, and ButtonPair is a plain row (no stacking at large fonts). The torrent card line covers model.ts `torrentStatus` except the sort-fallback root name, the resolving line and the quiet clock; the download card has no `existing`, `sortFallback`, `audioConvert`, `activeSecs` or `httpStatus` branch because the Kotlin row does not carry those fields yet, so a refused 4xx reads as a network error. The actions call `EngineHost` on the Compose (main) thread: their threading is unproven until an emulator run.

## Known limits

- No emulator binary or attached device in this environment, so runtime checks are blocked until one exists.
- Gradle builds need a generated `android/` tree; the shared `node_modules` is a per-package mirror.
- The Expo port is still removing the last dependencies, so the spike may need a rebase.
