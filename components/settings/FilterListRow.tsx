import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { perTheme } from '../../constants/perTheme';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { IconButton, Toggle } from '../ui';
import { FocusAnchor, rowKey } from './settingsFocus';

/** One part of the row's last line, with its own colour: `danger` for a failure, `download` for a fetch in progress. */
export type FilterMetaPart = { text: string; tone?: 'danger' | 'download' };

export interface FilterListRowProps {
  id: string;
  name: string;
  /** One plain line on what the list blocks, or a region's country codes. Left out when there is nothing to say. */
  line?: string;
  /** "Updated 3 h ago", "Downloading", or a failure. Mono, like other telemetry. */
  meta?: FilterMetaPart[];
  on: boolean;
  onToggle: (id: string, on: boolean) => void;
  /** An address added before 1.4 can be removed. */
  customUrl?: string;
  onRemove?: (id: string, url: string) => void;
  removeLabel?: string;
}

/**
 * A filter list on Settings › Filter lists: name, one line, "Updated", and its switch. Three lines, which ListRow
 * doesn't do, so it is its own row; it wraps itself in FocusAnchor by name like ListRow, so Settings search lands on it.
 */
export const FilterListRow = memo(function FilterListRow({ id, name, line, meta, on, onToggle, customUrl, onRemove, removeLabel }: FilterListRowProps) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  return (
    <FocusAnchor anchorKey={rowKey(name)}>
      <View style={s.row}>
        <View style={s.text}>
          <Text style={s.name}>
            {name}
          </Text>
          {line ? <Text style={s.line}>{line}</Text> : null}
          {meta && meta.length ? (
            <Text style={s.meta}>
              {meta.map((p, i) => (
                <Text key={i} style={p.tone === 'danger' ? s.danger : p.tone === 'download' ? s.download : undefined}>
                  {i > 0 ? ' · ' : ''}
                  {p.text}
                </Text>
              ))}
            </Text>
          ) : null}
        </View>
        {customUrl && onRemove ? <IconButton icon="trash" color={colors.danger} accessibilityLabel={removeLabel ?? name} onPress={() => onRemove(id, customUrl)} /> : null}
        <Toggle value={on} onValueChange={(value) => onToggle(id, value)} accessibilityLabel={name} />
      </View>
    </FocusAnchor>
  );
}, (a, b) => {
  if (a.id !== b.id || a.name !== b.name || a.line !== b.line || a.on !== b.on ||
      a.onToggle !== b.onToggle || a.onRemove !== b.onRemove || a.customUrl !== b.customUrl || a.removeLabel !== b.removeLabel) return false;
  if (a.meta === b.meta) return true;
  return a.meta?.length === b.meta?.length && !!a.meta?.every((part, i) =>
    part.text === b.meta?.[i]?.text && part.tone === b.meta?.[i]?.tone);
});

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    row: {
      minHeight: 72,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    text: { flex: 1 },
    name: { ...type.body, fontSize: type.size.lg, color: c.text },
    line: { ...type.body, fontSize: type.size.sm, color: c.textMuted, marginTop: 2 },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted, marginTop: 4 },
    danger: { color: c.danger },
    download: { color: c.download },
  }));
