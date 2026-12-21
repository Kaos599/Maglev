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

## Port order (from the flow map)

1. Tokens: colours/themes, type slots, spacing, motion, `PixelIcon`, haptics.
2. Primitives: `PressableScale` → `Button`/`IconButton`/`ListRow`/`Toggle`/`Chip`/`SegmentedControl`/`TextField`/`SectionHeader`/`Banner`/`ProgressBar`/`EmptyBlock`.
3. Overlays: `Sheet`, `Dialog`, `ButtonPair`, `NoticeHost`.
4. Shell + tabs + three simple settings screens (proves navigation).
5. Transfers list (`DownloadCard`, `StatusLine`).
6. Detail screens.
7. Add flow (`MorphButton`, `SaveToCard`).
8. Settings long tail (`SettingsSearch`).
9. Browser (its own track).
10. Search, Assistant, Stats, Feeds, Onboarding.

Group complexity: Browser XL; Transfers tab, Add, Detail, Settings overall, Search and Assistant L; UI kit, Stats and Shell M; Feeds, Onboarding S/M.

Top risks: the browser WebView bridge, the engine boundary (`EngineContext`), design-system drift (3 themes, 8 accents, 3 font styles), sheet/focus/back semantics, and list recycling/lifecycle.

## Decisions from the Compose research

- **Host:** a full Compose destination in the Kotlin navigation host, not a `ComposeView` nested in RN views (nested ones are only for temporary shared chrome). Only the top screen is mounted, so each destination can be wholly RN or wholly Compose.
- **State:** Kotlin owns it. `NavigationState` stays immutable, the host exposes a `StateFlow`, Compose reads it with `collectAsStateWithLifecycle`, and JS reads the same state through the bridge. `NavigationProvider` must become a subscriber, never a second source of truth.
- **Theme:** one `Colors.kt` holding every hex (mirroring "no hex outside constants/"), provided through `CompositionLocal`, mapped onto `MaterialTheme.colorScheme` (bg→background, surface→surface, accent→primary, danger→error, border→outlineVariant, download→tertiary, and so on). The font style is live, so read it from a `CompositionLocal`, never a constant. Do not adopt Material motion: 250 ms max, ease-out, reduce motion honored.
- **Testing:** pure logic on the JVM; Compose UI tests need an emulator (API 34+ for the service, 36 for the Live Update). Matrix from DESIGN.md: three themes, two accents, three font styles, reduce motion, 320 dp, font scale 2.
- **Pitfalls:** many `ComposeView`s inside RN lists (own composition each), per-frame bridge traffic for progress, and double layout/nested scrolling.
- **Order:** tokens → primitives → settings leaves → tab roots → transfers/detail/browser → onboarding/engine-error, deleting each RN screen as its destination moves.

## Accessibility parity

- Base: `PressableScale` owns the focus ring and the 44 dp hit area; every primitive carries a role, label and state (Button, IconButton, ListRow, Toggle, Chip, SegmentedControl, TextField, Sheet, Dialog, ProgressBar, Banner, section headers).
- Compose mapping: `Role.*` plus `selectableGroup()`; `toggleable(state, role = Role.Switch)`; `contentDescription` only for icon-only controls; `stateDescription` for busy/expanded; `progressBarRangeInfo` for progress; `mergeDescendants` except on a row holding a Toggle; `minimumInteractiveComponentSize()`; `liveRegion` for banners; `error()` on fields; a `FocusRequester` returns focus when a sheet or dialog closes.
- Do not copy these React Native gaps: silent badges/dots on IconButton, Dialog not restoring focus, the scrim as the first focus stop, TextField overloading its hint as the error, indeterminate progress with no label, `JargonText` double-stops, sliders exposing only text values.
- Emulator matrix: 320 dp, font scale 2 (tab labels capped 1.15, brand 1.35), and TalkBack on sheet/dialog focus, tab badges, chip/segment selection, TextField errors, transfer progress and the browser address actions.

## Spike result

The pilot is ported on `spike/compose-ui`: a `ComposeHost` over `NavigationState` (`634682bb`), the full theme bridge with a parity check against `constants/theme.ts` (`15cb1087`, `7a39be84`), and the Settings → Tips screen with 79 tips and 8 topics matching the RN copy exactly (`490237d1`). Plain Kotlin pieces compile against `android.jar`; the Compose runtime, gestures, sheets and the Activity wiring are unverified (no Compose artifacts and no emulator here).

Effort estimate for the remaining 60 screens: **65–120 engineer-days**, roughly 3–6 weeks wall clock with five agents, plus review and emulator verification, and 30–50% more without the shared kit first. The biggest schedule risk is verification, not code: nothing beyond compilation-by-inspection can be claimed until an emulator exists.

## Known limits

- No emulator binary or attached device in this environment, so runtime checks are blocked until one exists.
- Gradle builds need a generated `android/` tree; the shared `node_modules` is a per-package mirror.
- The Expo port is still removing the last dependencies, so the spike may need a rebase.
