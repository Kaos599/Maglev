import { afterSheetCloses } from '../browser/FloatingSheet';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { maglevEngine, type SignInStatusWord } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { signInCopy } from '../../constants/copy';
import { haptic } from '../../constants/haptics';
import { Banner, Button, ButtonPair, Dialog, ListRow, Sheet, Toggle } from '../ui';
import { SiteStatusLine } from './SiteStatusLine';
import { openSignInTab, signInStatusLabel } from '../../utils/signIn';
import { SIGN_IN_SETTINGS_FAILED, isSignInWarning } from '../../utils/signInSettings';
import { decisionCopy } from '../../constants/decisionCopy';

/** Identical disclosure when adding a site and when editing its permission. */
export function PlaylistSignInChoice({ value, disabled, onChange }: {
  value: boolean;
  disabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <ListRow
      title={signInCopy.playlistFirst}
      titleNumberOfLines={0}
      subtitle={signInCopy.playlistFirstHint}
      accessory={
        <Toggle
          accessibilityLabel={signInCopy.playlistFirst}
          value={value}
          disabled={disabled}
          onValueChange={onChange}
        />
      }
    />
  );
}

interface Props {
  /** The site the sheet is about; null closes it. */
  site: string | null;
  /** The word the list showed, until the engine answers with a fresher one. */
  status: SignInStatusWord | null;
  onClose: () => void;
  /** The list changed (a site stopped), so the page reads it again. */
  onChanged: () => void;
}

type Step = 'sheet' | 'stop' | 'private';

/**
 * The short sheet behind a site row: its status, Sign in to {site} and Stop using my account. Stop asks first, in a
 * dialog over the page (the sheet slides away while it is up). On a phone where private browsing blocks the sign-in,
 * Sign in asks about that before it opens the browser.
 */
export function SignInSiteSheet({ site, status, onClose, onChanged }: Props) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { showNotice } = useEngineActions();
  const [step, setStep] = useState<Step | 'moving'>('sheet');
  const handoff = useRef<object | null>(null);
  const [fresh, setFresh] = useState<{ site: string; word: SignInStatusWord; canSignIn: boolean; privateActive: boolean; playlistFirst: boolean } | null>(null);
  const [pending, setPending] = useState<'keep' | 'signOut' | 'playlist' | null>(null);
  const [playlistErr, setPlaylistErr] = useState<string | null>(null);
  const pendingNotice = useRef<string | null>(null);
  const busy = pending !== null;
  // The sheet and the dialogs keep their last site while they slide out.
  const lastSite = useRef('');
  if (site) lastSite.current = site;
  const shown = site ?? lastSite.current;

  useEffect(() => {
    handoff.current = null;
    if (!site) return;
    setStep('sheet');
    setFresh(null);
    setPlaylistErr(null);
    pendingNotice.current = null;
    let cancelled = false;
    maglevEngine
      .signInStatus(site)
      .then((r) => {
        if (!cancelled && r.ok) setFresh({ site, playlistFirst: r.playlistFirst === true, word: r.status, canSignIn: r.browser.available, privateActive: r.privateActive });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      handoff.current = null;
    };
  }, [site]);

  const word = fresh?.word ?? status;
  const close = () => {
    handoff.current = null;
    setPlaylistErr(null);
    setStep('sheet');
    onClose();
  };

  const moveTo = (next: 'stop' | 'private') => {
    if (!site || handoff.current) return;
    if (next === 'stop') haptic('warn');
    const ticket = {};
    handoff.current = ticket;
    setStep('moving');
    afterSheetCloses(() => {
      if (handoff.current !== ticket) return;
      handoff.current = null;
      setStep(next);
    });
  };
  const signIn = () => {
    if (fresh?.privateActive) {
      moveTo('private');
      return;
    }
    close();
    openSignInTab(router, shown);
  };

  const changePlaylistOrder = async (enabled: boolean) => {
    if (!site || busy || fresh?.site !== site) return;
    setPending('playlist');
    setPlaylistErr(null);
    try {
      const result = await maglevEngine.signInPlaylistFirst(site, enabled);
      if (result.ok) {
        setFresh(current => current?.site === site ? { ...current, playlistFirst: result.playlistFirst } : current);
      } else {
        haptic('fail');
        setPlaylistErr(SIGN_IN_SETTINGS_FAILED);
      }
    } catch {
      haptic('fail');
      setPlaylistErr(SIGN_IN_SETTINGS_FAILED);
    } finally {
      setPending(null);
    }
  };

  const stop = async (signOut: boolean) => {
    if (busy) return;
    setPending(signOut ? 'signOut' : 'keep');
    try {
      const r = await maglevEngine.signInRemoveSite(shown, signOut);
      if (r.ok) {
        haptic('done');
        onChanged();
      } else {
        haptic('fail');
        pendingNotice.current = SIGN_IN_SETTINGS_FAILED;
      }
    } catch {
      haptic('fail');
      pendingNotice.current = SIGN_IN_SETTINGS_FAILED;
    }
    setPending(null);
    close();
  };

  return (
    <>
      <Sheet visible={site !== null && step === 'sheet'} onClose={close} title={shown}>
        <View style={s.body}>
          {word ? <SiteStatusLine label={signInStatusLabel(word)} warning={isSignInWarning(word)} /> : null}
          {fresh && fresh.site === site ? (
            <PlaylistSignInChoice value={fresh.playlistFirst} disabled={busy} onChange={changePlaylistOrder} />
          ) : null}
          {playlistErr ? <Banner compact tone="danger" title={playlistErr} /> : null}
          <Button label={signInCopy.stopUsing} disabled={busy} variant="secondary" fullWidth onPress={() => moveTo('stop')} />
          {fresh?.canSignIn ? (
            <ButtonPair>
              <Button label={signInCopy.signIn} accessibilityLabel={signInCopy.signInTo(shown)} icon="lock" variant="primary" fullWidth onPress={signIn} />
              <Button label={signInCopy.close} variant="secondary" fullWidth onPress={close} />
            </ButtonPair>
          ) : (
            <Button label={signInCopy.close} variant="secondary" fullWidth onPress={close} />
          )}
        </View>
      </Sheet>

      <Dialog
        visible={site !== null && step === 'stop'}
        onClose={() => { if (!busy) close(); }}
        onExited={() => {
          const message = pendingNotice.current;
          pendingNotice.current = null;
          if (message) showNotice({ message });
        }}
        title={signInCopy.removeTitle(shown)}
        actions={
          <>
            {/* The caption says what Sign out too also does, above the buttons it belongs to. */}
            <Text style={s.caption}>{shown === 'youtube.com' ? signInCopy.removeSignOutCaptionGoogle : signInCopy.removeSignOutCaption(shown)}</Text>
            <Button
              label={signInCopy.removeKeep}
              guardKey={shown}
              accessibilityLabel={signInCopy.removeKeepLabel}
              variant="secondary"
              fullWidth
              disabled={busy}
              loading={pending === 'keep'}
              onPress={() => stop(false)}
            />
            <ButtonPair>
              <Button
                label={signInCopy.removeSignOut}
                accessibilityLabel={signInCopy.removeSignOutLabel}
                variant="dangerFilled"
                guardKey={shown}
                fullWidth
                disabled={busy}
                loading={pending === 'signOut'}
                onPress={() => stop(true)}
              />
              <Button label={decisionCopy.cancel.siteAccount} variant="secondary" fullWidth disabled={busy} onPress={close} />
            </ButtonPair>
          </>
        }
      />

      <Dialog
        visible={site !== null && step === 'private'}
        onClose={close}
        title={signInCopy.privateSignInTitle}
        icon="lock"
        actions={
          <ButtonPair>
            <Button
              label={signInCopy.openSettings}
              variant="primary"
              fullWidth
              onPress={() => {
                close();
                router.push('/settings/browser-privacy' as never);
              }}
            />
            <Button label={signInCopy.close} variant="secondary" fullWidth onPress={close} />
          </ButtonPair>
        }
      >
        <Text style={s.caption}>{signInCopy.privateSignInBody}</Text>
      </Dialog>
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.md, paddingBottom: spacing.lg },
    caption: { ...type.body, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
  });

