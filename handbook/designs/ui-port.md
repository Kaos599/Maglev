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

## Known limits

- No emulator binary or attached device in this environment, so runtime checks are blocked until one exists.
- Gradle builds need a generated `android/` tree; the shared `node_modules` is a per-package mirror.
- The Expo port is still removing the last dependencies, so the spike may need a rebase.
