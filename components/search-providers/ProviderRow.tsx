import React, { useMemo } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, alpha, radius, spacing, type, touch } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { refusedSourceCopy } from '../../constants/copy';
import { PixelIcon } from '../PixelIcon';
import { PressableScale, Toggle, useNarrowText } from '../ui';
import type { ProviderInfo } from '../search/meta';

export function Monogram({ abbr, dashed, tint }: { abbr: string; dashed?: boolean; tint?: boolean }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={[styles.mono, dashed && styles.monoOff]} accessible={false} importantForAccessibility="no-hide-descendants">
      <Text style={[styles.monoText, { color: dashed ? colors.textMuted : tint ? colors.accentText : colors.text }]}>{abbr}</Text>
    </View>
  );
}

/** What the row needs from a source: search sources and subtitle sources both fit. */
export type RowProvider = Pick<ProviderInfo, 'name' | 'abbr'> & { unsafeReason?: string };

export interface ProviderRowProps {
  provider: RowProvider;
  enabled: boolean;
  /** 1-based priority in the On list; omitted for Off rows. */
  position?: number;
  note: string;
  noteTone?: 'normal' | 'warning' | 'danger' | 'accent';
  first: boolean;
  onOpen: () => void;
  onToggle: (next: boolean) => void;
  /** Set when the source needs a quick check: shows a "?" button that opens the site once. */
  onCheck?: () => void;
  /** Shows a button that opens the source in the browser, in the place of "?". */
  onOpenSite?: () => void;
  /** The note keeps every line: a sentence that says what to do is never cut. */
  wholeNote?: boolean;
  /** The source list turned this source off: the toggle can't be used. */
  locked?: boolean;
  /** Switch label for TalkBack. Search sources by default. */
  toggleLabel?: string;
  /** The row's main button and its "?" button, for a screen that hands TalkBack focus back to them. */
  rowRef?: React.Ref<any>;
  checkRef?: React.Ref<any>;
}

export function ProviderRow({ provider, enabled, position, note, noteTone = 'normal', first, onOpen, onToggle, onCheck, onOpenSite, wholeNote, locked, toggleLabel, rowRef, checkRef }: ProviderRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const noteColor = noteTone === 'accent' ? colors.accentText : noteTone === 'danger' ? colors.danger : noteTone === 'warning' ? colors.warning : colors.textMuted;
  const unsafe = !!provider.unsafeReason;
  const { width } = useWindowDimensions();
  const narrow = useNarrowText();
  const stack = narrow || width < 360;
  const { name } = provider;
  const accessibilityLabel = position === undefined
    ? (unsafe ? settingsBCopy.provider.rowUnsafe : settingsBCopy.provider.row)({ name, note })
    : (unsafe ? settingsBCopy.provider.rowRankedUnsafe : settingsBCopy.provider.rowRanked)({ name, position, note });
  return (
    <View style={[styles.row, stack && styles.stacked, !first && styles.divider]}>
      <View style={styles.details}>
        {position !== undefined ? (
          <Text style={styles.position} accessibilityElementsHidden importantForAccessibility="no">{position}</Text>
        ) : null}
        <PressableScale
          pressableRef={rowRef}
          onPress={onOpen}
          containerStyle={styles.main}
          style={styles.mainInner}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={settingsBCopy.provider.opensDetails}
        >
          <Monogram abbr={provider.abbr} dashed={!enabled} tint={enabled} />
          <View style={styles.texts}>
            <View style={[styles.nameLine, stack && styles.nameStack]}>
              <Text style={[styles.name, !enabled && { color: colors.textMuted }]} numberOfLines={stack ? undefined : 1}>{provider.name}</Text>
              {unsafe ? <View style={styles.badge}><Text style={styles.badgeText}>{settingsBCopy.provider.unsafe}</Text></View> : null}
            </View>
            <Text style={[styles.note, { color: noteColor }]} numberOfLines={stack || wholeNote ? undefined : 2}>{note}</Text>
          </View>
        </PressableScale>
      </View>
      <View style={styles.actions}>
        {onCheck ? (
          <PressableScale pressableRef={checkRef} onPress={onCheck} style={styles.check} accessibilityRole="button"
            accessibilityLabel={settingsBCopy.provider.siteCheckHint({ name: provider.name })}>
            <Text style={styles.checkText}>?</Text>
          </PressableScale>
        ) : null}
        {onOpenSite ? (
          <PressableScale pressableRef={checkRef} onPress={onOpenSite} style={[styles.check, styles.openSite]} accessibilityRole="button"
            accessibilityLabel={refusedSourceCopy.open(provider.name)}>
            <PixelIcon name="network" size={20} color={colors.text} />
          </PressableScale>
        ) : null}
        <Toggle value={enabled} onValueChange={onToggle} disabled={locked} accessibilityLabel={toggleLabel ?? settingsBCopy.provider.enableAccessibility({ name: provider.name })} />
      </View>
    </View>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', minHeight: 64, paddingHorizontal: spacing.md, gap: spacing.sm },
    divider: { borderTopWidth: 1, borderTopColor: c.border },
    stacked: { flexDirection: 'column', alignItems: 'stretch', paddingVertical: spacing.sm },
    details: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1, flexGrow: 1 },
    actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
    nameStack: { flexDirection: 'column', alignItems: 'flex-start' },
    position: { ...type.mono, minWidth: 18, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
    main: { flex: 1, minHeight: 56 },
    mainInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
    texts: { flex: 1, gap: spacing.xs },
    nameLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    name: { ...type.bodyStrong, fontSize: type.size.lg, color: c.text, flexShrink: 1 },
    note: { ...type.body, fontSize: type.size.sm },
    badge: {
      paddingHorizontal: spacing.sm - 2,
      paddingVertical: 1,
      borderRadius: radius.sm - 2,
      borderWidth: 1,
      borderColor: c.warning,
      backgroundColor: alpha(c.warning, 0.12),
    },
    badgeText: { ...type.bodyStrong, fontSize: type.size.xs, color: c.warning },
    check: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: c.accent },
    openSite: { borderColor: c.borderStrong },
    checkText: { ...type.monoBold, fontSize: type.size.xl, color: c.accentText },
    mono: {
      minWidth: 36,
      minHeight: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm + 2,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surfaceRaised,
    },
    monoOff: { backgroundColor: 'transparent', borderColor: c.borderStrong, borderStyle: 'dashed' },
    monoText: { ...type.monoBold, fontSize: type.size.sm },
  }));
