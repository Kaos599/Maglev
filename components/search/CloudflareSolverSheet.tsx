import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';
import { clearCookies, getCookies, useWebViewAvailable } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { Button, ButtonPair, Sheet } from '../ui';
import { noWebView, refusedSourceCopy, sourceCheckCopy } from '../../constants/copy';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { clearanceValue, hostOf, isCheckPageTitle, solveVerdict } from '../../utils/search/challenge';
import { setClearance } from '../../utils/search/clearance';

/** The WebView gives up after this long. */
const SOLVE_TIMEOUT_MS = 60_000;
const MAX_CHECK_PAGES = 4;

// Reports the WebView's own User-Agent. Cloudflare ties cf_clearance to it, so every later request to the host reuses it.
// It also reports the page title and whether a check is on screen, so a finished check is told from a running one.
// Cloudflare translates the title, so a check page is also known by the settings it puts in window._cf_chl_opt, in any
// language. Their cType is the kind of check: a normal page has none, also with Cloudflare's passive script on it.
const READ_PAGE =
  'try{window.ReactNativeWebView.postMessage(JSON.stringify({ua:navigator.userAgent,title:document.title||"",box:!!(document.querySelector("#challenge-running,#challenge-stage,.cf-turnstile")||window._cf_chl_opt&&window._cf_chl_opt.cType)}))}catch(e){}true;';

const log = (msg: string) => {
  if (__DEV__) console.log(`[check] ${msg}`);
};

/**
 * Full-screen check for one source. The user passes the Cloudflare check themselves in a real WebView;
 * nothing here scripts or clicks it. On every page finish the cookie jar is read for the host. A cf_clearance the jar
 * already held when the sheet opened is the one Cloudflare just refused, so the sheet removes it first and closes only
 * on a different one, once the page is no longer the check page. Then it stores {host, userAgent, at} and calls onSolved.
 * Some sites ask only Maglev's own request for a check. Their web page has none, so no clearance ever comes: when the
 * time is up on such a page, the sheet offers the site in the browser.
 */
export function CloudflareSolverSheet({
  visible,
  providerName,
  solverUrl,
  onClose,
  onSolved,
  onOpenSite,
  returnFocusRef,
}: {
  visible: boolean;
  providerName: string;
  solverUrl: string;
  onClose: () => void;
  /** Called after the clearance is stored: re-run that provider's search once. */
  onSolved: () => void;
  /** Close the check and open its page in the browser. */
  onOpenSite: () => void;
  /**
   * Where TalkBack focus goes once the check is gone, read at that moment: the screen's control for it, or what it falls
   * back to when that control left (a Fix line gone once every source passed). Without it, the control pressed to open it.
   */
  returnFocusRef?: React.RefObject<any> | null;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [stopped, setStopped] = useState<'loop' | 'timeout' | null>(null);
  const stoppedSession = useRef<object | null>(null);
  const checkPages = useRef(0);
  const [attempt, setAttempt] = useState(0);
  /** True once the page has loaded and shows no check. */
  const [noCheck, setNoCheck] = useState(false);
  const ua = useRef<string | null>(null);
  const active = useRef<object | null>(null);
  const lastUrl = useRef(solverUrl);
  const before = useRef<string | null>(null);
  const onCheckPage = useRef<boolean | null>(null);
  const [ready, setReady] = useState<object | null>(null);
  // No working WebView on this phone: the check can't be shown, so the sheet says why instead of mounting one.
  const hasWebView = useWebViewAvailable();

  // A queued event or pending read must still belong to this opening and this try.
  const session = useMemo(() => ({}), [visible, attempt, solverUrl, providerName, hasWebView]);
  const close = useCallback(() => {
    if (active.current !== session) return;
    active.current = null;
    onClose();
  }, [onClose, session]);

  const openSite = () => {
    if (active.current !== session) return;
    active.current = null;
    onOpenSite();
  };

  const retry = () => {
    if (active.current !== session) return;
    active.current = null;
    setAttempt((n) => n + 1);
  };

  // Keep the sheet controls active but reject pending page events and reads immediately.
  const stop = useCallback((reason: 'loop' | 'timeout') => {
    if (active.current !== session || stoppedSession.current === session) return;
    stoppedSession.current = session;
    setStopped(reason);
  }, [session]);

  const check = useCallback(
    async (url: string) => {
      if (active.current !== session || stoppedSession.current === session) return;
      const cookies = await getCookies(url);
      if (active.current !== session || stoppedSession.current === session) return;
      const why = solveVerdict(cookies, before.current, onCheckPage.current);
      if (!why) {
        log(`staying open: clearance ${clearanceValue(cookies) ? (clearanceValue(cookies) === before.current ? 'is the old one' : 'found, page still checking') : 'not set yet'}`);
        return;
      }
      if (!ua.current) return; // the message handler retries once the User-Agent arrives
      log(`closing: ${why}`);
      active.current = null;
      setClearance(hostOf(solverUrl), ua.current);
      onSolved();
    },
    [session, solverUrl, onSolved],
  );

  useLayoutEffect(() => {
    if (!visible) return;
    active.current = session;
    // The no-WebView message still needs a working Close button.
    if (!hasWebView) return () => { active.current = null; };
    ua.current = null;
    onCheckPage.current = null;
    lastUrl.current = solverUrl;
    stoppedSession.current = null;
    checkPages.current = 0;
    setStopped(null);
    setNoCheck(false);
    setReady(null);
    let alive = true;
    const current = () => alive && active.current === session && stoppedSession.current !== session;
    void (async () => {
      const initial = await getCookies(solverUrl);
      if (!current()) return;
      before.current = clearanceValue(initial);
      if (before.current) {
        // Whatever clearance is there was refused (the sheet only opens after a new check), so drop it before loading.
        await clearCookies([solverUrl]);
        if (!current()) return;
        const remaining = await getCookies(solverUrl);
        if (!current()) return;
        if (clearanceValue(remaining) === null) before.current = null;
        log('removed an old clearance before loading');
      }
      setReady(session);
    })();
    const t = setTimeout(() => {
      if (current()) {
        log('timed out');
        stop('timeout');
      }
    }, SOLVE_TIMEOUT_MS);
    return () => {
      active.current = null;
      alive = false;
      clearTimeout(t);
    };
  }, [visible, session, solverUrl, hasWebView, stop]);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      if (active.current !== session || stoppedSession.current === session) return;
      try {
        const m = JSON.parse(e.nativeEvent.data);
        if (typeof m?.ua === 'string' && m.ua) {
          ua.current = m.ua;
          onCheckPage.current = Boolean(m.box) || isCheckPageTitle(String(m.title ?? ''));
          checkPages.current = onCheckPage.current ? checkPages.current + 1 : 0;
          if (checkPages.current >= MAX_CHECK_PAGES) {
            stop('loop');
            return;
          }
          setNoCheck(!onCheckPage.current);
          void check(lastUrl.current);
        }
      } catch {
        // Not our message.
      }
    },
    [check, session, stop],
  );

  const stuck = stopped !== null && hasWebView;
  const offerBrowser = stopped === 'loop' || noCheck;
  return (
    <Sheet
      variant="full"
      visible={visible}
      onClose={close}
      title={discoveryCopy.search.cloudflareTitle({ provider: providerName })}
      subtitle={hasWebView && !stuck ? discoveryCopy.search.cloudflareSubtitle : undefined}
      returnFocusRef={returnFocusRef}
      testID="cloudflare-solver-sheet"
      footer={
        <View style={styles.foot}>
          {stuck && offerBrowser ? <Button label={discoveryCopy.search.tryAgain} variant="secondary" fullWidth onPress={retry} /> : null}
          {stuck ? (
            <ButtonPair>
              {offerBrowser ? (
                <Button label={refusedSourceCopy.open(providerName)} fullWidth onPress={openSite} />
              ) : (
                <Button label={discoveryCopy.search.tryAgain} variant="secondary" onPress={retry} />
              )}
              <Button label={discoveryCopy.search.close} variant="secondary" onPress={close} />
            </ButtonPair>
          ) : (
            <Button label={discoveryCopy.search.close} variant={!hasWebView ? 'primary' : 'secondary'} onPress={close} />
          )}
        </View>
      }
    >
      <View style={styles.web}>
        {!hasWebView ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.noWebView}>{noWebView.solver}</Text>
        ) : stuck ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.noWebView}>
            {stopped === 'loop' ? discoveryCopy.search.repeatingCheck : noCheck ? sourceCheckCopy.noCheck(providerName) : discoveryCopy.search.checkDidntFinish}
          </Text>
        ) : visible && ready === session ? (
          <WebView
            key={attempt}
            source={{ uri: solverUrl }}
            injectedJavaScript={READ_PAGE}
            onMessage={onMessage}
            onLoadEnd={(e: { nativeEvent: { url?: string } }) => {
              if (active.current === session && stoppedSession.current !== session) lastUrl.current = e.nativeEvent.url || solverUrl;
            }}
            nestedScrollEnabled
            javaScriptEnabled
            domStorageEnabled
            thirdPartyCookiesEnabled
            setSupportMultipleWindows={false}
            style={styles.webview}
          />
        ) : null}
      </View>
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    web: { flexGrow: 1, borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.border },
    webview: { flex: 1, backgroundColor: c.bg },
    noWebView: { ...type.body, fontSize: type.size.md, color: c.textMuted, padding: spacing.lg },
    foot: { gap: spacing.sm },
  });
