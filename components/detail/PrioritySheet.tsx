import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { FilePriority } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { formatBytes } from '../../constants/format';
import { PixelIcon } from '../PixelIcon';
import { Banner, Button, RadioCard, Sheet } from '../ui';
import { transfersCopy } from '../../constants/transfersCopy';

interface Props {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Current priority, or null when several files with different priorities are selected. */
  current: FilePriority | null;
  onSelect: (priority: FilePriority) => void;
  error?: string | null;
  /** Total size of the file(s) that Skip would not download, in bytes. Omit when unknown. */
  skipBytes?: number;
  /** Free space on the download volume in bytes, from getFreeSpace(). Omit when unknown. */
  freeBytes?: number;
  /** Shows a danger "Remove file" row below the cards (single file only). The caller confirms. */
  onRemove?: () => void;
}

/**
 * Option-card sheet for file priority. "Download first" reorders downloading; it
 * does not change bandwidth, so the copy never says "faster".
 */
export function PrioritySheet({ visible, onClose, title, subtitle, current, onSelect, error, skipBytes, freeBytes, onRemove }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const hasSize = typeof skipBytes === 'number' && Number.isFinite(skipBytes) && skipBytes > 0;
  const hasFree = typeof freeBytes === 'number' && Number.isFinite(freeBytes) && freeBytes >= 0;
  const skipDesc = !hasSize
    ? transfersCopy.detail.priority.notDownloaded
    : hasFree
      ? transfersCopy.detail.priority.savedLeaves({ saved: formatBytes(skipBytes as number), free: formatBytes(freeBytes as number) })
      : transfersCopy.detail.priority.saved({ saved: formatBytes(skipBytes as number) });

  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle}>
      {error ? <Banner tone="warning" title={error} /> : null}
      <View style={styles.cards} accessibilityRole="radiogroup" accessibilityLabel={title}>
        <RadioCard
          title={transfersCopy.detail.priority.downloadFirst}
          description={transfersCopy.detail.priority.downloadFirstDescription}
          icon="priority-first"
          iconColor={colors.accentText}
          titleAccessory={
            <View style={styles.chip}>
              <PixelIcon name="priority-first" size={16} color={colors.firstFg} />
              <Text style={styles.chipText}>{transfersCopy.detail.priority.first}</Text>
            </View>
          }
          selected={current === 'first'}
          onPress={() => onSelect('first')}
        />
        <RadioCard
          title={transfersCopy.detail.priority.normal}
          description={transfersCopy.detail.priority.normalDescription}
          icon="file"
          selected={current === 'normal'}
          onPress={() => onSelect('normal')}
        />
        <RadioCard
          title={transfersCopy.detail.priority.skip}
          description={skipDesc}
          icon="file"
          iconColor={colors.textFaint}
          dashed
          selected={current === 'skip'}
          onPress={() => onSelect('skip')}
        />
      </View>
      {onRemove ? (
        <View style={styles.remove}>
          <Button label={transfersCopy.detail.priority.removeFile} icon="trash" variant="danger" fullWidth onPress={onRemove} />
        </View>
      ) : null}
      <Text style={styles.foot}>{transfersCopy.detail.priority.priorityNote}</Text>
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    cards: { gap: spacing.sm },
    remove: { marginTop: spacing.md },
    foot: { ...type.body, fontSize: type.size.sm, lineHeight: 18, color: c.textMuted, marginTop: spacing.md },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      borderWidth: 1,
      borderColor: c.firstBorder,
      backgroundColor: c.firstBg,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
    },
    chipText: { ...type.mono, fontSize: type.size.xs, color: c.firstFg },
  });
