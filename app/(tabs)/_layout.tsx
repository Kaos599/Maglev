import { tabsCopy } from '../../constants/copy';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Animated, BackHandler, Platform, StyleSheet, ToastAndroid, View } from 'react-native';
import { useFocusRing } from '../../components/ui/useFocusRing';
import { DebugPressable as Pressable } from '../../components/ui/DebugPressable';
import { Tabs, useFocusEffect } from 'expo-router';
import type { BottomTabBarButtonProps } from 'expo-router/build/layouts/Tabs';
import { useTabBarHeight, useTabBarStyle } from '../../components/tabBarStyle';
import { haptic } from '../../constants/haptics';
import { PixelIcon, PixelIconName } from '../../components/PixelIcon';
import { PrepareTabs } from '../../components/tabs/PrepareTabs';
import { TabGlyph, useTabMove } from '../../components/tabs/TabGlyph';
import { TAB_GLYPHS, type TabGlyphName } from '../../components/tabs/tabGlyphs';
import { tabSpokenName, visibleTabs, type TabId } from '../../components/tabs/tabPrefs';
import { useTabPrefs } from '../../components/tabs/tabPrefsStore';
import { PRESS_SINK, animateTo, useReduceMotion } from '../../components/motion';
import { useTheme } from '../../context/ThemeContext';
import { useAssistantPrefs } from '../../utils/prefs/assistantApp';
import { ThemeColors, fontFamily, motion, spacing, type, withAlpha } from '../../constants/theme';
import { badgeLabel, useFeedsNewCount } from '../../utils/feeds';
import { startFeedsBadge } from '../../utils/feedsBadgeStart';
import { useUnseenReply } from '../../utils/assistantApp/unseenReply';

const PILL_W = 56;
const PILL_H = 28;
const ICON = 20;
/** The tabs share one row of fixed width, so past this the labels would touch or be cut. The icon names the tab as well. */
const LABEL_MAX_SCALE = 1.15;

type TabIcon = PixelIconName | TabGlyphName;
type TabButtonProps = BottomTabBarButtonProps & { icon: TabIcon; title: string; showName: boolean; badge?: number; dot?: boolean };

/**
 * The whole tab: pill, icon and label. With Show tab names off there is no label, only the spoken
 * name. It replaces the library's default button, which is a
 * PlatformPressable with a borderless Android ripple (the "pulse" on every press), and it
 * ignores `children`, because the library renders `tabBarIcon` twice and swaps the two copies
 * with a hard opacity flip, so an animation inside `tabBarIcon` never plays.
 *
 * Motion, all on the native driver and only on press or focus change:
 * - press: icon and pill sink 2 px (120 ms down, 160 ms back), instead of a ripple
 * - focus: the pill grows out from the centre while the icon and label crossfade to the
 *   active look (180 ms), and the icon plays its one signature move (components/tabs, 220 ms)
 */
function TabButton({
  icon,
  title,
  showName,
  badge,
  dot,
  // Library props this button does not use: no ripple, no hover, no fade, own children.
  children: _children,
  href: _href,
  android_ripple: _ripple,
  pressColor: _pressColor,
  pressOpacity: _pressOpacity,
  hoverEffect: _hoverEffect,
  ref: _ref,
  style,
  onPressIn,
  onPressOut,
  onLongPress,
  onFocus,
  onBlur,
  ...rest
}: TabButtonProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const reduce = useReduceMotion();
  const ring = useFocusRing({ onFocus, onBlur, offset: -2, borderRadius: 8 });
  const focused = rest['aria-selected'] === true;
  // Every tab has a signature move; a plain pixel icon is the fallback for any future tab without one.
  const hasGlyph = icon in TAB_GLYPHS;
  const badgeText = badgeLabel(badge ?? 0);
  const a11yLabel = tabSpokenName(title, rest['aria-label'], badgeText ? badge : undefined, dot);

  const focus = useRef(new Animated.Value(focused ? 1 : 0)).current;
  const sink = useRef(new Animated.Value(0)).current;
  const move = useTabMove(focused, reduce);

  const anim = useRef({
    off: focus.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    pillScaleX: focus.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }),
    sinkY: sink.interpolate({ inputRange: [0, 1], outputRange: [0, PRESS_SINK] }),
  }).current;

  useEffect(() => {
    animateTo(focus, focused ? 1 : 0, motion.duration.focus, reduce);
  }, [focused, reduce, focus]);

  return (
    <Pressable
      {...rest}
      aria-label={a11yLabel}
      style={[style, styles.button, ring.focusStyle]}
      onFocus={ring.onFocus}
      onBlur={ring.onBlur}
      onPressIn={(e) => {
        animateTo(sink, 1, motion.duration.press, reduce);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        animateTo(sink, 0, motion.duration.release, reduce);
        onPressOut?.(e);
      }}
      onLongPress={(e) => {
        // An icon alone may not say where it goes, so holding it shows the name. A system toast, not an app notice:
        // a notice would replace the Undo of a removal that is still on screen.
        if (!showName && Platform.OS === 'android') ToastAndroid.show(title, ToastAndroid.SHORT);
        onLongPress?.(e);
      }}
    >
      <Animated.View style={[styles.iconWrap, { transform: [{ translateY: anim.sinkY }] }]}>
        <Animated.View style={[styles.pill, { opacity: focus, transform: [{ scaleX: anim.pillScaleX }] }]} />
        <View style={styles.glyph}>
          <Animated.View style={{ opacity: anim.off }}>
            {hasGlyph ? (
              <TabGlyph name={icon as TabGlyphName} color={colors.textMuted} progress={move} />
            ) : (
              <PixelIcon name={icon as PixelIconName} size={ICON} color={colors.textMuted} />
            )}
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: focus }]}>
            {hasGlyph ? (
              <TabGlyph name={icon as TabGlyphName} color={colors.accentText} progress={move} />
            ) : (
              <PixelIcon name={icon as PixelIconName} size={ICON} color={colors.accentText} />
            )}
          </Animated.View>
        </View>
        {badgeText ? (
          <View style={styles.badge} pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <Animated.Text numberOfLines={1} allowFontScaling={false} style={styles.badgeText}>
              {badgeText}
            </Animated.Text>
          </View>
        ) : dot && !focused ? (
          <View style={styles.dot} pointerEvents="none" importantForAccessibility="no-hide-descendants" />
        ) : null}
      </Animated.View>
      {/* Bold sits in flow (it is the wider of the two) so the regular copy always fits over it. */}
      {showName ? (
        <View style={styles.labelWrap}>
          <Animated.Text numberOfLines={1} maxFontSizeMultiplier={LABEL_MAX_SCALE} style={[styles.label, styles.labelOn, { opacity: focus }]}>
            {title}
          </Animated.Text>
          <Animated.Text numberOfLines={1} maxFontSizeMultiplier={LABEL_MAX_SCALE} style={[styles.label, styles.labelOff, { opacity: anim.off }]}>
            {title}
          </Animated.Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function TabLayout() {
  const tabBarStyle = useTabBarStyle();
  const barHeight = useTabBarHeight();

  const assistant = useAssistantPrefs();
  const prefs = useTabPrefs();
  const feedsNew = useFeedsNewCount();
  const unseenReply = useUnseenReply();
  // Count from stored data now, and again when the app returns to the foreground.
  useEffect(() => startFeedsBadge(), []);

  const tab = (name: string, title: string, icon: TabIcon, hidden = false, freeze = false, badge = 0, dot = false) => (
    <Tabs.Screen
      name={name}
      activityEnabled={freeze}
      options={
        hidden
          ? // href null removes the tab entirely (Settings > Assistant off). expo-router throws if
            // href and tabBarButton are set together (TabsClient processScreens), so a hidden tab has no button.
            { href: null, title }
          : {
              title,
              tabBarAccessibilityLabel: title,
              // TabButton draws the icon and label itself (see the note on TabButton).
              tabBarButton: (props) => <TabButton {...props} icon={icon} title={title} showName={prefs.showNames} badge={badge} dot={dot} />,
            }
      }
    />
  );

  // One Tabs.Screen per tab, rendered in the saved order (the bar follows child order). A tab that
  // is off, or the Assistant while Settings > Assistant is off, has href null and no button.
  const shown = visibleTabs(prefs, { assistantEnabled: assistant.enabled });
  const screens: Record<TabId, React.ReactElement> = {
    index: tab('index', tabsCopy.names.index, 'tab-transfers', !shown.includes('index')),
    search: tab('search', tabsCopy.names.search, 'tab-search', !shown.includes('search')),
    feeds: tab('feeds', tabsCopy.names.feeds, 'tab-feeds', !shown.includes('feeds'), true, feedsNew),
    settings: tab('settings', tabsCopy.names.settings, 'tab-settings', !shown.includes('settings'), true),
    assistant: tab('assistant', tabsCopy.names.assistant, 'tab-assistant', !shown.includes('assistant'), false, 0, unseenReply),
    browse: tab('browse', tabsCopy.names.browse, 'tab-browse', !shown.includes('browse')),
  };

  // If the tab being shown is turned off, go to Transfers. Only a change of the bar triggers this,
  // so a hidden tab opened on purpose (Search from the + menu) is left alone.
  const current = useRef<{ name: string; go: (name: string) => void; has: (name: string) => boolean } | null>(null);
  const was = useRef<TabId[]>(shown);
  useEffect(() => {
    const open = current.current;
    if (open && was.current.includes(open.name as TabId) && !shown.includes(open.name as TabId)) open.go('index');
    was.current = shown;
  }, [shown.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // Issue #77: Back on any tab other than Transfers goes to Transfers instead of leaving the app.
  // Found by name, so it holds when the user reorders or hides tabs (the router's own back goes to the
  // first tab in the saved order, and expo-router does not pass initialRouteName to Tabs). Registered
  // only while the tab bar is focused, so stack screens on top (Settings pages, a download's details,
  // the browser) keep their own Back. On Transfers this returns false: its own handler clears a
  // selection first, then Android leaves the app as usual.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        const open = current.current;
        if (!open || open.name === 'index') return false;
        open.go('index');
        return true;
      });
      return () => sub.remove();
    }, []),
  );

  const isOpen = useCallback((name: string) => current.current?.has(name) ?? false, []);

  return (
    <>
    <Tabs
      screenListeners={({ route, navigation }) => ({
        tabPress: () => haptic('select'),
        focus: () => {
          current.current = {
            name: route.name,
            go: (name) => navigation.navigate(name as never),
            has: (name) => navigation.getState().routes.some((r: { name: string }) => r.name === name),
          };
        },
      })}
      screenOptions={{
        // A tab renders (and its route module loads) only when first opened, or when PrepareTabs asks for it. This is already the
        // default (createBottomTabNavigator passes lazyByDefault: true); set so it cannot regress.
        lazy: true,
        // freezeOnBlur is deprecated with no effect in Expo Router 58 (bottom-tabs/types.d.ts;
        // ScreenFallback passes freezeOnBlur: false). Hidden tabs are frozen with React Activity
        // instead, per tab, through `activityEnabled` below.
        headerShown: false,
        tabBarStyle,
        tabBarItemStyle: { height: barHeight, justifyContent: 'center' },
      }}
    >
      {/*
        React Activity (activityEnabled): a hidden tab keeps its state, its effects are cleaned up
        and its renders drop to idle priority; coming back re-runs its effects.
        Not for Transfers (its list must be current the moment it shows), Search (its search effect
        would run the search again on return; UntilOpened holds it only until its first open) or Assistant (a running turn keeps streaming and
        updating its steps while another tab is open).
      */}
      {prefs.order.map((id) => screens[id])}
    </Tabs>
    <PrepareTabs shown={shown} isOpen={isOpen} />
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    // Overrides the library's top-aligned, padded column so the content centres in the bar.
    button: { justifyContent: 'center', alignItems: 'center', padding: 0 },
    iconWrap: { alignItems: 'center', justifyContent: 'center', width: PILL_W, height: PILL_H },
    pill: {
      position: 'absolute',
      width: PILL_W,
      height: PILL_H,
      borderRadius: 8, // design-exception: half of the fixed 16 px badge height
      backgroundColor: withAlpha(c.accent, 0.16),
    },
    // Neutral pill (text on bg) so lime stays with the active tab. Sits on the icon's top-right.
    badge: {
      position: 'absolute',
      top: -4,
      right: 2,
      minWidth: 16,
      height: 16,
      paddingHorizontal: spacing.xs,
      borderRadius: 8, // design-exception: half of the fixed 16 px badge height
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.text,
    },
    // A small square dot: a reply is waiting in the Assistant.
    dot: { position: 'absolute', top: -2, right: 6, width: 8, height: 8, backgroundColor: c.accent },
    badgeText: { fontSize: 10, lineHeight: 12, fontFamily: fontFamily.bodyStrong, color: c.bg, fontVariant: ['tabular-nums'] }, // design-exception: badge text in a fixed 16 px badge
    glyph: { width: ICON, height: ICON },
    labelWrap: { marginTop: spacing.xs, alignItems: 'center' },
    label: { fontSize: type.size.xs, textAlign: 'center' },
    labelOn: { fontFamily: fontFamily.bodyStrong, color: c.text },
    labelOff: { position: 'absolute', left: 0, right: 0, top: 0, fontFamily: fontFamily.body, color: c.textMuted },
  });

export { ErrorBoundary } from '../../components/ErrorScreen';
