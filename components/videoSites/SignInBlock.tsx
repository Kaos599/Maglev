import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type TextStyle } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { maglevEngine, type SignInStatus, type SignInUse } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { haptic } from '../../constants/haptics';
import { signInCopy } from '../../constants/copy';
import { Button, ButtonPair, Dialog, PressableScale } from '../ui';
import { useScreenReader } from '../ui/useScreenReader';
import { fromTouch, tooSoon } from '../ui/pressGuard';
import { PixelIcon } from '../PixelIcon';
import { getBrowserPrefs, useBrowserPrefs } from '../../utils/prefs/browser';
import { BROWSER_ACTION_ACCESSIBILITY_LABEL, openSignInTab, signInBlock, type SignInButton, type SignInButtonId } from '../../utils/signIn';
import { openBrowser } from '../../utils/browser/openBrowser';
import { isPostLink } from '../../utils/videoSites';
import type { VideoSiteErrorDetails } from '../../utils/videoSites';

/** Where Use a cookies file and Open cookies file go: the Sites that use your account page, with that section open. */
const OTHER_WAYS_ROUTE = '/settings/video-sites-sign-in?other=1';
/** Where Open settings goes: Settings, Browser, Privacy and site data. */
const PRIVACY_ROUTE = '/settings/browser-privacy';

/**
 * What the screen knows about your account for one site: `signInStatus`, read again each time the screen comes back
 * into view (Back to the video from the sign-in tab lands here, and "Signed in" must show without a tap). `null` while
 * unread or when the engine can't answer, which the block treats as a phone that can sign in.
 */
export function useSignInStatus(site: string | null | undefined): SignInStatus | null {
  const [status, setStatus] = useState<SignInStatus | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!site) return undefined;
      let alive = true;
      void maglevEngine.signInStatus(site).then((res) => {
        if (alive) setStatus(res.ok ? res : null);
      });
      return () => {
        alive = false;
      };
    }, [site]),
  );
  return status;
}

/**
 * True when private browsing is on and this phone has no private WebView profiles. The one place the screens read the
 * setting; every read decision is the engine's own marker.
 */
function usePrivateOnFallback(privateBrowsing: boolean): boolean {
  const [noProfiles, setNoProfiles] = useState(false);
  useEffect(() => {
    if (!privateBrowsing) return;
    let alive = true;
    void maglevEngine.browserPrivateIsolation().then((res) => {
      if (alive) setNoProfiles(res.ok && !res.profiles);
    });
    return () => {
      alive = false;
    };
  }, [privateBrowsing]);
  return privateBrowsing && noProfiles;
}

export interface SignInErrorBlockProps {
  /** The read's error code. Every word comes from it and `details`, never from an engine message. */
  code: string;
  details?: VideoSiteErrorDetails | null;
  /** The video's page, so the sign-in tab can open on it for a site other than YouTube. */
  pageUrl?: string | null;
  /** Try again with my account: read again with `signIn: 'on'` and `fresh: true`. */
  onTryWithAccount: () => void;
  /** Try again with the same account (`signIn: 'auto'`, `fresh: true`). */
  onRetry: () => void;
  onClose: () => void;
  /** More buttons under the block's own (Add a link's Paste another link). */
  below?: React.ReactNode;
  /**
   * The link came from private browsing. Your account's status isn't looked up, the sign-in tab (never private) opens on the
   * site and not on the link, and Open in browser shows only while private browsing is on, since its tab is private then.
   */
  privateLink?: boolean;
  /** True on Download options only: after Back to the video with a recorded sign-in, that screen reads [pageUrl] again. */
  rereadsOnReturn?: boolean;
}

/**
 * The error block of a video that needs your account, or that still failed with it: icon, title, body, the buttons for
 * the code (the first is filled) and the dialog of a phone where signing in can't last. One block on Add a link,
 * Download options and Choose videos.
 */
export function SignInErrorBlock({ code, details, pageUrl, onTryWithAccount, onRetry, onClose, below, privateLink, rereadsOnReturn }: SignInErrorBlockProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const [{ privateBrowsing }] = useBrowserPrefs();
  const status = useSignInStatus(privateLink ? null : details?.site);
  const privateOnFallback = usePrivateOnFallback(privateBrowsing);
  const [privateAsk, setPrivateAsk] = useState(false);
  const model = useMemo(() => signInBlock({ code, details, status, privateOnFallback, post: isPostLink(pageUrl ?? '') }), [code, details, status, privateOnFallback, pageUrl]);
  const site = details?.site?.trim() || '';
  const buttons = visibleAccountButtons(code, site, model.buttons, pageUrl).filter((b) => b.id !== 'openBrowser' || !privateLink || privateBrowsing);
  const compact = compactAccountButtons(code, pageUrl, site, buttons);
  const missingSitePair = code === 'SITE_MAY_NEED_LOGIN' && !site && !!pageUrl && buttons.length === 2 && buttons[0].id === 'tryWithAccount' && buttons[1].id === 'openBrowser';
  const displayBody = code === 'SITE_MAY_NEED_LOGIN' ? signInCopy.mayNeedAccountBody : model.body;
  const displayA11y = [model.title, displayBody, model.signedInLine].filter(Boolean).join('. ').replace(/\.\./g, '.');

  const press = (id: SignInButtonId) => {
    haptic('tap');
    switch (id) {
      case 'signIn':
      case 'anotherAccount':
        if (!site) return;
        if (model.askPrivateFirst) setPrivateAsk(true);
        else openSignInTab(router, site, privateLink ? null : pageUrl, rereadsOnReturn && !privateLink ? pageUrl : null);
        return;
      case 'tryWithAccount':
        onTryWithAccount();
        return;
      case 'retry':
        onRetry();
        return;
      case 'otherWays':
      case 'openCookiesFile':
        router.push(OTHER_WAYS_ROUTE as any);
        return;
      case 'openSettings':
        router.push(PRIVACY_ROUTE as any);
        return;
      case 'openBrowser':
        if (pageUrl && (!privateLink || getBrowserPrefs().privateBrowsing)) openBrowser(router, { url: pageUrl });
        return;
      case 'close':
        onClose();
        return;
    }
  };

  const tint = model.icon === 'clock' ? colors.textMuted : colors.warning;
  return (
    <View style={styles.wrap}>
      <View style={styles.tile}>
        <PixelIcon name={model.icon} size={24} color={tint} />
      </View>
      {/* One reading for the words: TalkBack says the same text the screen shows. */}
      <View style={styles.copy} accessible accessibilityLabel={displayA11y}>
        <Text style={styles.title} accessibilityRole="header">{model.title}</Text>
        <Text style={styles.body}>{displayBody}</Text>
        {model.signedInLine ? (
          <View style={styles.signedIn}>
            <PixelIcon name="check" size={16} color={colors.success} />
            <Text style={styles.signedInText}>{model.signedInLine}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.buttons}>
        {compact ? <CompactAccountActions buttons={compact} site={site} press={press} captionStyle={styles.caption} /> : missingSitePair ? (
          <ButtonPair keepOrder>
            <Button label={buttons[0].label} fullWidth guardKey={buttons[0].id} onPress={() => press(buttons[0].id)} />
            <Button label={buttons[1].label} accessibilityLabel={BROWSER_ACTION_ACCESSIBILITY_LABEL} variant="secondary" fullWidth guardKey={buttons[1].id} onPress={() => press(buttons[1].id)} />
          </ButtonPair>
        ) : buttons.map((b) => (
          <View key={b.id} style={styles.buttonWrap}>
            <Button label={b.label} accessibilityLabel={b.id === 'openBrowser' ? BROWSER_ACTION_ACCESSIBILITY_LABEL : undefined} variant={b.primary ? 'primary' : 'secondary'} fullWidth onPress={() => press(b.id)} />
            {b.caption ? <Text style={styles.caption}>{b.caption}</Text> : null}
          </View>
        ))}
        {below}
      </View>
      <Dialog
        visible={privateAsk}
        onClose={() => setPrivateAsk(false)}
        title={signInCopy.privateSignInTitle}
        actions={
          // The same pair as the sign-in site sheet: Open settings is the main action, Close sits beside it.
          <ButtonPair>
            <Button
              label={signInCopy.openSettings}
              variant="primary"
              fullWidth
              onPress={() => {
                setPrivateAsk(false);
                router.push(PRIVACY_ROUTE as any);
              }}
            />
            <Button label={signInCopy.close} variant="secondary" fullWidth onPress={() => setPrivateAsk(false)} />
          </ButtonPair>
        }
      >
        <Text style={styles.body}>{signInCopy.privateSignInBody}</Text>
      </Dialog>
    </View>
  );
}

/** A sign-in page cannot be chosen without a site; keep the other existing recovery actions. */
function visibleAccountButtons(_code: string, site: string, buttons: SignInButton[], pageUrl?: string | null) {
  if (site) return buttons;
  const hasBrowser = buttons.some((b) => b.id === 'openBrowser');
  return buttons.flatMap((b) => {
    if (b.id !== 'signIn' && b.id !== 'anotherAccount') return [b];
    return !hasBrowser && pageUrl ? [{ id: 'openBrowser' as const, label: signInCopy.openInBrowser, primary: b.primary }] : [];
  });
}

/** Keep all existing fallback actions unless this exact account block has both ways on and a retry. */
function compactAccountButtons(code: string, pageUrl: string | null | undefined, site: string, buttons: SignInButton[]) {
  if (code !== 'SITE_MAY_NEED_LOGIN' || !pageUrl) return null;
  const browser = buttons.find((b) => b.id === 'openBrowser');
  const signIn = buttons.find((b) => b.id === 'signIn' || b.id === 'anotherAccount' || b.id === 'otherWays');
  const retry = buttons.find((b) => b.id === 'tryWithAccount');
  if (!browser || !signIn || (signIn.id !== 'otherWays' && !site)) return null;
  return buttons.length === (retry ? 3 : 2) ? { browser, signIn, retry } : null;
}

/** The pair uses the same actions as the full block; the text action keeps its own target below it. */
function CompactAccountActions({ buttons, site, press, captionStyle }: {
  buttons: { browser: SignInButton; signIn: SignInButton; retry?: SignInButton };
  site: string;
  press: (id: SignInButtonId) => void;
  captionStyle?: StyleProp<TextStyle>;
}) {
  const retry = buttons.retry;
  const otherWays = buttons.signIn.id === 'otherWays';
  return (
    <>
      <ButtonPair>
        <Button label={otherWays ? buttons.signIn.label : signInCopy.signIn} accessibilityLabel={otherWays ? buttons.signIn.label : buttons.signIn.id === 'anotherAccount' ? signInCopy.anotherAccount : signInCopy.signInTo(site)} fullWidth guardKey={buttons.signIn.id} onPress={() => press(buttons.signIn.id)} />
        <Button label={signInCopy.openInBrowser} accessibilityLabel={BROWSER_ACTION_ACCESSIBILITY_LABEL} icon="browser" variant="secondary" fullWidth guardKey={buttons.browser.id} onPress={() => press(buttons.browser.id)} />
      </ButtonPair>
      {otherWays && buttons.signIn.caption ? <Text style={captionStyle}>{buttons.signIn.caption}</Text> : null}
      {retry ? <RetryAccountAction onPress={() => press(retry.id)} /> : null}
    </>
  );
}

/** A 44 dp text action; a tap that began before it appeared cannot retry the post. */
function RetryAccountAction({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const reader = useScreenReader();
  const shownAt = useRef(0);
  const early = useRef(false);
  useLayoutEffect(() => { shownAt.current = performance.now(); }, []);
  return (
    <PressableScale
      style={styles.retryAction}
      accessibilityRole="button"
      accessibilityLabel={signInCopy.tryWithAccount}
      onPressIn={reader ? undefined : () => { early.current = tooSoon(shownAt.current, performance.now()); }}
      onPress={(event?: GestureResponderEvent) => { if (reader || !early.current || !fromTouch(event)) onPress(); }}
    >
      <Text style={styles.retryText}>{signInCopy.tryWithAccount}</Text>
    </PressableScale>
  );
}

/**
 * The next-time question's state. After a read that used your account worked, and the site is neither on the list nor
 * declined, `site` names the site to ask about. Yes adds it, No declines it for good; no answer asks again next time.
 */
export function useNextTimeQuestion(use: SignInUse | null | undefined): { site: string | null; answer: (yes: boolean) => void } {
  const [site, setSite] = useState<string | null>(null);
  const usedSite = use?.used ? use.site : null;
  useEffect(() => {
    setSite(null);
    if (!usedSite) return;
    let alive = true;
    void maglevEngine.signInStatus(usedSite).then((res) => {
      if (alive && res.ok && !res.listed && !res.declined) setSite(usedSite);
    });
    return () => {
      alive = false;
    };
  }, [usedSite]);
  const answer = useCallback(
    (yes: boolean) => {
      if (!site) return;
      haptic(yes ? 'commit' : 'tap');
      const done = yes ? maglevEngine.signInAddSite(site) : maglevEngine.signInDeclineSite(site);
      // The question goes away once the engine took the answer; a refusal leaves it for another try.
      void done.then((res) => {
        if (res.ok) setSite(null);
      });
    },
    [site],
  );
  return { site, answer };
}

/** "Use your account on {site} automatically next time?" with Yes and No, and for YouTube the risk line. */
export function NextTimeQuestion({ site, onAnswer }: { site: string; onAnswer: (yes: boolean) => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const question = signInCopy.askNextTime(site);
  return (
    <View style={styles.question}>
      <Text style={styles.questionTitle} accessibilityRole="header">{question}</Text>
      {site === 'youtube.com' ? <Text style={styles.questionRisk}>{signInCopy.ytRisk}</Text> : null}
      <View style={styles.questionButtons}>
        <ButtonPair>
          <Button label={signInCopy.yes} variant="primary" fullWidth onPress={() => onAnswer(true)} />
          <Button label={signInCopy.no} variant="secondary" fullWidth onPress={() => onAnswer(false)} />
        </ButtonPair>
      </View>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    wrap: { alignItems: 'center', paddingHorizontal: spacing.xl, paddingVertical: spacing.xxxl },
    tile: {
      width: 56,
      height: 56,
      borderRadius: radius.lg,
      backgroundColor: c.surfaceRaised,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    copy: { alignItems: 'center', alignSelf: 'stretch' },
    title: { ...type.bodyStrong, fontSize: type.size.xl, color: c.text, marginTop: spacing.lg, textAlign: 'center' },
    body: { ...type.body, fontSize: type.size.md, lineHeight: 19, color: c.textMuted, marginTop: spacing.sm, textAlign: 'center', maxWidth: 300 },
    signedIn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.lg },
    signedInText: { ...type.bodyStrong, fontSize: type.size.md, color: c.success },
    buttons: { alignSelf: 'stretch', marginTop: spacing.xl, gap: spacing.sm, maxWidth: 360, width: '100%' },
    buttonWrap: { gap: spacing.xs },
    caption: { ...type.body, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
    retryAction: { minHeight: touch.min, alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.xs },
    retryText: { ...type.bodyStrong, fontSize: type.size.md, color: c.accentText, textAlign: 'center' },
    question: {
      gap: spacing.sm,
      padding: spacing.md,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.accent,
      borderRadius: radius.md,
    },
    questionTitle: { ...type.bodyStrong, fontSize: type.size.md, color: c.text },
    questionRisk: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    questionButtons: { marginTop: spacing.xs },
  });
