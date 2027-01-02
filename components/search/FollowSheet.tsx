import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { Button, ButtonPair, ListRow, Sheet, Toggle } from '../ui';
import type { FollowTarget } from '../../utils/follow';
import { getFeedAutomation } from '../../utils/prefs/feedAutomation';
import { commitFollow } from './followAction';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';

export interface FollowSheetProps {
  target: FollowTarget | null;
  onClose: () => void;
  /** Called after the show was saved (or was already followed). */
  onDone: (target: FollowTarget, status: 'followed' | 'already') => void;
}

const SOURCE_NOTE = {
  anime: discoveryCopy.search.followAnimeNote,
  tv: discoveryCopy.search.followTvNote,
} as const;

/** Confirm sheet for "Follow this". Automatic download starts off. */
export function FollowSheet({ target, onClose, onDone }: FollowSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAuto(false);
    setBusy(false);
    setError(null);
  }, [target]);

  const globalOff = !getFeedAutomation().enabled;

  const submit = async () => {
    if (!target || busy) return;
    setBusy(true);
    setError(null);
    const out = await commitFollow(target, auto);
    setBusy(false);
    if (out.ok) onDone(target, out.status);
    else setError(out.message);
  };

  return (
    <Sheet visible={!!target} onClose={onClose} title={target ? discoveryCopy.search.followTitle({ title: target.title }) : discoveryCopy.search.follow} subtitle={discoveryCopy.search.newEpisodesInFeeds}>
      {target ? (
        <View style={styles.body}>
          <Text style={styles.note}>{SOURCE_NOTE[target.kind]}</Text>
          <ListRow
            title={discoveryCopy.search.downloadNewEpisodes}
            subtitle={auto && globalOff ? discoveryCopy.search.autoFeedsSubtitle : undefined}
            accessory={<Toggle value={auto} onValueChange={setAuto} accessibilityLabel={discoveryCopy.search.downloadNewEpisodes} />}
          />
          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="assertive">
              {error}
            </Text>
          ) : null}
          <ButtonPair>
            <Button label={busy ? discoveryCopy.search.following : discoveryCopy.search.follow} fullWidth onPress={submit} disabled={busy} />
            <Button label={discoveryCopy.search.cancel} variant="secondary" fullWidth onPress={onClose} />
          </ButtonPair>
        </View>
      ) : null}
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.md },
    note: { ...type.body, fontSize: type.size.md, lineHeight: 18, color: c.textMuted },
    error: { ...type.body, fontSize: type.size.md, color: c.danger },
  });
