# Testing the Compose port

How the Compose layer is proved, layer by layer. The project-wide rules are in
[testing.md](../testing.md); this page is the UI port's own contract.

| Layer | Command | Needs | Proves |
|---|---|---|---|
| Pure Kotlin (JVM) | `node scripts/test-compose-navigation-jvm.js` | a Kotlin compiler and JUnit 4 | `NavigationState`, `RouteMatcher`, `DeepLink`, `Tabs`, `ComposeNavigator`: back on a tab root, tab switch, route params, retained entries, deep-link entry, guard refusal |
| Pure Kotlin (JVM) | `node scripts/test-compose-transfers-jvm.js` | a Kotlin compiler, JUnit 4 and android.jar | The Transfers home's filters, counts, sorting, merged list, not-started group, empty states, status lines, actions and the byte/speed/ETA formatters |
| Gradle unit tests (CI) | `./gradlew :maglev-engine:testDebugUnitTest` | a generated `android/` tree | the same JUnit classes inside the build CI runs |
| Compose UI (androidTest) | `./gradlew :maglev-engine:connectedDebugAndroidTest` | a device or emulator, Compose test artifacts | the rendered layer: host visibility, tab bar selection, screen keying, params per entry, focus after back |
| Emulator contract | this page | the matrix below | the same on real Android, across the API levels the app supports |

## The JVM suite

`scripts/test-compose-navigation-jvm.js` (in `npm test`, area `ui`) compiles the pure navigation
files and their JUnit classes and runs each class through JUnit, with no Gradle and no Android SDK.
It finds a compiler in this order: `$KOTLINC`, `kotlinc` on `PATH`, then the Kotlin compiler jars in
a Gradle cache (the version the app builds with). JUnit comes from the same cache. When neither
exists it prints `SKIP` and exits 0: CI still runs the suite through `testDebugUnitTest`.

```
node scripts/test-compose-navigation-jvm.js
node scripts/test-compose-transfers-jvm.js
node scripts/run-checks.js --area ui --no-models
```

## The Compose UI tests

They live in `modules/maglev-engine/android/src/androidTest/java/com/maglev/engine/`:
`ui/navigation/ComposeNavHostTest.kt` and `platform/navigation/ComposeHostTest.kt`. They need the
Compose test artifacts (`ui-test-junit4`, and `ui-test-manifest` on the debug variant) and a
running device.

```
# from a generated android/ tree, with one device attached
./gradlew :maglev-engine:connectedDebugAndroidTest

# one class while iterating
./gradlew :maglev-engine:connectedDebugAndroidTest \
  -Pandroid.testInstrumentationRunnerArguments.class=com.maglev.engine.ui.navigation.ComposeNavHostTest
```

A device:

```
$ANDROID_HOME/emulator/emulator -avd <avd> -no-window -no-audio -no-snapshot &
adb wait-for-device
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'
```

`<avd>` is any AVD on the API level you are testing (the SDK's `avdmanager list avd` shows them).

## Device matrix

| Android | API | Why |
|---|---|---|
| 16 | 36 | Live Update (the promoted notification while downloading) and the primary Compose UI run |
| 15 | 35 | Edge-to-edge and the modern notification path |
| 14 | 34 | The oldest API the foreground service contract covers (`specialUse` type, no 6-hour cap) |
| 7 | 24 | minSdk: the app starts and draws; the Compose UI tests run here too |

The service and notification rules are only meaningful on API 34+ (service) and API 36 (Live Update).
The navigation and host tests are plain Compose and run on every row.

## What each test proves

| Test | Proves |
|---|---|
| `ComposeHostTest.theHostShowsOnlyWhenTheTopScreenIsCompose` | The Compose view is `VISIBLE` only while the top entry is a registered Compose screen, and `GONE` otherwise; `isShowingCompose` agrees |
| `ComposeHostTest.oneComposeViewSurvivesEveryMove` | Moving between screens reuses one `ComposeView` and never adds a second |
| `ComposeNavHostTest.theTabBarSelectsTheVisibleTab` | The selected tab is the current route, and pressing a tab moves the selection |
| `ComposeNavHostTest.theTabBarHidesOffATabRoot` | The tab bar is drawn only on a tab root |
| `ComposeNavHostTest.theTopEntryOwnsTheScreen` | Only the top entry's screen is composed |
| `ComposeNavHostTest.eachEntryKeepsItsOwnParams` | Two entries of the same destination keep their own params across back |
| `ComposeNavHostTest.routeParamsAndFocusReachTheScreen` | Params, including the `focus` a tip opens with, reach the screen |
| `ComposeNavHostTest.aMissingScreenNamesItsDestination` | An unregistered destination says which one is missing |
| `ComposeNavHostTest.backReturnsToTheScreenAndItTakesFocus` | Back composes the previous screen again and its field can take focus |

## What is unverified here

- The androidTest files above have never been compiled or run in this environment: no Compose
  artifacts and no attached device. Their first real proof is the Gradle run on the emulator.
- `backReturnsToTheScreenAndItTakesFocus` proves the returning screen is a fresh composition that
  can take focus. Restoring the exact TalkBack focus the user left is not implemented.
- Tab order and hidden tabs come from the saved tab prefs on the React Native side; the Compose bar
  draws the list the host passes, so prefs are not tested here.
- The system back gesture is not driven by the tests; they press the app's own Back controls.
