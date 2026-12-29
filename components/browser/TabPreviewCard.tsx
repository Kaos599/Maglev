import React, { useMemo } from 'react';
import { StyleSheet, Text, useWindowDimensions, View, type PressableProps } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { browserTabs } from '../../constants/copy';
import { hostOf } from '../../utils/browserUrl';
import { isBlank, type Tab } from '../../utils/browser/tabs';
import { PixelIcon } from '../PixelIcon';
import { IconButton, PressableScale } from '../ui';

/** Omit raw addresses if a page has neither a title nor a readable host. */
export function previewTitle(tab: Tab): string {
  const title = tab.title?.trim();
  // Before the document title arrives Android may report the entire address, including credentials.
  if (title && title !== tab.url && !/(?:[a-z][\w+.-]*:)?\/\/|^\S+\.\S+[/?#]|^(?:file|data|blob|about|javascript):/i.test(title)) return title;
  return isBlank(tab) ? browserTabs.switcher.blankTitle : hostOf(tab.url) || browserTabs.switcher.blankTitle;
}

/** The switcher and drag targets must measure the same slots. */
export function tabGrid(width: number, fontScale: number) {
  const columns = fontScale >= 2 || width / Math.max(1, fontScale) < 280 ? 1 : 2;
  return {
    columns,
    cardWidth: (width - spacing.md * 2 - spacing.sm * (columns - 1)) / columns,
    rowHeight: columns === 1 ? Math.round(56 * Math.max(1, fontScale)) : Math.round(208 * Math.max(1, fontScale)),
  };
}

export interface TabPreviewContentProps {
  tab: Tab;
  icon: React.ReactNode;
  compact?: boolean;
  preview?: React.ReactNode;
  checked?: boolean;
}

export function TabPreviewContent({ tab, icon, preview, checked, compact = false }: TabPreviewContentProps) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const title = previewTitle(tab);
  const host = isBlank(tab) ? '' : hostOf(tab.url);
  const narrow = useWindowDimensions().width < 350;
  return (
    <>
      <View style={[s.summary, compact && s.summaryCompact, checked !== undefined && s.selectable]}>
        {checked !== undefined && <PixelIcon name={checked ? 'select' : 'checkbox-empty'} size={20} color={checked ? colors.accentText : colors.textMuted} />}
        {(compact || !narrow) && icon ? <View style={compact ? undefined : s.site}>{icon}</View> : null}
        <Text style={s.title} numberOfLines={1}>{title}</Text>
      </View>
      {!compact && <View style={s.preview} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Text style={s.host} numberOfLines={2}>{host || title}</Text>
        {preview}
        {narrow && icon ? <View style={[s.site, s.corner]}>{icon}</View> : null}
      </View>}
    </>
  );
}

export interface TabPreviewCardProps extends TabPreviewContentProps {
  active: boolean;
  onSelect: () => void;
  onClose: () => void;
  onMore: () => void;
  moreLabel: string;
  accessibilityActions?: PressableProps['accessibilityActions'];
  onAccessibilityAction?: PressableProps['onAccessibilityAction'];
  mainRef?: (node: any) => void;
  moreRef?: (node: any) => void;
  onLongPress?: () => void;
  delayLongPress?: number;
}

/** Existing site identities are local. Opening a card never loads a page for its preview. */
export function TabPreviewCard({ tab, icon, preview, compact, active, onSelect, onClose, onMore, moreLabel,
  accessibilityActions, onAccessibilityAction, mainRef, moreRef, onLongPress, delayLongPress }: TabPreviewCardProps) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const title = previewTitle(tab);
  const host = isBlank(tab) ? '' : hostOf(tab.url);
  return (
    <View style={[s.card, compact && s.cardCompact, active && s.active]}>
      <PressableScale onPress={onSelect} onLongPress={onLongPress} delayLongPress={delayLongPress}
        accessibilityRole="button" accessibilityLabel={host && host !== title ? `${title}, ${host}` : title}
        accessibilityState={{ selected: active }} accessibilityActions={accessibilityActions} onAccessibilityAction={onAccessibilityAction}
        pressableRef={mainRef} style={[s.main, compact && s.mainCompact]}>
        <TabPreviewContent tab={tab} icon={icon} preview={preview} compact={compact} />
      </PressableScale>
      <View style={[s.controls, compact && s.compactControls]}>
        <IconButton icon="more" accessibilityLabel={moreLabel} size={24} color={colors.textMuted} pressableRef={moreRef} onPress={onMore} />
        <View pointerEvents="none" accessible={false} style={s.divider} />
        <IconButton icon="close" size={24} accessibilityLabel={browserTabs.switcher.closeTabLabel(title)} onPress={onClose} />
      </View>
    </View>
  );
}

const makeStyles = perTheme((c: ThemeColors) => StyleSheet.create({
  card: { flex: 1, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, overflow: 'hidden' },
  cardCompact: { flexDirection: 'row', alignItems: 'center' },
  active: { borderWidth: 2, borderColor: c.accent },
  main: { flex: 1 },
  mainCompact: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  preview: { flex: 1, minHeight: 72, marginHorizontal: spacing.xs, marginBottom: spacing.xs, borderRadius: radius.sm, backgroundColor: c.surfaceRaised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  summary: { flexDirection: 'row', alignItems: 'center', height: touch.min, paddingStart: spacing.xs, paddingEnd: touch.min * 2 },
  summaryCompact: { flex: 1, minWidth: 0, gap: spacing.xs, height: '100%', paddingEnd: spacing.xs },
  selectable: { paddingEnd: spacing.sm, gap: spacing.xs },
  site: { width: 16, height: 16, marginEnd: spacing.xs, alignItems: 'center', justifyContent: 'center', transform: [{ scale: 0.5 }] },
  corner: { position: 'absolute', end: 0, bottom: spacing.xs },
  title: { ...type.bodyStrong, flexShrink: 1, fontSize: type.size.sm, color: c.text },
  host: { ...type.body, paddingHorizontal: spacing.sm, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
  controls: { position: 'absolute', top: 0, end: 0, flexDirection: 'row' },
  divider: { position: 'absolute', start: touch.min, top: (touch.min - 18) / 2, width: 1, height: 18, backgroundColor: c.borderStrong, opacity: 0.5 },
  compactControls: { position: 'relative' },
}));
