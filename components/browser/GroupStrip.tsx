import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { I18nManager, Platform, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, contrast, radius, spacing, touch, type } from '../../constants/theme';
import { browserCopy as bc } from '../../constants/browserCopy.ts';
import { browserTabs } from '../../constants/copy';
import { haptic } from '../../constants/haptics';
import { hostOf } from '../../utils/browserUrl';
import { isBlank, type Tab, type TabGroup } from '../../utils/browser/tabs';
import type { SiteIconMap } from '../../utils/browser/siteIcons';
import { PixelIcon } from '../PixelIcon';
import { IconButton, PressableScale } from '../ui';
import { useNoticeObstacle } from '../ui/noticeObstacles';
import { GroupDot, groupTitle } from './groupParts';
import { TabIcon } from './TabIcon';
import { titleOf } from './TabSwitcher';

const G = browserTabs.groups;
/** A chip shows at most this many characters of the host. */
const CHIP_CHARS = 14;
const ICON_TARGET = 48;
const FADE = spacing.lg;
const FADE_STOPS = [1, 0.8, 0.45, 0.12, 0];

export interface GroupStripProps {
  group: TabGroup;
  seamless?: boolean;
  /** The group's tabs, in group order. */
  tabs: Tab[];
  activeId: string;
  icons: SiteIconMap;
  showIcons?: boolean;
  activeButtonRef?: React.Ref<React.ComponentRef<typeof View>>;
  onClose?: (id: string) => void;
  onSelect: (id: string) => void;
  onOpenGroup: () => void;
  onNewTab: () => void;
}

function insideFades(slot: { x: number; width: number }, offset: number, viewport: number, inset: number = FADE) {
  return slot.x >= offset + inset && slot.x + slot.width <= offset + viewport - inset;
}

const chipText = (t: Tab): string => {
  const host = isBlank(t) ? browserTabs.switcher.blankTitle : hostOf(t.url) || t.url;
  return host.length > CHIP_CHARS ? `${host.slice(0, CHIP_CHARS - 1)}…` : host;
};

/**
 * The screen derives the strip from the tab on screen after every change (`activeGroup`), never from one handler,
 * so it is gone the moment the tab on screen is not in a group.
 */
export function GroupStrip({
  group, tabs, activeId, icons, showIcons, seamless, activeButtonRef, onClose, onSelect, onOpenGroup, onNewTab,
}: GroupStripProps) {
  const { colors } = useTheme();
  const groupColor = colors.groups[group.color];
  const s = useMemo(() => makeStyles(colors), [colors]);
  const bar = useRef<React.ComponentRef<typeof View>>(null);
  useNoticeObstacle(bar, (y, h) => ({ top: y, bottom: y + h }), String(showIcons));
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const viewport = useRef(0);
  const focused = useRef<string | null>(null);
  const offset = useRef(0);
  const androidLTR = showIcons && Platform.OS === 'android' && !I18nManager.isRTL;
  const mirrorIcons = showIcons && Platform.OS === 'android' && I18nManager.isRTL;
  const deferred = useRef(false);
  const touchClose = useRef<{ tab: string; finger: number } | null>(null);
  const slots = useRef(new Map<string, { index: number; x: number; width: number }>());

  const dragged = useRef(false);
  const pending = useRef<number | null>(null);
  const cancelReveal = useCallback(() => {
    if (pending.current !== null) cancelAnimationFrame(pending.current);
    pending.current = null;
  }, []);

  // Host chips and icons have different scroll views. Wait for the new view's own measurements.
  const attachScroll = useCallback((node: React.ComponentRef<typeof ScrollView> | null) => {
    cancelReveal();
    dragged.current = false;
    scroll.current = node;
    viewport.current = 0;
    offset.current = 0;
    slots.current.clear();
    deferred.current = false;
    touchClose.current = null;
    focused.current = null;
  }, [cancelReveal]);

  // A new selection has the same size, so Android may not send a second layout event.
  const reveal = useCallback(() => {
    if (dragged.current || pending.current !== null) return;
    const slot = slots.current.get(activeId);
    deferred.current = !!focused.current && focused.current !== activeId;
    if (deferred.current || !slot || !viewport.current) return;
    const left = offset.current + FADE;
    const end = slot.x + slot.width;
    if (insideFades(slot, offset.current, viewport.current)) return;
    // A second activation may arrive before Android reports the first scroll.
    offset.current = Math.max(0, slot.x < left ? slot.x - FADE : end + FADE - viewport.current);
    scroll.current?.scrollTo({ x: offset.current, animated: false });
  }, [activeId]);

  useLayoutEffect(() => {
    if (!showIcons) return;
    // Closing can move a surviving tab before Android delivers its next layout.
    const order = new Map(tabs.map((t, i) => [t.id, I18nManager.isRTL ? tabs.length - 1 - i : i]));
    for (const [id, slot] of slots.current) if (order.get(id) !== slot.index) slots.current.delete(id);
    if (focused.current && !order.has(focused.current)) focused.current = null;
  }, [showIcons, tabs]);
  useLayoutEffect(() => {
    dragged.current = false;
    reveal();
    return cancelReveal;
  }, [reveal, cancelReveal]);

  function measureViewport(event: LayoutChangeEvent) {
    if (viewport.current === event.nativeEvent.layout.width) return;
    const slot = slots.current.get(activeId);
    // Android reports layout and scroll in separate floats. Their edges can differ by a fraction of a pixel.
    if (slot && insideFades(slot, offset.current, viewport.current, FADE - 0.01)) dragged.current = false;
    viewport.current = event.nativeEvent.layout.width;
    reveal();
  }

  return (
    <View ref={showIcons ? bar : undefined} collapsable={false} style={[s.bar, showIcons && s.iconBar, seamless && s.seamless]} testID="group-strip">
      <PressableScale
        onPress={() => {
          haptic('select');
          onOpenGroup();
        }}
        accessibilityRole="button"
        accessibilityLabel={G.stripGroupLabel(group.name, tabs.length)}
        focusRingOffset={showIcons ? -2 : undefined}
        style={showIcons ? s.overview : s.groupButton}
      >
        {showIcons ? (
          <>
            <View style={s.up}>
              <PixelIcon name="chevron-down" size={20} color={groupColor} />
            </View>
            <Text style={[s.count, { color: contrast(groupColor, colors.bg) >= 4.5 ? groupColor : colors.text }]}
              numberOfLines={1} adjustsFontSizeToFit>
              {tabs.length}
            </Text>
          </>
        ) : (
          <>
            <GroupDot group={group} />
            <Text style={s.groupName} numberOfLines={1}>
              {groupTitle(group, tabs.length)}
            </Text>
          </>
        )}
      </PressableScale>
      <ScrollView
        key={showIcons ? 'icons' : 'hosts'}
        ref={attachScroll}
        horizontal
        showsHorizontalScrollIndicator={!!showIcons}
        onScroll={showIcons ? (event) => {
          offset.current = event.nativeEvent.contentOffset.x;
        } : undefined}
        onScrollBeginDrag={androidLTR ? () => {
          // A deliberate swipe supersedes even a late layout or deferred blur.
          dragged.current = true;
          deferred.current = false;
          cancelReveal();
        } : undefined}
        scrollEventThrottle={16}
        scrollsChildToFocus
        keyboardShouldPersistTaps={showIcons ? 'handled' : undefined}
        onLayout={showIcons ? measureViewport : undefined}
        contentContainerStyle={mirrorIcons ? [s.icons, s.mirroredRow] : showIcons ? s.icons : s.chips}
        style={mirrorIcons ? [s.scroll, s.physicalScroll] : s.scroll}
      >
        {tabs.map((t, index) => {
          const active = t.id === activeId;
          const host = isBlank(t) ? '' : hostOf(t.url);
          const title = titleOf(t);
          const label = host && host !== title ? bc.itemWithDetails({ title, details: host }) : title;
          const canClose = showIcons && active && !!onClose;
          const name = showIcons ? bc.tabs.position({ title: label, position: index + 1, count: tabs.length }) : label;
          return (
            <PressableScale
              key={t.id}
              onTouchStart={showIcons ? (event) => {
                touchClose.current = canClose ? { tab: t.id, finger: event.nativeEvent.identifier } : null;
              } : undefined}
              onPress={(event) => {
                if (active) {
                  // An inactive touch must never become Close mid-gesture. Keyboard clicks have no touch id.
                  const finger = event?.nativeEvent?.identifier;
                  if (finger != null && (touchClose.current?.tab !== t.id || touchClose.current.finger !== finger)) return;
                  if (canClose) onClose(t.id);
                  return;
                }
                haptic('select');
                onSelect(t.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={canClose ? browserTabs.switcher.closeTabLabel(name) : name}
              onLayout={showIcons ? (event) => {
                const { x, width } = event.nativeEvent.layout;
                slots.current.set(t.id, { index: I18nManager.isRTL ? tabs.length - 1 - index : index, x, width });
                if (!active || dragged.current) return;
                cancelReveal();
                // Fabric can dispatch scrollTo before Android mounts the wider row,
                // clamping the new last tab to the previous end.
                const overflowTail = index === tabs.length - 1 && x + width + FADE > viewport.current;
                if (androidLTR && overflowTail) {
                  pending.current = requestAnimationFrame(() => {
                    pending.current = null;
                    reveal();
                  });
                } else reveal();
              } : undefined}
              pressableRef={showIcons && active ? activeButtonRef : undefined}
              onFocus={showIcons ? () => { focused.current = t.id; } : undefined}
              onBlur={showIcons ? () => {
                if (focused.current !== t.id) return;
                focused.current = null;
                if (deferred.current) queueMicrotask(reveal);
              } : undefined}
              focusRingOffset={showIcons ? -2 : undefined}
              accessibilityState={{ selected: active }}
              containerStyle={mirrorIcons ? s.rtlIcon : undefined}
              style={showIcons ? s.iconTarget : s.chipTarget}
            >
              {showIcons ? (
                <>
                  <View pointerEvents="none" style={[s.tile, active && s.selected]}>
                    <TabIcon tab={t} icons={icons} />
                  </View>
                  {canClose ? (
                    <View pointerEvents="none" testID="group-strip-close" style={s.close}>
                      <PixelIcon name="close" size={16} color={colors.text} />
                    </View>
                  ) : null}
                </>
              ) : (
                <View style={[s.chip, active && s.chipActive]}>
                  <Text style={[s.chipText, active && { color: colors.text }]} numberOfLines={1}>
                    {chipText(t)}
                  </Text>
                </View>
              )}
            </PressableScale>
          );
        })}
      </ScrollView>
      {showIcons && [true, false].map((start) => {
        const left = start !== !!I18nManager.isRTL;
        const id = start ? 'groupStart' : 'groupEnd';
        return (
          <View key={id} testID="group-strip-fade" pointerEvents="none" importantForAccessibility="no-hide-descendants"
            style={[s.fade, start ? s.start : s.end]}>
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id={id} x1={left ? '0' : '1'} x2={left ? '1' : '0'} y1="0" y2="0">
                  {FADE_STOPS.map((opacity, i) => (
                    <Stop key={i} offset={i / (FADE_STOPS.length - 1)} stopColor={colors.bg} stopOpacity={opacity} />
                  ))}
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={`url(#${id})`} />
            </Svg>
          </View>
        );
      })}
      <IconButton icon="plus" accessibilityLabel={G.newTabInLabel(group.name)} onPress={onNewTab} />
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 48,
      // The tab bar's colour: the strip sits right above it.
      backgroundColor: c.bg,
      borderTopWidth: 1,
      borderTopColor: c.border,
      paddingLeft: spacing.xs,
    },
    seamless: { borderTopWidth: 0 },
    iconBar: { height: ICON_TARGET + spacing.sm, paddingLeft: 0, paddingEnd: spacing.xs },
    overview: { width: ICON_TARGET, height: ICON_TARGET, alignItems: 'center', justifyContent: 'center' },
    up: { transform: [{ rotate: '180deg' }] },
    count: { ...type.monoBold, fontSize: type.size.sm, maxHeight: 26 },
    // Android shifts RTL scroll content on growth. Mirror the row visually
    // while keeping native offsets physical and accessibility order unchanged.
    physicalScroll: { direction: 'ltr' },
    mirroredRow: { direction: 'ltr', flexDirection: 'row-reverse', flexGrow: 1 },
    rtlIcon: { direction: 'rtl' },
    icons: { alignItems: 'center', paddingHorizontal: FADE },
    fade: { position: 'absolute', width: FADE, top: 0, bottom: 0 },
    start: { start: ICON_TARGET },
    end: { end: touch.min + spacing.xs },
    tile: {
      width: spacing.huge, height: spacing.huge, alignItems: 'center', justifyContent: 'center',
      borderWidth: 1, borderRadius: radius.md, borderColor: c.borderStrong, backgroundColor: c.surface,
    },
    // Grey, not the accent: the tab bar right below already uses that for where you are.
    selected: { borderWidth: 1.5, borderColor: c.text },
    close: {
      position: 'absolute', top: 0, end: 0, width: 18, height: 18, borderRadius: radius.sm,
      alignItems: 'center', justifyContent: 'center', backgroundColor: c.border,
    },
    iconTarget: { width: ICON_TARGET, height: ICON_TARGET, alignItems: 'center', justifyContent: 'center' },
    groupButton: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min, maxWidth: 120, paddingHorizontal: spacing.sm },
    groupName: { ...type.bodyStrong, fontSize: type.size.sm, color: c.text, flexShrink: 1 },
    scroll: { flex: 1 },
    chips: { alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.xs },
    chipTarget: { minWidth: touch.min, minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
    chip: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm, borderWidth: 1, borderColor: c.borderStrong },
    chipActive: { borderColor: c.text },
    chipText: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
  });
