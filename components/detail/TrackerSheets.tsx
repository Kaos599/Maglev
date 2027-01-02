import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { Button, ButtonPair, Sheet, TextField } from '../ui';
import { transfersCopy } from '../../constants/transfersCopy';

interface AddProps {
  visible: boolean;
  onClose: () => void;
  /** True while `addTrackers` is in flight. */
  busy: boolean;
  /** The text in the box. The machine owns it. */
  text: string;
  onTextChange: (text: string) => void;
  /** The message under the field: a bad line, an empty paste, or the engine's answer. */
  error: string | null;
  /** How many addresses the paste holds that will be added. */
  count: number;
  onSubmit: () => void;
}

/** Add tracker: paste one address per line. A bad line names itself and blocks the whole add. */
export function AddTrackerSheet({ visible, onClose, busy, text, onTextChange, error, count, onSubmit }: AddProps) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);

  return (
    <Sheet
      visible={visible}
      onClose={() => !busy && onClose()}
      title={transfersCopy.detail.trackers.addTitle}
      subtitle={transfersCopy.detail.trackers.addSubtitle}
    >
      <TextField
        onSurface
        value={text}
        onChangeText={onTextChange}
        mono
        multiline
        minLines={4}
        maxLines={8}
        autoFocus
        keyboardType="url"
        editable={!busy}
        placeholder={transfersCopy.detail.trackers.placeholder}
        error={error ?? undefined}
        accessibilityLabel={transfersCopy.detail.trackers.addressesLabel}
      />
      <View style={s.actions}>
        <ButtonPair>
          <Button label={count > 1 ? transfersCopy.detail.trackers.addCount({ count }) : transfersCopy.detail.trackers.add} fullWidth loading={busy} disabled={busy} onPress={onSubmit} />
          <Button label={transfersCopy.detail.trackers.cancel} variant="secondary" fullWidth disabled={busy} onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

interface RemoveProps {
  /** The address to remove, or null when the sheet is closed. */
  url: string | null;
  /** True when it is the only tracker the torrent has. */
  last: boolean;
  busy: boolean;
  onClose: () => void;
  onRemove: () => void;
}

/** Confirm before a tracker goes. */
export function RemoveTrackerSheet({ url, last, busy, onClose, onRemove }: RemoveProps) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  return (
    <Sheet visible={url !== null} onClose={() => !busy && onClose()} title={transfersCopy.detail.trackers.removeTitle}>
      <Text style={s.url} selectable>{url ?? ''}</Text>
      <Text style={s.body}>
        {last
          ? transfersCopy.detail.trackers.last
          : transfersCopy.detail.trackers.removeBody}
      </Text>
      <View style={s.stack}>
        <ButtonPair>
          <Button label={transfersCopy.detail.trackers.remove} variant="dangerFilled" fullWidth loading={busy} onPress={onRemove} />
          <Button label={transfersCopy.detail.trackers.cancel} variant="secondary" fullWidth disabled={busy} onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    actions: { marginTop: spacing.lg },
    url: { ...type.mono, fontSize: type.size.md, color: c.text, marginBottom: spacing.sm },
    body: { ...type.body, fontSize: type.size.base, color: c.textMuted },
    stack: { gap: spacing.sm, marginTop: spacing.lg },
  }),
);
