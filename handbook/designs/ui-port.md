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

- `TransfersState.kt` maps one `onTelemetry` body to rows (torrents, link downloads, debrid jobs) and the totals `aggregateSnapshots` computes; `TransfersStore` publishes it as a `StateFlow`. The module hands `ComposeData` every event after JavaScript gets it, so both UIs see one poll. A download row keeps every field the transfers list reads, including the needs-link trio (`keepsPause`, `unprovenWhole`, `linkNotKept`), `secretLink`, `existing` and `audioConvert`.
- `EngineStatus.kt` is the `EngineStatus` union (`Ready` has no `simulated`: no simulator runs on the host) and `EngineStatusStore`, fed by the init and restart results.
- `SettingsState.kt` and `SettingsStore.kt` read and write the one saved payload (`maglev_settings` in the shared SQLite kv store) with `ThemeContext`'s fallback rules for mode, accent and font style. There is no second schema: a write keeps every other field and the schema version as they were.

**One payload, two caches.** While the React Native screens still run, both stores (Kotlin `SettingsStore` and JavaScript `MaglevSettingsStore`) cache the payload in memory. The rule: a write never merges onto the cache, it re-reads the kv entry first, overlays only the field that changed and writes that back; the React Native store re-reads before it merges too. A single field still has one writer at a time (the Compose screen or the React Native one), and the Kotlin side reloads on foreground. The appearance keeps two mode values: `mode` is what the theme draws and `savedMode` is the choice on disk, so a `system` choice is written back as `system`, never as the resolved light/oled. `system` follows the phone's night-mode bit and is re-resolved when the configuration changes. `vibration` is carried with the appearance and gates the Compose kit's haptics (`LocalHapticsEnabled` in the theme), the same preference that drives `setHapticsEnabled` on the React Native side. An unreadable kv keeps the last value, and a failed write keeps the session's, like the React Native store.

**Verification.** `scripts/test-compose-data.js` checks the row fields against the TypeScript interfaces in both directions (every TS field mapped or documented as owned by another screen, every Kotlin field a real read), the mapping defaults against `snapshotMapping.ts`, the appearance rules and defaults against `ThemeContext.tsx` and `MaglevSettings.types.ts` (running `migrateSettings` to prove the legacy pure-black branch is dead), and the module wiring. `TransfersStateTest`, `SettingsStateTest` and `EngineStatusTest` run the pure layer (37 JUnit tests with the cached Kotlin compiler against `android.jar`).

**Known limits.** Compose artifacts are absent here, so the holders are compiled and tested but nothing collects them in a composition yet; the kit's haptics gate and its host wiring are source-checked only. A Kotlin settings write is not pushed into the running JavaScript store: React Native sees it on its next foreground reload.

## Settings · Interface (US39)

The second real screen: `ui/screens/settings/appearance/` ports `app/settings/interface.tsx` with the shared parts it reads (`SettingsPage`, `Card`, `Caption`, `ChipGroup`, `DensitySheet`, `DensityThumb`, `TabsSection`, `AppIconSection`).

- **Copy and structure.** `InterfaceCopy.kt` carries every string and option list in the RN order: mode, accent, font, the Transfers rows, the density sheet, the Tabs and App icon cards. `InterfaceLogic.kt` holds the pure decisions: how a saved `system` mode resolves, the density row's line and spoken label, a chip label for a line count, a font card's sample, icon and spoken text.
- **Settings.** The screen reads and writes the one payload through `SettingsStore`, which now carries the whole Appearance section (`telemetryDensity`, `showSpeedTotals`, `swipeActions`, `showFileIcons`, `vibration`) and keeps the saved mode choice apart from the resolved one: while on System, changing the accent no longer rewrites the mode to OLED. Two auxiliary preferences keep their own kv keys, exactly as the RN hooks do: `NameLinesState.kt` (`maglev.transfers.nameLines.v1`, `maglev.files.nameLines.v1`) and `TabPrefsState.kt` (`maglev.tabs.prefs.v1`, with the one-time Browser-tab migration and the Assistant gate).
- **Kit.** `Sheet.kt` joins the kit: a dialog pinned to the bottom, dismissed by back, the backdrop or its buttons, used by the density and reorder sheets.

**Verification.** `scripts/test-compose-interface.js` compares the copy string by string (each option list, 57 screen strings, every copy const), the section order, the eight appearance keys the RN screen touches against `UiAppearance`'s read and write, the accessibility contract (roles, labels, selected state, the silent vibration switch, 44 dp targets, the hidden thumbnail) and that the screen has no kv read or hex of its own. `InterfaceLogicTest` runs the pure decisions; the extended data tests run every store (47 JUnit tests in all with the cached Kotlin compiler against `android.jar`). `test-compose-data.js` also checks the new data files against the TS sources.

**Known divergences.** The density preview is the 44 x 32 thumbnail drawing, not the RN sheet's full page replica (it is built from `ProgressCard`, `DownloadStats`, `TorrentStats` and `CompactLine`, none of which are ported). The sheet has no slide animation or drag-to-dismiss. The app icon preview is the launcher icon's own drawable, looked up by resource name, not the generated SVG layers. The Tabs drag shift is an animated offset where the RN uses Reanimated, hold-to-drag uses the platform long-press timeout (500 ms; the RN set 250 ms), the Assistant row reads its gate from the host's one flow (there is no live assistant prefs store yet), and the `focus` param is handled once by `SettingsFocus.kt` but only the hub anchors its rows so far. The Compose tab bar now draws the order and visibility saved here (ComposeData owns the one `TabPrefsStore`). Vibration reaches the Compose controls through the theme's haptics flag (the kit's press and toggle consult it); the RN module keeps its own in-memory flag until the JavaScript store is retired. The legacy `PURE_OLED` pair is left as saved but not read: migrateSettings fills `mode` first, so ThemeContext's legacy branch is dead.

**Unverified.** No Compose artifacts and no emulator here: the composables are source-checked (brackets balanced, imports and APIs read by hand), never compiled or rendered. US39's Gradle verify step (`./gradlew :app:assembleDebug`) was not run.

## Settings · Hub (US06)

The Settings tab: `ui/screens/settings/hub/` ports `app/(tabs)/settings.tsx` with the shared parts it reads (`SettingsSearch`, `SettingsFocus`, `StopMaglev`, `MoreBelow`, `SettingsParts`), plus `SettingsIndex.kt`, `SettingsSearch.kt` and `SettingsFocus.kt` beside them.

- **Copy and structure.** `SettingsHubCopy.kt` carries every string and value rule: the six sections in the RN order (App, General, Finding things, Transfers, Network and power, then the Stop card with no header), all 22 rows with the same icons and routes, the search box and its empty line, the "More below" pill, and Stop Maglev's confirm dialog. `SettingsHubLogic.kt` builds the rows, the value strings (`formatLimit`, `scheduleSummary`, `feedAutomationSummary`, `hubValue`, the video/audio line), the needs-attention banners and the search result routes.
- **The index and search.** `SettingsIndex.kt` is generated from `utils/settingsIndex.ts` by `scripts/gen-settings-index.js` (243 entries and 16 synonym groups, `--check` compares). `SettingsSearch.kt` is the same search rule (stem, synonym groups, typo distance, soft AND, ranking) and the focus match (`rowKey`, `sectionKey`, `pickAnchor`).
- **Focus, once.** `SettingsFocus.kt` is one provider/anchor pair for the hub and every settings page: it looks a `focus` id up in the index, brings the row (or its section) into view, holds the highlight 1.5 s and fades it over 0.9 s, then clears the param. `SettingsPage.kt` provides it, so a sub-screen only wraps its rows in `FocusAnchor`.
- **Tab prefs, once.** `ComposeData` owns the one `TabPrefsStore` (and the name-line, hub and settings stores); the tab bar collects it through `ComposeNavHost`/`orderedTabs`, and Settings › Appearance reads the same instance instead of opening its own.
- **Settings.** `HubValues.kt` reads the same payloads the RN hooks read, with their tolerant defaults: the one settings payload (appearance, bandwidth, power, network, folder, subtitles, debrid), and the browser, search, feed-automation, schedule, watch, update, stats, link-download and more-below-hint keys. `EngineFacts.kt` carries the storage and permission answers the module now shares with the Compose layer (`onStorageStatus`, `getPermissionStatus`), and the debrid row reads the accounts Kotlin already saved. No row invents a value: an unknown permission or an unsaved search list shows no value.

**Verification.** `scripts/test-compose-settings.js` parses the RN screen and compares the sections and all 22 rows (title, icon, route, order), the copy inventory (92 strings), every value source, the focus contract and the wiring (one host tab-prefs store, no second settings source, no kv or hex in the screen). `scripts/test-compose-settings-jvm.js` compiles the pure files against `android.jar` with the cached Kotlin compiler and runs `SettingsSearchTest`, `SettingsHubLogicTest`, `HubValuesTest` and `TabPrefsStateTest` (43 JUnit tests).

**Known divergences.** The search field cannot switch autocorrect off (the same kit limit as the mono fields). The bottom fade is a Compose gradient whose alpha animates, not the SVG stop stack; the pill bobs with the same motion tokens but no Reanimated. Stop Maglev calls `EngineHost.shutdownFromNotification()` on the IO dispatcher (the RN module's `stopMaglev`), and its confirm is a plain Compose `Dialog` with no open animation. The legacy-storage action asks the runtime permission through the activity result, where RN asked through the module; the other banner actions open the system settings, and the permission answer is read again on foreground. The About value is the installed package's `versionName`, not `Constants.expoConfig.version` (the same number at runtime). The search-sources row shows its count only when a provider list was saved: the default list lives in the TS search stack, which is not ported. The watches count reads the saved array directly. The debrid row reads the saved account cache at attach and on foreground, with no network refresh on view.

**Unverified.** No Compose artifacts and no emulator here: `SettingsHubScreen`, the focus provider and the tab-bar collection are source-checked only, never compiled or rendered, and no Gradle build or instrumentation test ran. The JVM suite proves the pure rows, search and parsing, not the composables.

## Settings · Downloads (US37)

`ui/screens/settings/downloads/` ports `app/settings/downloads.tsx` with the shared parts it reads (`PartsSection`, `RetrySection`, `ClipboardSetting`, `SliderSetting`, `SettingsParts`).

- **Copy and structure.** `DownloadsCopy.kt` carries every string in the RN order: the page title "Adding and finishing", the "Adding downloads" card (the shared-link switch, the copied-link prompt), the "Link downloads" card (parts, stream chunks, retry), the retry caption, and the "When downloads finish" card (close when done, resume after restart). `DownloadsLogic.kt` holds the pure retry decisions: the slider value (Off is 0), the wait text (`Off`, `5 min`, `1 h`), the change a pick makes (0 turns retry off and keeps the last wait; 1–1440 turns it on; anything else changes nothing) and the typed-minutes rule.
- **Kit.** `StepSlider.kt` joins the kit: one thumb on one track, the 44 dp strip as the grab area, stop names inside it, and a range plus custom increment/decrement actions for TalkBack. `SliderSetting.kt` is the shared slider row (label, value, stop names, caption, the typing sheet, `Custom`, exact position between stops) and `SettingsInputSheet.kt` the one-field sheet with inline validation. `SliderLogic.kt` is the stop math (`nearestStop`, `stopPosition`, `parseIntIn`).
- **Settings.** Six payload fields go through `SettingsStore` (now carrying `downloads` and `updateDownloads`): `storage.addWithoutAsking`, `power.autoExitOnComplete`, `power.resumeAfterRestart`, `bandwidth.autoRetry`, `autoRetryDelayMin`, `autoRetryAlways`. The write is a read-modify-write through `editSettingsJson`, the one envelope rule `SettingsState` shares, so no other field or the schema version is dropped. The link-download counts (`maglev.linkDownloads.prefs.v1`) and the copied-link prompt (`maglev.clipboard.catch.v1`) keep their own kv keys in `DownloadsState.kt` / `DownloadsPrefsStore`, owned by `ComposeData`, exactly as their hooks keep them.

**Verification.** `scripts/test-compose-downloads.js` compares the copy string by string with the RN sources (every const mapped to its source, no stray or unused const), the section and row order, the six payload fields against their read and write, the two kv keys, the one-source rule (no kv read, key or hex in the screen), the accessibility contract (each switch labelled, the slider's label/value/range, hidden inner text, 44 dp strip and thumb, Custom's spoken label, the keep row only while retry is on, the sheet's disabled Save and error after an edit) and the wiring. `DownloadsLogicTest` (4 tests) runs in the settings JVM suite, now 72 tests with `SliderLogicTest`, `SettingsStateTest` and `DownloadsStateTest` (9 tests on the payload reads, the write and the prefs store); `test-compose-data.js` compares the defaults, keys and choices with the TS sources.

**Known divergences.** The slider has no press-scale on the thumb, and its pointer input has no explicit gesture arbitration (the RN gesture starts after 8 dp horizontally and fails after 12 dp vertically); which gesture wins a diagonal drag against the page scroll is not proved here. RN's `adjustable` role with a text value becomes a range plus a spoken `stateDescription` and custom Increment/Decrement actions. The typing sheet does not focus its field when it opens, so the keyboard comes up on the first tap (the kit sheet has no on-opened focus). The sheet has no slide animation, like every sheet in the kit. Both settings caches still live in memory while the RN screens run: one writer per field until the JavaScript store is retired.

**Unverified.** No Compose artifacts and no emulator here: the screen, the slider row and the sheet are source-checked (brackets balanced, imports and APIs read by hand), never compiled or rendered, and no Gradle build or instrumentation test ran. The JVM suite proves the pure retry and stop math and the payload reads and writes, not the composables.

## Known limits

- No emulator binary or attached device in this environment, so runtime checks are blocked until one exists.
- Gradle builds need a generated `android/` tree; the shared `node_modules` is a per-package mirror.
- The Expo port is still removing the last dependencies, so the spike may need a rebase.
