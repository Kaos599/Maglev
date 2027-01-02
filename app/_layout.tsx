import { syncPeriodic } from '../utils/backup/periodic';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Stack, SplashScreen, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SettingsProvider, useSettings } from '../context/SettingsContext';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { EngineProvider, useEngineStatus } from '../context/EngineContext';
import NavigationBarSync from '../components/NavigationBarSync';
import NavigationBarBackdrop from '../components/NavigationBarBackdrop';
import { NoticeHost } from '../components/ui/NoticeHost';
import { HighlightSheet } from '../components/HighlightSheet';
import { ShareHandoff } from '../components/ShareHandoff';
import { AfterFirstPaint, lazyHost } from '../components/AfterFirstPaint';
import { syncScheduleToNative } from '../utils/prefs/schedule';
import { syncFeedAutomationToNative } from '../utils/prefs/feedAutomation';
import { endPrivateSiteChoices, forgetLegacyPrivateHosts } from '../utils/browser/privateSession';
import { afterFirstFrame } from '../utils/afterFirstFrame';
import { installGlobalHandler, setCurrentRoute } from '../utils/crashLog';
import { watchRollup } from '../utils/stats';
import { syncTrackers } from '../utils/trackers';
import { syncWatchTask } from '../utils/watch/task';
import { useVideoSiteRefresh } from '../components/transfers/useVideoSiteRefresh';
import { useSubtitleRequests } from '../components/subtitles/useSubtitleRequests';
import { UiTraceHost } from '../components/debug/UiTraceHost';
import { DebugActionHost } from '../components/debug/DebugActionHost';
import { EmptyBlock, Screen } from '../components/ui';
import { empty, RESTART_MAGLEV } from '../constants/copy';
import { restartStalledStart } from '../modules/maglev-engine/src/MaglevBrowser';
import EngineErrorScreen from './engine-error';
import { AllFilesGate } from '../components/onboarding/AllFilesPage';
import { useAllFilesAccess } from '../utils/allFilesAccess';
import { UPDATES_ROUTE, opensWithoutAccess } from '../utils/accessRules';

// Load reminder sync after the first frame. ShareHandoff listens for direct URLs while the engine
// starts. HighlightSheet mounts first so it can observe a stored link being taken.
const UnfinishedBatch = lazyHost(() => import('../components/browser/UnfinishedBatch'), 'UnfinishedBatch');
const NewsSync = lazyHost(() => import('../components/NewsSync'), 'NewsSync');

// Record uncaught JS errors on this phone, then let React Native handle them as before.
installGlobalHandler();

/** A route crash anywhere keeps the tab bar only if the tab has its own boundary; this one is the last resort. */
export { ErrorBoundary } from '../components/ErrorScreen';

/**
 * A cold deep link (share, notification, maglev://) starts the stack at the link's screen. `anchor` puts the
 * tab shell underneath it, so Back lands on Transfers with the tab bar instead of leaving the app.
 * (expo-router build/layoutAnchor.js: `unstable_settings.anchor`; `initialRouteName` is the deprecated name.)
 */
export const unstable_settings = { anchor: '(tabs)' };

SplashScreen.preventAutoHideAsync().catch(() => {});

/** Reveal a waiting screen when startup outlasts the splash. */
const ENGINE_RESOLVE_TIMEOUT_MS = 15000;

/**
 * When a start counts as stuck and a restart is offered. Loading a long list on a slow phone can outlast the splash by
 * a lot and still finish, so this is well past that. The start is never given up on: a late one still opens the app.
 */
const ENGINE_STUCK_MS = 60000;

/**
 * Screens a launch link can open that call the engine as soon as they mount (a shared magnet or
 * .torrent, a shared web link, a notification's torrent, the Quick card's or the queue notification's choose-videos). Launched straight into one of these, the
 * route stays in the navigator while its screen waits for the engine. This also applies to links
 * that arrive while Transfers is showing the saved list.
 */
const ENGINE_FIRST_ROUTE = /^\/(add-torrent|add-links|add-download|download-options|choose-videos|torrent\/|download\/)/;

/** Runs the subtitle requests. Renders nothing; does no work while there are none. */
function SubtitleRequestRunner() {
  useSubtitleRequests();
  return null;
}

/** Renders nothing. Keeps its own telemetry subscription so the navigator doesn't re-render on every tick. */
function VideoSiteRefresher() {
  useVideoSiteRefresh();
  return null;
}

/**
 * Follows the open page. It draws on every page that opens, so nothing else is drawn here: the navigator and the hosts
 * around it only hear about the page while the downloader starts, when it decides what the first screen may show.
 */
function AppNavigation() {
  const pathname = usePathname();
  useEffect(() => setCurrentRoute(pathname ?? ''), [pathname]);
  const starting = useEngineStatus().engineStatus.kind === 'starting';
  // Android's own answer, read before the first frame and on every return to the front.
  const access = useAllFilesAccess() !== 'off' ? 'open' : opensWithoutAccess(pathname) ? 'thisPage' : 'ask';
  return <AppScreens engineFirst={starting && ENGINE_FIRST_ROUTE.test(pathname ?? '')} access={access} />;
}

/**
 * [engineFirst] is true while the downloader starts under a page that needs it as soon as it opens. [access] is `ask`
 * while Android's access to all files is off, and `thisPage` when the open page is the one that works without it.
 */
const AppScreens = React.memo(function AppScreens({ engineFirst, access }: { engineFirst: boolean; access: 'open' | 'ask' | 'thisPage' }) {
  const { colors, dark } = useTheme();
  const screenOptions = useMemo(
    () => ({
      headerShown: false,
      contentStyle: { backgroundColor: colors.bg },
      // Android duration is fixed by the animation XML (animationDuration is iOS-only in react-native-screens 4.30).
      // 'ios_from_right' is directional and uses config_shortAnimTime (~200 ms); 'slide_from_right' uses config_mediumAnimTime (~400 ms).
      animation: 'ios_from_right' as const,
      gestureEnabled: true,
    }),
    [colors.bg],
  );
  const { settings } = useSettings();
  const { engineStatus, hasCachedList } = useEngineStatus();
  const [timedOut, setTimedOut] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [restartFailed, setRestartFailed] = useState(false);

  // The bridge reports 'starting' until init settles to 'ready' or 'unavailable'.
  const starting = engineStatus.kind === 'starting';
  // UI spec S10.3: an onboarded user with a saved list (even an empty one) sees it at once while the
  // engine starts; EngineProvider starts the engine right after that first frame.
  const cachedBoot = starting && settings.onboarded && hasCachedList;
  const cachedRouteVisible = cachedBoot && !engineFirst;
  const unavailable = engineStatus.kind === 'unavailable';
  const onboarding = !settings.onboarded;
  const main = settings.onboarded;
  // Maglev does not go ahead without the access. Setup asks on a page of its own (app/onboarding.tsx).
  const locked = main && access !== 'open' && !unavailable;
  const asking = locked && access === 'ask';
  const open = main && access === 'open';
  const resolved = !starting || timedOut || cachedRouteVisible || asking;

  useEffect(() => {
    if (!starting) {
      setTimedOut(false);
      setStuck(false);
      setRestartFailed(false);
      return;
    }
    const wait = setTimeout(() => setTimedOut(true), ENGINE_RESOLVE_TIMEOUT_MS);
    const long = setTimeout(() => setStuck(true), ENGINE_STUCK_MS);
    return () => {
      clearTimeout(wait);
      clearTimeout(long);
    };
  }, [starting]);

  // A start that never answers holds the engine's lock, so asking it to start again would only wait behind it. A new
  // process is the one way out. It comes back here only when Android refused the restart.
  const restartStuck = useCallback(async () => {
    if (!(await restartStalledStart())) setRestartFailed(true);
  }, []);
  // The saved list stays up during a stuck start, so the restart is offered over it.
  const stuckStart = stuck && cachedRouteVisible ? { failed: restartFailed, onRestart: restartStuck } : undefined;

  useEffect(() => {
    if (resolved) SplashScreen.hideAsync().catch(() => {});
  }, [resolved]);

  // H4 cold start: open history, then wipe or prune. Never blocks render; the History screen waits on it itself
  // (initHistory is idempotent), so it can wait for the first frame and load its code then.
  useEffect(
    () =>
      afterFirstFrame(() => {
        const { initHistory } = require('../utils/history') as typeof import('../utils/history');
        initHistory().catch(() => {});
      }),
    [],
  );
  useEffect(() => {
    forgetLegacyPrivateHosts();
    // Site choices from that session go back as they were too.
    endPrivateSiteChoices();
  }, []);

  // Stats rollup: once when the app comes back and the local month has changed since the last one.
  useEffect(() => watchRollup(), []);

  // Push the saved schedule and feed rules to Kotlin once the engine is up.
  const engineReady = engineStatus.kind === 'ready';
  const showTransferHosts = main && (cachedBoot || engineReady);
  useEffect(() => {
    if (!engineReady) return;
    void syncTrackers().catch(() => {});
    void syncScheduleToNative();
    void syncFeedAutomationToNative();
    void syncWatchTask();
    void syncPeriodic().catch(() => {});
  }, [engineReady]);

  // In-app updates: the daily check when the app becomes active, and the download and install triggers.
  useEffect(() => {
    if (!engineReady) return;
    let stop: (() => void) | undefined;
    // Loaded here, after the frame, so the updater's code is not evaluated on the way to the first paint.
    const cancel = afterFirstFrame(() => {
      const { startUpdates } = require('../utils/update') as typeof import('../utils/update');
      stop = startUpdates();
    });
    return () => {
      cancel();
      stop?.();
    };
  }, [engineReady]);

  // Gate the scene instead of removing its route. Expo keeps the original parameters and Back stack,
  // including a one-shot share that already moved from the native store into navigation.
  const renderScene = useCallback(({ route, children }: { route: { name: string }; children: React.ReactNode }) => {
    if (unavailable) return <EngineErrorScreen />;
    // The route stays in the navigator with what it was opened with, and draws once the access is there.
    if (locked && route.name !== UPDATES_ROUTE) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
    if (starting && (!cachedBoot || ENGINE_FIRST_ROUTE.test(`/${route.name}`))) {
      if (!timedOut) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
      return (
        <Screen edges={['top', 'bottom', 'left', 'right']} testID={stuck ? 'engine-stuck' : 'engine-starting'}>
          <View style={{ flex: 1, justifyContent: 'center' }} accessibilityLiveRegion="polite">
            {stuck ? (
              <EmptyBlock
                icon="clock"
                title={empty.engineStuck.title}
                body={restartFailed ? empty.engineStuck.restartFailed : empty.engineStuck.body}
                primary={{ label: RESTART_MAGLEV, onPress: restartStuck }}
              />
            ) : (
              <EmptyBlock icon="clock" title={empty.engineStarting.title} body={empty.engineStarting.body} />
            )}
          </View>
        </Screen>
      );
    }
    return <>{children}</>;
  }, [cachedBoot, colors.bg, locked, restartFailed, restartStuck, starting, stuck, timedOut, unavailable]);

  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <NavigationBarSync />
      <UiTraceHost />
      <DebugActionHost />
      <Stack screenOptions={screenOptions} screenLayout={renderScene}>
        <Stack.Protected guard={unavailable}>
          <Stack.Screen name="engine-error" options={{ gestureEnabled: false, animation: 'none' }} />
        </Stack.Protected>
        <Stack.Protected guard={onboarding}>
          <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        </Stack.Protected>
        <Stack.Protected guard={main}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="add-torrent"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="torrent/[id]"
            options={{
              animation: 'ios_from_right',
              gestureEnabled: true,
              headerShown: false,
            }}
          />
          {/* The page of a link download, registered like the torrent page. */}
          <Stack.Screen
            name="download/[id]"
            options={{
              animation: 'ios_from_right',
              gestureEnabled: true,
              headerShown: false,
            }}
          />
          {/* The page of a torrent sent to a debrid service. */}
          <Stack.Screen
            name="debrid/[id]"
            options={{
              animation: 'ios_from_right',
              gestureEnabled: true,
              headerShown: false,
            }}
          />
          {/*
            Every other route is declared here too, with the Stack defaults. A route left out of every
            guard is never guarded, and expo-router sends a blocked launch to the first unguarded route
            in file order (not this order): on a fresh install that opened the browser instead of
            onboarding (0.12). scripts/test-route-guards.js keeps every route inside a guard.
          */}
          <Stack.Screen name="add-download" />
          <Stack.Screen name="add-links" />
          <Stack.Screen name="choose-videos" />
          <Stack.Screen name="download-options" />
          <Stack.Screen name="browser" />
          <Stack.Screen name="browser-history" />
          <Stack.Screen name="browser-bookmarks" />
          <Stack.Screen name="free-space" />
          <Stack.Screen name="settings/about" />
          <Stack.Screen name="settings/assistant" />
          <Stack.Screen name="settings/backup" />
          <Stack.Screen name="settings/browser" />
          <Stack.Screen name="settings/browser-ad-sites" />
          <Stack.Screen name="settings/browser-blocked-popups" />
          <Stack.Screen name="settings/browser-blocked-popups-site" />
          <Stack.Screen name="settings/browser-blocking" />
          <Stack.Screen name="settings/browser-blocklists" />
          <Stack.Screen name="settings/browser-general" />
          <Stack.Screen name="settings/browser-more" />
          <Stack.Screen name="settings/browser-popup-sites" />
          <Stack.Screen name="settings/browser-privacy" />
          <Stack.Screen name="settings/browser-site-list" />
          <Stack.Screen name="settings/browser-site-rules" />
          <Stack.Screen name="settings/browser-start" />
          <Stack.Screen name="settings/debrid" />
          <Stack.Screen name="settings/downloads" />
          <Stack.Screen name="settings/default-trackers" />
          <Stack.Screen name="settings/feeds" />
          <Stack.Screen name="settings/interface" />
          <Stack.Screen name="settings/language" />
          <Stack.Screen name="settings/licenses" />
          <Stack.Screen name="settings/network" />
          <Stack.Screen name="settings/network-advanced" />
          <Stack.Screen name="settings/notifications" />
          <Stack.Screen name="settings/opensubtitles" />
          <Stack.Screen name="settings/passwords" />
          <Stack.Screen name="settings/passwords-add" />
          <Stack.Screen name="settings/passwords-entry" />
          <Stack.Screen name="settings/passwords-import" />
          <Stack.Screen name="settings/passwords-never" />
          <Stack.Screen name="settings/passwords-saved" />
          <Stack.Screen name="settings/power" />
          <Stack.Screen name="settings/saved-folders" />
          <Stack.Screen name="settings/scheduling" />
          <Stack.Screen name="settings/search-providers" />
          <Stack.Screen name="settings/speed" />
          <Stack.Screen name="settings/storage" />
          <Stack.Screen name="settings/subtitle-languages" />
          <Stack.Screen name="settings/subtitle-sources" />
          <Stack.Screen name="settings/subtitles" />
          <Stack.Screen name="settings/tips" />
          <Stack.Screen name="settings/updates" />
          <Stack.Screen name="settings/video-sites" />
          <Stack.Screen name="settings/video-sites-sign-in" />
          <Stack.Screen name="settings/whats-new" />
          <Stack.Screen name="settings/watch" />
          <Stack.Screen name="stats" />
        </Stack.Protected>
      </Stack>
      {asking ? <AllFilesGate /> : null}
      <NavigationBarBackdrop />
      {showTransferHosts && open ? <NoticeHost stuckStart={stuckStart} /> : null}
      {showTransferHosts ? <VideoSiteRefresher /> : null}
      {showTransferHosts ? <SubtitleRequestRunner /> : null}
      {open && engineReady ? <AfterFirstPaint><UnfinishedBatch /></AfterFirstPaint> : null}
      {main ? (
        <AfterFirstPaint>
          {showTransferHosts ? <NewsSync /> : null}
        </AfterFirstPaint>
      ) : null}
      {open ? <HighlightSheet /> : null}
      {/* After HighlightSheet: its effect must be listening before a waiting link is taken. */}
      {open ? <ShareHandoff /> : null}
    </>
  );
});

export default function RootLayout() {
  // Fonts are embedded at build time (expo-font config plugin in app.json), so there is nothing to wait for here.
  // AppNavigation hides the native splash once the engine resolves.
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SettingsProvider>
          <ThemeProvider>
            <EngineProvider>
              <AppNavigation />
            </EngineProvider>
          </ThemeProvider>
        </SettingsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
