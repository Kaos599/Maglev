import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { DownloadOptions } from 'maglev-engine';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { onPasswordEvent, passwordsApi as api } from '../../utils/passwords/bridge';
import type { Reply } from '../../utils/passwords/types';
import { ListRow } from '../ui';

/** A link that isn't a download yet, with the options it was looked up with. Keep the object: a new one asks the site again. */
export type SignInLink = { url: string; options: Pick<DownloadOptions, 'allowLan' | 'headers'> };

/**
 * The saved names that can answer a site which refused a download without a sign-in. Nothing is on screen until there is
 * one. A tap asks for the unlock, and Kotlin and the downloader do the rest: the password never comes through here.
 */
export function SavedSignIn({ from, onPick }: {
  /** The id of a waiting download, or a link. */
  from: string | SignInLink;
  /** Signs in with a saved entry. The line to show when that failed, or null. */
  onPick(entryId: string): Promise<string | null>;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [names, setNames] = useState<{ id: string; username: string }[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const shown = useRef(true);
  const busy = useRef(false);

  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);
  useEffect(() => {
    let turn = 0;
    const load = async () => {
      const mine = ++turn;
      const reply: Reply<{ names: { id: string; username: string }[] }> =
        typeof from === 'string' ? await api.passwordsForDownload(from) : await api.passwordsForLink(from.url, from.options);
      if (mine === turn) setNames(reply.ok ? reply.names : []);
    };
    setNames([]);
    setLine(null);
    void load();
    // One saved, changed or deleted meanwhile, in Settings for one.
    const off = onPasswordEvent('onPasswordsChanged', () => void load());
    return () => {
      turn = -1;
      off();
    };
  }, [from]);

  if (!names.length) return null;
  const pick = async (entryId: string) => {
    if (busy.current) return;
    busy.current = true;
    setPicked(entryId);
    setLine(null);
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
            disabled={picked !== null}
            onPress={() => void pick(x.id)}
          />
        ))}
      </View>
      {line ? <Text style={styles.line} accessibilityRole="alert" accessibilityLiveRegion="assertive">{line}</Text> : null}
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    wrap: { alignSelf: 'stretch', marginTop: spacing.md, gap: spacing.sm },
    card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg },
    line: { ...type.body, fontSize: type.size.md, color: c.danger },
  });
