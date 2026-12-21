# Expo → native Kotlin port plan

**Status:** in progress. The branch is merged with `dev`; the platform layer, the navigation shell and the config-plugin ports are done, and the last Expo dependencies are being removed.
**Branch:** `feature/port-expo-to-kotlin`.
**Scope:** every Expo surface in the Maglev repository, ported to native Android Kotlin behind the existing React Native UI, with dependencies, file ownership and verification for each task.

**Current state (kept up to date):**
- Phases 1–5 are implemented: clipboard, haptics, bars, constants, crypto, secure store, SQLite + kv-store, filesystem, document picker, streaming fetch, web browser, WorkManager background tasks and the watch worker.
- Phase 6 is complete: route registry (generated from `app/`, 62 destinations), navigation state, the hook facade, Stack/Tabs/Redirect shells, the Outlet host and the Kotlin-backed entry. All screen batches P6.10–P6.16 are migrated and the `expo-router` alias is gone.
- Phase 7 is partly done: `expo-modules-core` is replaced by a plain React Native native-module host, and the 10 config plugins are ported into `android/`. `app.json`/`eas.json` and the remaining Expo packages are being removed (E5–E8).
- Four Expo import sites remain in source (Expo build tooling, `expo-constants`, `expo-file-system`, and the intentional `expo-sqlite` web fallback), tracked by `scripts/test-expo-inventory.js`. Kotlin unit tests pass; the full JS suite is at 208 passed, 1 skipped, 0 failed.
- Work is tracked by `handbook/designs/expo-port-tasks.seed.json` + `scripts/port-tasks.js` (live state in the git common dir, never pushed). The UI-in-Compose port has its own tracker, `handbook/designs/ui-port-tasks.seed.json`, and its own branch (`spike/compose-ui`), never merged here.

---

## 0. How to read this plan

- **Task IDs** are `P<phase>.<n>` (for example `P3.2`). Implementation agents take one task each and must own only the files listed for that task.
- **Risk** is `Low` (mechanical), `Medium` (needs a native API but the contract is small), `High` (state, concurrency or data loss possible), `Critical` (navigation/UI rewrite, or a contract the whole app depends on).
- **Parallelizable** means the task touches no file another in-flight task touches, and can be started as soon as its `depends-on` tasks are merged.
- **Verification** is what proves the task. This project treats CI as the compiler (`AGENTS.md` §4 rule 4): Rust and Gradle need not exist locally, so every Kotlin task must name a JUnit test and a CI job. JS-only tasks use the existing `node scripts/test-*.js` checks plus `npm run check` and `npx tsc --noEmit`.

### Standing constraints (from AGENTS.md, applied to every task)

1. Settings must reach the code they control and must be searchable (`utils/settingsIndex.ts`, `scripts/test-settings-coverage.js`).
2. Errors are plain English and recoverable (`handbook/engine-boundary.md` error codes).
3. State changes start from a model in `specs/<feature>/` (`npm run models`).
4. The boundary page `handbook/engine-boundary.md` changes **first** whenever the TS ⇄ Kotlin contract changes.
5. Comments stand on their own; no planning-document citations.
6. No fabricated values in the bridge: unknown is unknown.
7. Touch targets ≥ 44×44 px; no mixed icon families; no system `monospace`.

---

## 1. What stays React Native vs what becomes Kotlin

### 1.1 Stays React Native / TypeScript

| Area | Files | Why it stays |
|---|---|---|
| Screen and component rendering | `app/**`, `components/**` | The UI is React Native view trees; only the platform capabilities under them move. |
| Styling and design tokens | `constants/theme.ts`, `constants/fontStyles.ts`, `DESIGN.md` | Pure JS token system; unchanged. |
| App state and contexts | `context/EngineContext.tsx`, `context/SettingsContext.tsx`, `context/ThemeContext.tsx` | React providers; they call the bridge façade, which keeps its shape. |
| Pure business logic | `utils/**` (search, feeds, watch/cycle, subtitles, stats/schema, backup/format, etc.) | Already pure and Node-tested; the storage/network adapters under them move. |
| Engine bridge types | `modules/maglev-engine/src/*.types.ts` | The TS ⇄ Kotlin JSON contract is unchanged; only its transport moves. |
| RCT core modules | `Linking`, `Share`, `AppState`, `BackHandler`, `Platform`, `PermissionsAndroid` from `react-native` | Already React Native, not Expo. |
| Native WebView browser | `modules/maglev-engine/src/MaglevBrowser.tsx` + `com.maglev.engine.browser.MaglevBrowserView` | Already native Kotlin, reached through `requireNativeViewManager`. |

### 1.2 Becomes Kotlin (the Expo surface)

`expo-modules-core`, `expo` (`expo/fetch`, `expo/metro-config`, `expo/tsconfig.base`), `expo-asset`, `expo-background-task`, `expo-clipboard`, `expo-constants`, `expo-crypto`, `expo-document-picker`, `expo-file-system`, `expo-font`, `expo-haptics`, `expo-linking`, `expo-navigation-bar`, `expo-router`, `expo-secure-store`, `expo-splash-screen`, `expo-sqlite` (database and `kv-store`), `expo-status-bar`, `expo-task-manager`, `expo-web-browser`. The `@expo-google-fonts/*` packages become Android font resources.

### 1.3 The hard truth about `expo-router`

`expo-router` is not a leaf platform API. It is the app's navigation and routing shell, imported by **95 files** (`app/**` 60, `components/**` 26, `utils/**` 6, `context/EngineContext.tsx`, `index.ts`). It exposes `Stack`, `Tabs`, `Stack.Protected`, `Redirect`, `useRouter`, `router`, `useLocalSearchParams`, `useGlobalSearchParams`, `useSegments`, `usePathname`, `useFocusEffect`, `useIsFocused`, `useRootNavigationState`, `Href`, and file-based routing with `app/+native-intent.tsx`.

Replacing it with the Android **Navigation component** (Kotlin) means the navigation host, back stack, deep-link handling, guards and tab shell move to Kotlin, and every screen's entry/mount/params/focus contract changes. **Phase 6 is therefore the largest phase and implies rewriting the navigation/UI layer**, not just swapping an import. It carries an unresolved architecture decision (see `P6.0`) that must be settled before any screen is migrated:

- **Option A (recommended for scope control):** Kotlin `MainActivity` + Android Navigation component owns the graph, deep links, back handling and guards; each destination hosts a React Native surface (a `ReactRootView` per fragment) that renders the existing screen component. JS keeps `useRouter`-shaped hooks backed by a small native bridge.
- **Option B:** full rewrite of screens to Jetpack Compose. This throws away the entire React Native UI and is out of scope for "port Expo usage"; it is listed so the decision is explicit.

Everything below assumes **Option A** unless `P6.0` records otherwise.

---

## 2. Expo surface inventory

### 2.1 Package-level inventory (`package.json` dependencies)

| Expo package | Direct symbols imported | Consuming files |
|---|---|---|
| `expo` (core) | `fetch as expoFetch` from `expo/fetch`; `getDefaultConfig` from `expo/metro-config` | `utils/assistantApp/useAssistantChat.ts`, `components/browser/torrentFile.ts`, `metro.config.js` |
| `expo-asset` | none directly (transitive for fonts/assets) | via `expo-font`/bundler |
| `expo-background-task` | `registerTaskAsync`, `unregisterTaskAsync`, `BackgroundTaskResult` | `utils/watch/task.ts` |
| `expo-clipboard` | `setStringAsync`, `getStringAsync`, `hasStringAsync` | 18 files, see §2.2 |
| `expo-constants` | `default` (`expoConfig.version`, `expoConfig.extra`, `expoConfig.android…`) | 9 files, see §2.2 |
| `expo-crypto` | `getRandomBytesAsync`, `digestStringAsync`, `CryptoDigestAlgorithm.SHA256`, `CryptoEncoding.BASE64` | `components/assistant/provider/useProviderSetup.tsx` |
| `expo-document-picker` | `getDocumentAsync` | `app/add-torrent.tsx`, `app/(tabs)/index.tsx`, `app/settings/video-sites-sign-in.tsx`, `app/settings/network-advanced.tsx`, `utils/backup/io.ts` |
| `expo-file-system` | `File`, `Directory`, `Paths` (`Paths.cache`, `Paths.document`), `File.downloadFileAsync`, `Directory.pickDirectoryAsync`, `file.text()`, `file.write()`, `file.exists`, `file.delete()` | `utils/audioCover.ts`, `utils/backup/io.ts`, `components/browser/torrentFile.ts`, `app/add-torrent.tsx`, `modules/maglev-engine/src/MaglevNativeBridge.ts` |
| `expo-font` | config plugin only (fonts embedded at build time; `app/_layout.tsx` comment says nothing waits on `useFonts`) | `app.json` plugin, `constants/theme.ts` family names |
| `expo-haptics` | `selectionAsync`, `impactAsync`, `ImpactFeedbackStyle`, `notificationAsync`, `NotificationFeedbackType` | `constants/haptics.ts` only |
| `expo-linking` | none directly; consumed inside `expo-router` | (transitive) |
| `expo-navigation-bar` | `NavigationBar.setStyle` | `components/NavigationBarSync.tsx` |
| `expo-router` | `Stack`, `Tabs`, `Stack.Protected`, `Stack.Screen`, `Redirect`, `SplashScreen`, `useRouter`, `router`, `useLocalSearchParams`, `useGlobalSearchParams`, `useSegments`, `usePathname`, `useFocusEffect`, `useIsFocused`, `useRootNavigationState`, `Href`, `BottomTabBarButtonProps`, `expo-router/entry` | 95 files (§2.3) |
| `expo-secure-store` | `getItemAsync`, `setItemAsync`, `deleteItemAsync` | `utils/prefs/assistantApp.ts`, `utils/prefs/search.ts`, `utils/subtitles/opensubtitlesApp.ts`, `components/assistant/provider/useProviderSetup.tsx` |
| `expo-splash-screen` | `preventAutoHideAsync`, `hideAsync` | `app/_layout.tsx` |
| `expo-sqlite` | `openDatabaseAsync`, `SQLiteDatabase` (`execAsync`, `runAsync`, `getAllAsync`, `withExclusiveTransactionAsync`); `expo-sqlite/kv-store` default export (`getItemSync`, `setItemSync`) | DB: `utils/history/db.ts`, `utils/stats/db.ts`. kv-store: `utils/prefs/*`, `utils/feeds.ts`, `utils/watch/*`, `utils/assistantApp/*`, `modules/maglev-engine/src/MaglevSettingsStore.ts` |
| `expo-status-bar` | `StatusBar` | `app/_layout.tsx` |
| `expo-task-manager` | `defineTask`, `isTaskRegisteredAsync` | `utils/watch/task.ts` |
| `expo-web-browser` | `openBrowserAsync` | `components/assistant/provider/useProviderSetup.tsx` |
| `expo-modules-core` | `Platform`, `requireOptionalNativeModule`, `requireNativeViewManager` | `modules/maglev-engine/src/{MaglevNativeBridge,MaglevTrustedShare,MaglevQuickShare,MaglevBrowser,MaglevCookies}.ts(x)`, `utils/debug/{debugActions,uiTrace}.ts`, `utils/lists/native.ts`, `utils/videoSitesStatus.ts`, `utils/watch/native.ts` |
| `@expo-google-fonts/{inter,silkscreen,space-mono}` | none directly; TTF paths referenced by `app.json` `expo-font` plugin | `app.json`, `constants/theme.ts` |

### 2.2 `expo-clipboard` consumers (18 files)

`app/engine-error.tsx`, `app/browser.tsx`, `app/download/[id].tsx`, `app/torrent/[id].tsx`, `app/add-download.tsx`, `app/add-torrent.tsx`, `app/debrid/[id].tsx`, `app/settings/about.tsx`, `app/settings/browser-blocked-popups-site.tsx`, `context/EngineContext.tsx`, `components/settings/DebridAccountSheet.tsx`, `components/settings/SupportSheet.tsx`, `components/assistant/provider/OpenRouterSignIn.tsx`, `components/browser/FoundTray.tsx`, `components/browser/LinkMenu.tsx`, `components/search/ResultPreviewSheet.tsx`, `utils/crashLog.ts`.

### 2.3 `expo-router` consumers (95 files)

`app/`: `_layout.tsx`, `(tabs)/_layout.tsx`, `(tabs)/assistant.tsx`, `(tabs)/feeds.tsx`, `(tabs)/index.tsx`, `(tabs)/search.tsx`, `(tabs)/settings.tsx`, `+native-intent.tsx`, `add-download.tsx`, `add-links.tsx`, `add-torrent.tsx`, `browser-bookmarks.tsx`, `browser-history.tsx`, `browser.tsx`, `choose-videos.tsx`, `debrid/[id].tsx`, `download-options.tsx`, `download/[id].tsx`, `free-space.tsx`, `stats.tsx`, `torrent/[id].tsx`, all 40 files under `app/settings/`.
`components/`: `assistant/AssistantChatView.tsx`, `browser/StartPage.tsx`, `debrid/useDebridActions.ts`, `debug/DebugActionHost.tsx`, `debug/UiTraceHost.tsx`, `detail/useTorrentDetail.ts`, `ErrorScreen.tsx`, `HighlightSheet.tsx`, `settings/AboutCarousel.tsx`, `settings/NetworkRestartBanner.tsx`, `settings/SettingsParts.tsx`, `settings/SettingsSearch.tsx`, `settings/SignInSiteSheet.tsx`, `ShareHandoff.tsx`, `subtitles/MultiSubtitleSheet.tsx`, `subtitles/SubtitleSheet.tsx`, `subtitles/SubtitlesRow.tsx`, `TransferCard.tsx`, `transfers/BlockBanner.tsx`, `transfers/BoostStrip.tsx`, `transfers/DownloadCard.tsx`, `transfers/FinishFlip.tsx`, `transfers/useDownloadActions.ts`, `transfers/VideoWorkBanners.tsx`, `transfers/WhyHeld.tsx`, `videoSites/SignInBlock.tsx`.
`context/`: `EngineContext.tsx`. `utils/`: `assistant/chatView.ts`, `assistant/runtime.ts`, `assistantApp/useAssistantChat.ts`, `browser/openBrowser.ts`, `browserUrl.ts`, `debug/debugActions.ts`. Plus `index.ts` (`expo-router/entry`).

### 2.4 Config-layer inventory (not imports)

- `app.json` — the Expo manifest: `expo.scheme`, `expo.android.intentFilters`, `expo.android.permissions`, `expo.plugins` (expo-router, expo-splash-screen, expo-font, and the ten local plugins), `expo.experiments.typedRoutes`.
- `metro.config.js` — `getDefaultConfig` from `expo/metro-config`.
- `tsconfig.json` — `extends: "expo/tsconfig.base"`, path alias to `node_modules/expo/node_modules/expo-modules-core`.
- `eas.json` — EAS build profiles.
- `plugins/*.js` (10) — `expo/config-plugins`:
  `withAbiSplits.js`, `withSizeReduction.js`, `withShareIntents.js`, `withAppIcons.js`, `withWindowBackground.js`, `withBackupRules.js`, `withCleartextLan.js`, `withReleaseSigning.js`, `withPrBuild.js`, `withSelfUpdate.js`.
- `index.ts` — `import 'expo-router/entry'`.
- `scripts/rehearsal-retarget.js` and `scripts/test-window-background.js` also `require('expo/config-plugins')`.

---

## 3. Where the replacement Kotlin lives

All replacement code goes into the existing native module, never a new Gradle project, so the build graph and signing stay as they are:

```
modules/maglev-engine/android/src/main/java/com/maglev/engine/
  platform/            NEW package for the ported Expo capabilities
    clipboard/ haptics/ statusbar/ navbar/ constants/ crypto/ securestore/
    splash/ fonts/ filesystem/ sqlite/ network/ webbrowser/ work/ navigation/
```

- Kotlin implementations: `.../com/maglev/engine/platform/<area>/`.
- JUnit tests: `modules/maglev-engine/android/src/test/java/com/maglev/engine/platform/<area>/`.
- TS façade (one module per area, same API shape as today so screens do not change per phase): `modules/maglev-engine/src/platform/<area>.ts`, re-exported from `modules/maglev-engine/src/index.ts`.
- The existing `MaglevEngineModule.kt` (`com.maglev.engine.MaglevEngineModule`, a `ModuleDefinition`) is the host until Phase 7 converts it to a React Native native module and drops `expo-modules-core` (`modules/maglev-engine/android/build.gradle:56` `implementation project(':expo-modules-core')`).

---

## 4. Phases

Each phase lists entry criteria, exit criteria, the files it owns, and its tasks. A phase does not start until the previous phase's exit criteria are met unless a task is marked parallelizable across phases.

---

### Phase 0 — Foundations, decisions and scaffolding

**Entry:** branch `feature/port-expo-to-kotlin` checked out, Expo surface inventory agreed (this document).
**Exit:** the façade contract, the `expo-modules-core` exit decision, the navigation ADR, and the test/build scaffolding exist; nothing user-visible has changed.
**Owns:** `handbook/engine-boundary.md` (contract additions only), `specs/expo-port/`, `modules/maglev-engine/src/platform/`, `modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/`, `modules/maglev-engine/android/src/test/java/com/maglev/engine/platform/`, `handbook/designs/expo-to-kotlin-port.md`.

| ID | Title | Files owned | Depends on | Verification | Parallel |
|---|---|---|---|---|---|
| P0.0 | Record the navigation architecture decision (Option A vs B, §1.3) in the plan and a `specs/expo-port/navigation.tla` state model | `handbook/designs/expo-to-kotlin-port.md`, `specs/expo-port/navigation.tla`, `specs/expo-port/README.md` | — | `npm run models` | no |
| P0.1 | Add the port state model (phases, façade ready, expo removed) and its invariants as the PR acceptance rules | `specs/expo-port/port.tla`, `specs/expo-port/README.md` | P0.0 | `npm run models` | no |
| P0.2 | Define the TS façade contract (`PlatformApi`) that mirrors today's Expo calls, and write it into the boundary page first | `handbook/engine-boundary.md` (§ new "Platform façade"), `modules/maglev-engine/src/platform/index.ts`, `modules/maglev-engine/src/platform/README.md` | P0.1 | `npx tsc --noEmit`; `npm run check:bridge` | no |
| P0.3 | Scaffold the Kotlin `platform` package with an empty `MaglevPlatformModule` and a JUnit smoke test | `modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/MaglevPlatformModule.kt`, `modules/maglev-engine/android/src/test/java/com/maglev/engine/platform/MaglevPlatformModuleTest.kt` | P0.2 | CI `:maglev-engine:testDebugUnitTest --tests "com.maglev.engine.platform.*"` | no |
| P0.4 | Decide and record how RN reaches Kotlin without `expo-modules-core` (React Native TurboModule codegen vs legacy `NativeModule`), and add the Gradle wiring behind a flag | `modules/maglev-engine/android/build.gradle`, `modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/PlatformPackage.kt`, `handbook/engine-boundary.md` | P0.3 | CI APK build; `npx tsc --noEmit` | no |
| P0.5 | Inventory-freshness check: a script that fails if a new `expo*` import appears outside the allow-list in this plan | `scripts/test-expo-inventory.js`, `docs/planning/expo-inventory.allow.json` | P0.2 | `node scripts/test-expo-inventory.js`; wired into `npm run check` | yes (after P0.2) |

---

### Phase 1 — Leaf platform APIs

**Entry:** Phase 0 exit. Each task is a small native capability behind the façade.
**Exit:** all of `expo-clipboard`, `expo-haptics`, `expo-status-bar`, `expo-navigation-bar`, `expo-constants`, `expo-crypto`, `expo-secure-store`, `expo-splash-screen`, `expo-font`/`expo-asset` are served by Kotlin; their imports are gone from source (the packages stay installed until Phase 7).
**Owns:** `modules/maglev-engine/src/platform/*` and the TS consumers listed per task.

| ID | Title | Files owned | Depends on | Verification | Parallel |
|---|---|---|---|---|---|
| P1.1 | Clipboard: `ClipboardManager`/`ClipData` backend (`setStringAsync`, `getStringAsync`, `hasStringAsync`) | Kotlin `platform/clipboard/Clipboard.kt`; TS `platform/clipboard.ts`; replace imports in the 18 files of §2.2 (batch split below) | P0.4 | JUnit `ClipboardTest` (Robolectric `ClipboardManager`); `node scripts/test-copy-voice.js`, `node scripts/test-clipboard-prompt.js` | split into 3 agents by file batch |
| P1.1a | Clipboard consumers batch A | `app/engine-error.tsx`, `app/browser.tsx`, `app/download/[id].tsx`, `app/torrent/[id].tsx`, `app/add-download.tsx`, `app/add-torrent.tsx` | P1.1 | as P1.1 | yes |
| P1.1b | Clipboard consumers batch B | `app/debrid/[id].tsx`, `app/settings/about.tsx`, `app/settings/browser-blocked-popups-site.tsx`, `context/EngineContext.tsx`, `utils/crashLog.ts` | P1.1 | as P1.1 | yes |
| P1.1c | Clipboard consumers batch C | `components/settings/DebridAccountSheet.tsx`, `components/settings/SupportSheet.tsx`, `components/assistant/provider/OpenRouterSignIn.tsx`, `components/browser/FoundTray.tsx`, `components/browser/LinkMenu.tsx`, `components/search/ResultPreviewSheet.tsx` | P1.1 | as P1.1 | yes |
| P1.2 | Haptics: `Vibrator`/`VibratorManager` + `HapticFeedbackConstants` mapping the six verbs | Kotlin `platform/haptics/Haptics.kt`; TS `platform/haptics.ts`; edit `constants/haptics.ts` only | P0.4 | JUnit `HapticsTest`; `node scripts/test-haptics.js` (must still assert nothing outside `constants/haptics.ts` calls it) | yes |
| P1.3 | Status bar: `WindowInsetsControllerCompat` appearance | Kotlin `platform/statusbar/StatusBar.kt`; TS `platform/statusbar.ts`; edit `app/_layout.tsx:4,139` | P0.4 | JUnit `StatusBarTest`; `npx tsc --noEmit` | yes |
| P1.4 | Navigation bar: `WindowInsetsControllerCompat` button appearance (replaces `NavigationBar.setStyle`) | Kotlin `platform/navbar/NavBar.kt`; TS `platform/navbar.ts`; edit `components/NavigationBarSync.tsx` | P0.4 | JUnit `NavBarTest`; `node scripts/test-design-system.js` | yes |
| P1.5 | Constants: `BuildConfig.VERSION_NAME`, `ApplicationInfo`, `Bundle` extras → `expoConfig` shape | Kotlin `platform/constants/AppConstants.kt`; TS `platform/constants.ts`; edit the 9 files in §2.2 | P0.4 | JUnit `AppConstantsTest`; `node scripts/test-version.js`, `node scripts/test-about-extras.js`, `node scripts/test-whats-new-layout.js` | yes |
| P1.6 | Crypto: `SecureRandom` for bytes, `MessageDigest("SHA-256")` + `Base64` for the digest | Kotlin `platform/crypto/Crypto.kt`; TS `platform/crypto.ts`; edit `components/assistant/provider/useProviderSetup.tsx:7,35-36` | P0.4 | JUnit `CryptoTest` (known SHA-256 vector); `node scripts/test-assistant-*` subset | yes |
| P1.7 | Secure storage: `EncryptedSharedPreferences` backed by `AndroidKeyStore` | Kotlin `platform/securestore/SecureStore.kt`; TS `platform/securestore.ts`; edit `utils/prefs/assistantApp.ts`, `utils/prefs/search.ts`, `utils/subtitles/opensubtitlesApp.ts`, `components/assistant/provider/useProviderSetup.tsx` | P0.4 | JUnit `SecureStoreTest`; `node scripts/test-search.js`, `node scripts/test-opensubtitles.js`, `node scripts/test-assistant-providersave.js` | yes |
| P1.8 | Splash: hand control of the launch theme to `SplashScreen`/`setKeepOnScreenCondition` | Kotlin `platform/splash/Splash.kt`; TS `platform/splash.ts`; edit `app/_layout.tsx:3,40,101` | P0.4 | JUnit `SplashTest`; `node scripts/test-window-background.js` | yes |
| P1.9 | Fonts: move the seven TTFs from `@expo-google-fonts/*` into `android/src/main/res/font/`, keep the `FONT_NAMES` families | `modules/maglev-engine/android/src/main/res/font/*`, `constants/theme.ts` (family names only), `constants/fontStyles.ts` if a name changes | P0.4 | `node scripts/test-font-style.js`, `node scripts/test-engine-context.js` | yes |

> Note: `expo-asset` has no direct import; it disappears with the Expo bundler in Phase 7, and the fonts it used to serve are handled by P1.9.

---

### Phase 2 — Storage, filesystem and SQLite

**Entry:** Phase 1 exit. **Exit:** `expo-file-system`, `expo-sqlite` (database and `kv-store`) and `expo-document-picker` are served by Kotlin; history, stats, settings and the backup flow work against the same DB file names and folders.
**Owns:** `modules/maglev-engine/src/platform/{fs,sqlite,docpicker}.ts`, `utils/history/db.ts`, `utils/stats/db.ts`, `utils/prefs/kv.ts`, `utils/backup/io.ts`, `utils/audioCover.ts`, `components/browser/torrentFile.ts`, `modules/maglev-engine/src/MaglevSettingsStore.ts`.

| ID | Title | Files owned | Depends on | Verification | Parallel |
|---|---|---|---|---|---|
| P2.1 | SQLite: `SQLiteOpenHelper` backend with `execAsync/runAsync/getAllAsync/withExclusiveTransactionAsync` parity, WAL + busy_timeout | Kotlin `platform/sqlite/Sqlite.kt`; TS `platform/sqlite.ts`; edit `utils/history/db.ts`, `utils/stats/db.ts` | P0.4 | JUnit `SqliteTest` (in-memory); `node scripts/test-stats.js`, `node scripts/test-stats-screen.js`, `node scripts/test-browser-history.js` | yes |
| P2.2 | kv-store: synchronous key-value over SQLite (same file the JS store uses today) | Kotlin `platform/sqlite/KvStore.kt`; TS `platform/kv.ts`; edit `utils/prefs/kv.ts`, `utils/prefs/{transfers,feedAutomation,schedule}.ts`, `utils/feeds.ts`, `utils/watch/{store,task}.ts`, `modules/maglev-engine/src/MaglevSettingsStore.ts` | P2.1 | JUnit `KvStoreTest`; `node scripts/test-follow.js`, `node scripts/test-tab-swipe.js`, `node scripts/test-settings-coverage.js`, `node scripts/test-p3-reality-contracts.js` | yes |
| P2.3 | File system: `java.io.File` + cache/documents dirs; `downloadFileAsync` via `HttpURLConnection`/OkHttp | Kotlin `platform/filesystem/FileSystem.kt`; TS `platform/filesystem.ts`; edit `utils/audioCover.ts`, `components/browser/torrentFile.ts`, `modules/maglev-engine/src/MaglevNativeBridge.ts:1350-1351` | P0.4 | JUnit `FileSystemTest`; `node scripts/test-subtitles-native.js`, `node scripts/test-browser-found-lifecycle.js` | yes |
| P2.4 | Document picker: `ActivityResultContracts.OpenDocument`/`GetContent` | Kotlin `platform/docpicker/DocumentPicker.kt`; TS `platform/docpicker.ts`; edit `app/add-torrent.tsx`, `app/(tabs)/index.tsx`, `app/settings/video-sites-sign-in.tsx`, `app/settings/network-advanced.tsx` | P0.4 | JUnit `DocumentPickerContractTest`; `node scripts/test-add-flow.js`, `node scripts/test-video-sites.js` | yes |
| P2.5 | Backup IO: SAF `OpenDocumentTree` for save, `OpenDocument` for read, direct POSIX writes | Kotlin `platform/filesystem/SafBackup.kt`; TS `platform/backup.ts`; edit `utils/backup/io.ts` | P2.3, P2.4 | JUnit `SafBackupTest`; `node scripts/test-backup.js`, `node scripts/test-play-storage.js` | yes |

---

### Phase 3 — Networking / fetch

**Entry:** Phase 2 exit. **Exit:** `expo/fetch` (streaming body used by the assistant SSE and the browser `.torrent` fetch) is served by OkHttp in Kotlin; no `from 'expo/fetch'` remains.
**Owns:** `modules/maglev-engine/src/platform/fetch.ts`, `utils/assistantApp/useAssistantChat.ts:6,27`, `components/browser/torrentFile.ts:10,32`.

| ID | Title | Files owned | Depends on | Verification | Parallel |
|---|---|---|---|---|---|
| P3.1 | Streaming fetch: OkHttp `Call` exposing a `ReadableStream`-shaped `body.getReader()` with abort support | Kotlin `platform/network/StreamingFetch.kt`; TS `platform/fetch.ts` | P0.4 | JUnit `StreamingFetchTest` (MockWebServer); `node scripts/test-assistant-sse.js`, `node scripts/test-stream-contract.js` | yes |
| P3.2 | Rewire the assistant chat to the facade | `utils/assistantApp/useAssistantChat.ts` | P3.1 | `node scripts/test-assistant-chat.js`, `node scripts/test-assistant-runner.js` | yes |
| P3.3 | Rewire the browser torrent fetch (headers, credentials omit, capped body) | `components/browser/torrentFile.ts` | P3.1 | `node scripts/test-browser-found-files.js`, `node scripts/test-download-native.js` | yes |

---

### Phase 4 — Web browser

**Entry:** Phase 3 exit. **Exit:** `expo-web-browser` is served by Android Custom Tabs (`androidx.browser`); the sign-in flow opens and returns.
**Owns:** `modules/maglev-engine/src/platform/webbrowser.ts`, `components/assistant/provider/useProviderSetup.tsx:9,42-44`.

| ID | Title | Files owned | Depends on | Verification | Parallel |
|---|---|---|---|---|---|
| P4.1 | Custom Tabs backend (`CustomTabsIntent`, warmup, result via `ActivityResultContracts`) | Kotlin `platform/webbrowser/WebBrowser.kt`; TS `platform/webbrowser.ts` | P0.4 | JUnit `WebBrowserIntentTest`; add `androidx.browser:browser` to `modules/maglev-engine/android/build.gradle` | yes |
| P4.2 | Rewire provider sign-in to the facade | `components/assistant/provider/useProviderSetup.tsx` | P4.1 | `node scripts/test-assistant-provider.js`, `node scripts/test-assistant-providersave.js` | yes |

> `expo-linking` has no direct import; its role (deep links) moves with `expo-router` to Phase 6, and `Linking.openURL/openSettings/sendIntent` in screens are already React Native and stay.

---

### Phase 5 — Background tasks

**Entry:** Phase 4 exit. **Exit:** `expo-background-task` + `expo-task-manager` are served by WorkManager; the watch check runs as a periodic worker at the shortest active interval and stops when nothing is watched.
**Owns:** `modules/maglev-engine/src/platform/work.ts`, `utils/watch/task.ts`, and a new Kotlin worker under `com/maglev/engine/platform/work/`.

| ID | Title | Files owned | Depends on | Verification | Parallel |
|---|---|---|---|---|---|
| P5.1 | WorkManager periodic job with a JS callback bridge (headless run) | Kotlin `platform/work/WatchWorker.kt`; TS `platform/work.ts` | P0.4, P2.2 | JUnit `WatchWorkerTest`; `node scripts/test-watch.js` | no (needs the kv store) |
| P5.2 | Rewire the watch task definition and registration | `utils/watch/task.ts`, `index.ts` (task side-effect import) | P5.1 | `node scripts/test-watch.js`; CI APK build proving the headless path | no |
| P5.3 | Declare the worker in the manifest and remove the Expo task bootstrap | `modules/maglev-engine/android/src/main/AndroidManifest.xml`, `index.ts` | P5.2 | `node scripts/test-manifest-permissions.js`; CI APK build | no |

---

### Phase 6 — expo-router / navigation (largest phase)

**Entry:** Phase 5 exit; `P6.0` decision recorded. **Exit:** the Android Navigation component owns the graph, deep links, guards, back stack and tab shell; every `expo-router` import is gone; the 60 routes render inside their destinations.
**Owns:** `app/**`, `components/**` (router imports only), `context/EngineContext.tsx`, `utils/{assistant,assistantApp,browser,browserUrl,debug}`, `index.ts`, `modules/maglev-engine/src/platform/nav.ts`, `com/maglev/engine/platform/navigation/**`.

| ID | Title | Files owned | Depends on | Verification | Parallel |
|---|---|---|---|---|---|
| P6.0 | ADR + route graph design: file-based routes → `NavGraph` (Kotlin DSL), guards, anchor, tabs (covered by P0.0; here only the final choice is applied) | `handbook/designs/expo-to-kotlin-port.md` | P0.0 | `npm run models` | no |
| P6.1 | Route registry: every file route → destination ID, argument schema, and the `Href` shape it replaces | Kotlin `platform/navigation/RouteRegistry.kt`; TS `platform/nav.ts` (types only) | P6.0 | JUnit `RouteRegistryTest` (asserts a destination for each of the 60 route files) | no |
| P6.2 | Params bridge: `useLocalSearchParams` / `useGlobalSearchParams` over `SavedStateHandle`/intent extras | Kotlin `platform/navigation/Params.kt`; TS `platform/nav.ts` | P6.1 | JUnit `ParamsTest`; `node scripts/test-router-hook.js` | yes (after P6.1) |
| P6.3 | Router bridge: `useRouter`/`router.{push,replace,back,dismissTo,setParams,canGoBack,navigate}` | Kotlin `platform/navigation/Router.kt`; TS `platform/nav.ts` | P6.1 | JUnit `RouterTest`; `node scripts/test-route-guards.js` | yes (after P6.1) |
| P6.4 | Focus hooks: `useFocusEffect`, `useIsFocused`, `usePathname`, `useSegments`, `useRootNavigationState` | Kotlin `platform/navigation/Focus.kt`; TS `platform/nav.ts` | P6.1 | JUnit `FocusTest`; `node scripts/test-route-guards.js` | yes (after P6.1) |
| P6.5 | Stack + guards: `Stack`, `Stack.Screen`, `Stack.Protected`, `Redirect`, `unstable_settings.anchor` | Kotlin `platform/navigation/StackGraph.kt`; TS `platform/nav.ts`; edit `app/_layout.tsx` | P6.2, P6.3, P6.4 | JUnit `StackGraphTest`; `node scripts/test-route-guards.js` | no |
| P6.6 | Tabs shell + custom tab button (`BottomTabBarButtonProps`, `Tabs.Screen`, href null) | Kotlin `platform/navigation/TabsGraph.kt`; TS `platform/nav.ts`; edit `app/(tabs)/_layout.tsx` | P6.5 | JUnit `TabsGraphTest`; `node scripts/test-tab-prefs.js`, `node scripts/test-tab-swipe.js` | no |
| P6.7 | Deep links and native intent: `app/+native-intent.tsx` (`redirectSystemPath`), share handoff, initial URL | Kotlin `platform/navigation/DeepLinks.kt`; TS `platform/nav.ts`; edit `app/+native-intent.tsx`, `components/ShareHandoff.tsx`, `components/HighlightSheet.tsx` | P6.5 | JUnit `DeepLinksTest`; `node scripts/test-share-tabs.js`, `node scripts/test-share-mobile.js`, `node scripts/test-link-refused.js` | yes (after P6.5) |
| P6.8 | Back handling + predictive back + AndroidManifest `android:enableOnBackInvokedCallback` | Kotlin `platform/navigation/Back.kt`; edit `modules/maglev-engine/android/src/main/AndroidManifest.xml` | P6.5 | JUnit `BackTest`; `node scripts/test-back-to-transfers.js` | yes (after P6.5) |
| P6.9 | Entry point: replace `expo-router/entry` with the app registry + activity launch | `index.ts`, `modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/MainActivity.kt` | P6.5 | CI APK build; smoke install | no |
| P6.10–P6.16 | Screen migration batches (below) | listed per batch | P6.5, P6.6 | per-screen existing tests + `npx tsc --noEmit` | within a batch yes; batches sequential by directory |
| P6.10 | Batch: root + tabs screens | `app/_layout.tsx` (final), `app/(tabs)/{_layout,index,search,feeds,assistant,settings}.tsx` | P6.5, P6.6 | `node scripts/test-route-guards.js`, `node scripts/test-tab-prefs.js` | no |
| P6.11 | Batch: add/selection flows | `app/{add-torrent,add-download,add-links,download-options,choose-videos,free-space,stats,engine-error,onboarding}.tsx` | P6.10 | `node scripts/test-add-flow.js`, `node scripts/test-onboarding-layout.js` | no |
| P6.12 | Batch: detail screens | `app/torrent/[id].tsx`, `app/download/[id].tsx`, `app/debrid/[id].tsx` | P6.10 | `node scripts/test-transfers-ui.js`, `node scripts/test-done-actions.js` | no |
| P6.13 | Batch: browser screens | `app/{browser,browser-history,browser-bookmarks}.tsx` | P6.10 | `node scripts/test-browser-contract.js`, `node scripts/test-browser-ui.js` | no |
| P6.14 | Batch: settings screens A–M | `app/settings/{about,assistant,backup,browser,browser-ad-sites,browser-blocked-popups,browser-blocked-popups-site,browser-blocking,browser-blocklists,browser-general,browser-more,browser-popup-sites,browser-privacy,browser-site-list,browser-site-rules,browser-start,debrid,downloads,feeds,interface,licenses}.tsx` | P6.10 | `node scripts/test-settings-groups.js`, `node scripts/test-settings-search.js` | yes (disjoint files; split among agents by file) |
| P6.15 | Batch: settings screens N–Z | `app/settings/{network,network-advanced,notifications,opensubtitles,power,scheduling,search-providers,speed,storage,subtitle-languages,subtitle-sources,subtitles,tips,updates,video-sites,video-sites-sign-in,watch,whats-new}.tsx` | P6.10 | as P6.14 | yes |
| P6.16 | Batch: shared components and utils with router imports | `components/{TransferCard,ErrorScreen,HighlightSheet,ShareHandoff}.tsx`, `components/assistant/AssistantChatView.tsx`, `components/browser/StartPage.tsx`, `components/debrid/useDebridActions.ts`, `components/debug/{DebugActionHost,UiTraceHost}.tsx`, `components/detail/useTorrentDetail.ts`, `components/settings/{AboutCarousel,NetworkRestartBanner,SettingsParts,SettingsSearch,SignInSiteSheet}.tsx`, `components/subtitles/{MultiSubtitleSheet,SubtitleSheet,SubtitlesRow}.tsx`, `components/transfers/{BlockBanner,BoostStrip,DownloadCard,FinishFlip,useDownloadActions,VideoWorkBanners,WhyHeld}.tsx`, `components/videoSites/SignInBlock.tsx`, `context/EngineContext.tsx`, `utils/assistant/chatView.ts`, `utils/assistant/runtime.ts`, `utils/assistantApp/useAssistantChat.ts`, `utils/browser/openBrowser.ts`, `utils/browserUrl.ts`, `utils/debug/debugActions.ts` | P6.10 | `npx tsc --noEmit`; `node scripts/test-router-hook.js`, `node scripts/test-route-guards.js` | yes (split by file) |

> Migration order note: `P6.16` files are imported by many of the `P6.10–P6.15` screens. To avoid a broken intermediate tree, land `P6.2–P6.4` (the hooks) first so both `expo-router` and the façade can coexist, then migrate consumers, and delete the `expo-router` import only when its file is migrated. `scripts/test-expo-inventory.js` (P0.5) tracks the remaining count.

---

### Phase 7 — Remove Expo dependencies and config plugins

**Entry:** Phases 1–6 exit; `scripts/test-expo-inventory.js` reports zero non-allow-listed imports. **Exit:** no `expo*` package in `package.json`, no Expo config plugin, and the Android build is produced by plain Gradle from a committed `android/` tree; CI builds green.
**Owns:** `package.json`, `package-lock.json`, `app.json`, `metro.config.js`, `tsconfig.json`, `eas.json`, `index.ts`, `plugins/**`, `scripts/{rehearsal-retarget,test-window-background}.js`, `.github/workflows/*`, `modules/maglev-engine/android/build.gradle`.

| ID | Title | Files owned | Depends on | Verification | Parallel |
|---|---|---|---|---|---|
| P7.1 | Replace the `maglev-engine` Expo module with a plain React Native native module (drop `expo-modules-core`) | `modules/maglev-engine/android/build.gradle`, `modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt`, `modules/maglev-engine/src/{MaglevNativeBridge,MaglevTrustedShare,MaglevQuickShare,MaglevBrowser,MaglevCookies}.ts(x)`, `modules/maglev-engine/src/platform/index.ts` | P6.16 | CI APK build; `npm run check:bridge` | no |
| P7.2 | Port `withShareIntents.js` to manifest entries | `plugins/withShareIntents.js`, `modules/maglev-engine/android/src/main/AndroidManifest.xml` | P7.1 | `node scripts/test-share-bulk.js`, `node scripts/test-share-mobile.js`, `node scripts/test-manifest-permissions.js` | yes |
| P7.3 | Port `withAppIcons.js` | `plugins/withAppIcons.js`, `android/app/src/main/res/**` | P7.1 | `node scripts/test-app-icons.js` | yes |
| P7.4 | Port `withWindowBackground.js` | `plugins/withWindowBackground.js`, `android/app/src/main/res/values/{colors,styles}.xml` | P7.1 | `node scripts/test-window-background.js` | yes |
| P7.5 | Port `withBackupRules.js` | `plugins/withBackupRules.js`, `android/app/src/main/res/xml/backup_rules.xml`, manifest | P7.1 | `node scripts/test-manifest-permissions.js` | yes |
| P7.6 | Port `withCleartextLan.js` | `plugins/withCleartextLan.js`, `android/app/src/main/res/xml/network_security_config.xml` | P7.1 | `node scripts/test-network-change.js` | yes |
| P7.7 | Port `withReleaseSigning.js` | `plugins/withReleaseSigning.js`, `android/app/build.gradle` | P7.1 | CI `check-signing-key.yml` | yes |
| P7.8 | Port `withPrBuild.js` | `plugins/withPrBuild.js`, `android/app/build.gradle`, manifest | P7.1 | CI PR APK build | yes |
| P7.9 | Port `withAbiSplits.js` + `withSizeReduction.js` | `plugins/withAbiSplits.js`, `plugins/withSizeReduction.js`, `android/app/build.gradle`, `android/gradle.properties` | P7.1 | `node scripts/test-abi-splits.js`, `node scripts/test-plugins.js`, `node scripts/test-bundle-slim.js` | yes |
| P7.10 | Port `withSelfUpdate.js` | `plugins/withSelfUpdate.js`, manifest | P7.1 | `node scripts/test-update-native.js` | yes |
| P7.11 | Replace the Expo bundler config with plain Metro + Babel, and `tsconfig` base | `metro.config.js`, `babel.config.js`, `tsconfig.json`, `index.ts` | P7.1 | `npx tsc --noEmit`; CI APK build | no |
| P7.12 | Delete `app.json`, `eas.json`; move the remaining manifest facts into `android/` | `app.json`, `eas.json`, `android/app/src/main/AndroidManifest.xml` | P7.2–P7.11 | `node scripts/test-manifest-permissions.js` | no |
| P7.13 | Remove every `expo*` dependency and the `@expo-google-fonts/*` packages; regenerate the licence list | `package.json`, `package-lock.json`, `constants/licenses.generated.ts` | P7.12 | `npm install`; `node scripts/test-about-extras.js`; `npm run check` | no |
| P7.14 | Update CI to build with Gradle only; delete the Expo prebuild step | `.github/workflows/{ci,release-apk,pull-release,check-signing-key}.yml` | P7.13 | CI run on the branch | no |

---

## 5. Blockers and what cannot be verified locally

1. **Gradle/Rust are not installed locally** (AGENTS.md §4 rule 4). Every Kotlin task is proven only in CI. Local agents must run `npx tsc --noEmit` and the relevant `node scripts/test-*.js` and stop there.
2. **No emulator contract tests locally.** Clipboard, SAF picker, Custom Tabs, WorkManager and Navigation are JVM-testable only at the pure-logic layer (Robolectric where the module allows it); the end-to-end behaviour is a CI APK plus a device pass (`scripts/device/test-share-handoffs.sh` for hand-offs).
3. **`expo-modules-core` removal is the structural blocker** (P0.4 → P7.1). Until the RN native-module host is decided, every phase can be built behind the façade but the final deletion cannot land.
4. **`expo-router` → Navigation component is an architecture decision** (P0.0/P6.0). Without it, Phase 6 cannot be split into non-overlapping tasks.
5. **LangSmith is not used by this repository** (no LangChain/LangSmith dependency in `package.json`); the eval harness is `scripts/eval-assistant/run.js` (`npm run eval:assistant`). That is the closest check to a "LangSmith check" and is listed in §6 where assistant behaviour changes.
6. **`expo-linking` and `expo-asset`** have no direct import today; they are removed as transitive packages (P7.13), not ported. This is verified by `scripts/test-expo-inventory.js`.
7. **`@expo-google-fonts/*` licence lines** in `constants/licenses.generated.ts` must be regenerated, not hand-edited (P7.13).

---

## 6. Verification matrix

| Phase | JUnit | JS checks | CI |
|---|---|---|---|
| 0 | `MaglevPlatformModuleTest` | `npx tsc --noEmit`, `npm run check:bridge`, `node scripts/test-expo-inventory.js`, `npm run models` | APK build |
| 1 | `ClipboardTest`, `HapticsTest`, `StatusBarTest`, `NavBarTest`, `AppConstantsTest`, `CryptoTest`, `SecureStoreTest`, `SplashTest` | `test-haptics`, `test-copy-voice`, `test-font-style`, `test-engine-context`, `test-window-background`, `test-version`, `test-about-extras` | APK build |
| 2 | `SqliteTest`, `KvStoreTest`, `FileSystemTest`, `DocumentPickerContractTest`, `SafBackupTest` | `test-stats`, `test-browser-history`, `test-follow`, `test-backup`, `test-play-storage`, `test-settings-coverage` | APK build |
| 3 | `StreamingFetchTest` | `test-assistant-sse`, `test-stream-contract`, `test-assistant-chat` | APK build; `npm run eval:assistant` |
| 4 | `WebBrowserIntentTest` | `test-assistant-provider`, `test-assistant-providersave` | APK build |
| 5 | `WatchWorkerTest` | `test-watch`, `test-manifest-permissions` | APK build + device watch pass |
| 6 | `RouteRegistryTest`, `ParamsTest`, `RouterTest`, `FocusTest`, `StackGraphTest`, `TabsGraphTest`, `DeepLinksTest`, `BackTest` | `test-route-guards`, `test-router-hook`, `test-tab-prefs`, `test-share-tabs`, `test-browser-contract`, `npx tsc --noEmit` | APK install smoke; `scripts/device/test-share-handoffs.sh` |
| 7 | existing suite unchanged | `npm run check`, `test-plugins`, `test-abi-splits`, `test-window-background`, `test-app-icons` | `ci.yml`, `release-apk.yml`, `check-signing-key.yml` |

**Definition of done for the whole port:** `npm run check` green, `npx tsc --noEmit` clean, `npm run models` passing, all Kotlin JUnit suites green in CI, an APK built and installed, and `node scripts/test-expo-inventory.js` reporting zero remaining Expo imports and zero `expo*` entries in `package.json`.

---

## 7. Dependency graph (summary)

```
P0 ─► P1 (parallel leaves) ─► P2 (sqlite before kv) ─► P3 (fetch) ─► P4 (web browser)
                                                                  └► P5 (work; needs P2.2)
P5 ─► P6 (needs P0.0; biggest) ─► P7 (needs P6.16 + P0.4)
```

Critical path: `P0.0 → P0.4 → P2.1 → P2.2 → P5.1 → P6.5 → P6.16 → P7.1 → P7.13 → P7.14`.

Parallel-safe work at any time: Phase 1 leaves (P1.1–P1.9) once P0.4 lands; Phase 2 leaves once P2.1 lands; Phase 6 settings batches (P6.14/P6.15) and component batch (P6.16) once P6.10 lands, split by disjoint file.

## 8. Size after the port (measured)

The gain is real but modest, measured against the dev APK of 1.5-dev.2123 (arm64 46.8 MB): about **1.64–1.77 MB per ABI** (central ~1.69) and about **5.9–6.0 MB for the universal APK**. It comes from the Expo `.so` files (1.48 MB compressed on arm64), a small dex share (0.12–0.25 MB estimated) and the Hermes bytecode (0.04 MB). The JS bundle is only 0.47% Expo.

What stays dominates: the Rust core (12.6 MB), the browser JS engine (12.2 MB), React Native (9.1 MB), Hermes (2.7 MB), worklets/reanimated (3.0 MB), Android libraries (10.1 MB dex) and resources (6.4 MB). To prove the delta in CI, build with and without this branch and compare `app-<abi>-release.apk` at the same `MAGLEV_ABIS`; PR APKs need the `apk-debug-off` label so `MAGLEV_DEBUG_LEVEL` matches.
