import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { maglevEngine, type DownloadOptions } from 'maglev-engine';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { ThemeColors, radius, spacing } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { onPasswordEvent, passwordsApi as api } from '../../utils/passwords/bridge';
import { Banner, ListRow, LoadingDots } from '../ui';

/** A link that isn't a download yet, with the options it was looked up with. Keep the object: a new one asks the site again. */
export type SignInLink = { url: string; options: Pick<DownloadOptions, 'allowLan' | 'headers'> };

/** The rules that can keep Maglev from asking the site at all. */
const NETWORK_RULES = ['offline', 'network_unvalidated', 'vpn_required', 'wifi_only'];

/**
 * The saved names that can answer a site which refused a download without a sign-in. Nothing is on screen until there is
 * one. A tap asks for the unlock, and Kotlin and the downloader do the rest: the password never comes through here.
 */
export function SavedSignIn({ from, onPick, onNames, linksTaken }: {
  /** The id of a waiting download, or a link. */
  from: string | SignInLink;
  /** Signs in with a saved entry. The line to show when that failed, or null. The screen says it aloud: it can take the names away. */
  onPick(entryId: string): Promise<string | null>;
  /** Whether a name is on screen. Always the same function. */
  onNames?(shown: boolean): void;
  /** How many links the download took on this page. What a tap said was about the link before. */
  linksTaken?: number;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [names, setNames] = useState<{ id: string; username: string }[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const shown = useRef(true);
  const busy = useRef(false);
  const askAgain = useRef(() => {});
  const askNow = useRef(() => {});
  const links = useRef(linksTaken);
  const left = useRef(false);

  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);
  useEffect(() => {
    let turn = 0;
    let asking = false;
    let missed = false;
    let again = false;
    const load = async () => {
      const mine = ++turn;
      asking = true;
      again = false;
      const reply = await (typeof from === 'string' ? api.passwordsForDownload(from) : api.passwordsForLink(from.url, from.options));
      if (mine !== turn) return;
      asking = false;
      missed = !reply.ok || !reply.answered;
      setNames(reply.ok ? reply.names : []);
      // Something changed while the site was being asked, maybe too late for that question.
      if (missed && again) void load();
    };
    // One question for each change, and none once the site has answered. A page behind another app asks when it is back.
    const change = () => {
      if (AppState.currentState !== 'active') return;
      if (asking) again = true;
      else if (missed) void load();
    };
    askAgain.current = change;
    askNow.current = () => void load();
    setNames([]);
    setLine(null);
    void load();
    // One saved, changed or deleted meanwhile, in Settings for one.
    const off = onPasswordEvent('onPasswordsChanged', () => void load());
    const front = AppState.addEventListener('change', change);
    const offNetwork = maglevEngine.onNetworkChanged((e) => {
      if (e.connected) change();
    });
    // The network is back a moment before the rules let anything out. This comes after the downloader knows. The list
    // also changes with the battery level, which is no reason to ask.
    let rules: string | null = null;
    const offRules = maglevEngine.addBlocksListener((blocks) => {
      const now = blocks.map((b) => b.tag).filter((tag) => NETWORK_RULES.includes(tag)).join();
      if (now === rules) return;
      rules = now;
      change();
    });
    return () => {
      turn = -1;
      askAgain.current = () => {};
      askNow.current = () => {};
      off();
      front.remove();
      offNetwork();
      offRules();
    };
  }, [from]);
  useEffect(() => {
    if (links.current === linksTaken) return;
    links.current = linksTaken;
    setLine(null);
    // The site can answer the new link in another way, with a sign-in that it didn't name before. Names that are here stay.
    if (!names.length) askNow.current();
  }, [linksTaken, names.length]);
  // Back from another screen, Settings for one. The first time in front is the question above.
  useFocusEffect(
    useCallback(() => {
      if (left.current) askAgain.current();
      left.current = false;
      return () => {
        left.current = true;
      };
    }, []),
  );

  const any = names.length > 0;
  useEffect(() => {
    onNames?.(any);
    return () => onNames?.(false);
  }, [any, onNames]);

  if (!names.length) return null;
  const pick = async (entryId: string) => {
    if (busy.current) return;
    busy.current = true;
    setPicked(entryId);
    setLine(null);
    // The row only changes its second line, which a screen reader doesn't read out, and the site can take a minute.
    AccessibilityInfo.announceForAccessibility(c.download.signingIn);
    const said = await onPick(entryId);
    busy.current = false;
    if (!shown.current) return;
    setPicked(null);
    setLine(said);
  };
  return (
    <View style={styles.wrap} testID="saved-sign-in">
      <View style={styles.card}>
        {names.map((x) => (
          <ListRow
            key={x.id}
            icon="lock"
            title={x.username || c.noName}
            subtitle={picked === x.id ? c.download.signingIn : c.box.saved}
            accessory={picked === x.id ? <LoadingDots color={colors.textMuted} /> : undefined}
            disabled={picked !== null}
            onPress={() => void pick(x.id)}
          />
        ))}
      </View>
      {line ? <Banner tone="danger" title={line} /> : null}
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    wrap: { alignSelf: 'stretch', marginTop: spacing.md, gap: spacing.sm },
    card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg },
  });
