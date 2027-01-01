import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { DetailFile } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { formatBytes } from '../../constants/format';
import { fileGlyph } from '../../utils/fileKind';
import { fileNameTextProps, useFileNameLines } from '../../utils/prefs/transfers';
import { PixelIcon } from '../PixelIcon';
import { PressableScale, ProgressBar } from '../ui';
import { transfersCopy } from '../../constants/transfersCopy';

interface Props {
  file: DetailFile;
  /** What the card calls the file: just its name inside a folder, or its folder path in search results. Default: its path. */
  label?: string;
  /** Multi-select mode: the leading glyph becomes a checkbox and tap toggles. */
  selecting: boolean;
  selected: boolean;
  /** True for finished or playable files that have Open / Share. */
  hasActions: boolean;
  /** The torrent is paused: unfinished files show the paused colour and label. */
  paused?: boolean;
  /** The file was deleted outside Maglev. */
  missing?: boolean;
  onPress: (file: DetailFile) => void;
  onLongPress: (file: DetailFile) => void;
  onOpenActions: (file: DetailFile) => void;
}

/**
 * One file in the Files tab. The progress bar sits on its own line across the full card width so a
 * finished file reads as 100%, with the options button above it.
 */
function FileListRowBase({ file, label = file.path, selecting, selected, hasActions, paused = false, missing = false, onPress, onLongPress, onOpenActions }: Props) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  // Android stores 1.3 as a float32 (1.2999999), so the comparison leaves a little room below 1.3.
  const largeText = fontScale >= 1.29;
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [nameLines] = useFileNameLines();
  const skipped = file.priority === 'skip';
  const done = file.length > 0 && file.progressBytes >= file.length;
  const frac = file.length > 0 ? Math.min(1, file.progressBytes / file.length) : 0;
  const pct = Math.floor(frac * 100);
  const size = formatBytes(file.length);
  const iconColor = skipped ? colors.textFaint : done ? colors.success : paused ? colors.paused : colors.download;
  const tapHint = done && !skipped && !missing ? transfersCopy.detailRows.showOptions : transfersCopy.detailRows.changePriority;
  const priorityWord = file.priority === 'first' ? transfersCopy.detailRows.downloadFirst : skipped ? transfersCopy.detailRows.skippedWord : transfersCopy.detailRows.normalPriority;

  return (
    <View style={[styles.card, skipped && styles.cardSkipped, selected && styles.cardSelected]}>
      <View style={styles.top}>
        <PressableScale
          onPress={() => onPress(file)}
          onLongPress={() => onLongPress(file)}
          accessibilityRole={selecting ? 'checkbox' : 'button'}
          accessibilityLabel={transfersCopy.detailRows.fileA11y({ label, size: formatBytes(file.length), state: skipped ? transfersCopy.detailRows.skippedWord : missing ? transfersCopy.detailRows.missingWord : transfersCopy.detailRows.percent({ percent: pct }), priority: priorityWord })}
          accessibilityHint={selecting ? undefined : transfersCopy.detailRows.selectHint({ name: tapHint })}
          accessibilityActions={selecting ? undefined : [{ name: 'selectFile', label: transfersCopy.detailRows.selectFile }]}
          onAccessibilityAction={selecting ? undefined : (event) => {
            if (event.nativeEvent.actionName === 'selectFile') onLongPress(file);
          }}
          accessibilityState={selecting ? { checked: selected } : undefined}
          scaleTo={0.99}
          style={styles.rowTarget}
        >
          {selecting ? (
            <View style={styles.glyph}><PixelIcon name={selected ? "check" : "checkbox-empty"} size={20} color={selected ? colors.accentText : colors.textMuted} /></View>
          ) : (
            <View style={styles.glyph}>
              <PixelIcon name={done && !skipped ? 'check' : fileGlyph(file.path)} size={20} color={iconColor} />
            </View>
          )}
          <View style={styles.main}>
            <Text style={[styles.name, skipped && styles.nameSkipped]} {...fileNameTextProps(nameLines)}>
              {label}
            </Text>
            <View style={styles.metaRow}>
              {file.priority === 'first' ? (
                <View style={styles.chipFirst}>
                  <PixelIcon name="priority-first" size={16} color={colors.firstFg} />
                  <Text style={styles.chipFirstText}>{transfersCopy.detailRows.first}</Text>
                </View>
              ) : null}
              <Text style={styles.meta} numberOfLines={largeText ? undefined : 1}>
                {skipped ? (
                  transfersCopy.detailRows.skipped({ size })
                ) : missing ? (
                  transfersCopy.detailRows.missing({ size })
                ) : done ? (
                  <>
                    <Text style={styles.metaDone}>{transfersCopy.detailRows.done}</Text>
                    {` · ${size}`}
                  </>
                ) : paused ? (
                  <>
                    {`${pct}% · `}
                    <Text style={styles.metaPaused}>{transfersCopy.detailRows.paused}</Text>
                    {` · ${size}`}
                  </>
                ) : (
                  `${pct}% · ${size}`
                )}
              </Text>
            </View>
          </View>
        </PressableScale>
        {hasActions && !selecting && !skipped ? (
          <PressableScale
            onPress={() => onOpenActions(file)}
            accessibilityRole="button"
            accessibilityLabel={transfersCopy.detailRows.fileOptions({ name: label })}
            style={styles.kebab}
          >
            <PixelIcon name="more" size={20} color={colors.textMuted} />
          </PressableScale>
        ) : null}
      </View>
      {!skipped && !done && !missing ? (
        <View style={styles.bar}>
          <ProgressBar progress={frac} tone={paused ? 'paused' : 'download'} resetKey={`${file.index}:${file.path}`} accessibilityLabel={transfersCopy.detailRows.percent({ percent: pct })} decorative />
        </View>
      ) : null}
    </View>
  );
}

export const FileListRow = memo(FileListRowBase);

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.md,
      marginBottom: spacing.sm,
      paddingHorizontal: spacing.sm,
      paddingTop: spacing.xs,
      paddingBottom: spacing.sm,
    },
    cardSkipped: { backgroundColor: 'transparent', borderStyle: 'dashed' },
    cardSelected: { borderColor: c.accent },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min },
    rowTarget: { flex: 1, minWidth: 0, minHeight: touch.min, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    glyph: { width: 28, alignItems: 'center', justifyContent: 'center' },
    main: { flex: 1, minWidth: 0 },
    name: { ...type.mono, fontSize: type.size.md, color: c.text },
    nameSkipped: { color: c.textMuted },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: spacing.xs, marginTop: spacing.xs },
    meta: { ...type.mono, fontSize: type.size.xs, color: c.textMuted, flexShrink: 1 },
    metaDone: { color: c.success },
    metaPaused: { color: c.paused },
    chipFirst: {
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
    chipFirstText: { ...type.mono, fontSize: type.size.xs, color: c.firstFg },
    kebab: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    bar: { paddingHorizontal: spacing.xs, paddingTop: spacing.xs },
  }),
);
