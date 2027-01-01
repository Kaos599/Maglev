import React, { memo, useEffect, useMemo, useState } from 'react';
import { I18nManager, Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import type { FoundItem } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { ThemeColors, alpha, motion, radius, spacing, type, touch } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { banners, connectionTest, foundTray } from '../../constants/copy';
import { PixelIcon, PixelIconName } from '../PixelIcon';
import { PressableScale } from '../ui';
import { useMotion } from '../ui/useMotion';
import { canSelect } from './foundBatch';
import { fileTypeOf, type FileType } from './foundList';
import { foundRowMeta } from './foundRowText';
import { useFoundSize } from './useFoundSize';
import { isProbeable } from '../../utils/foundSize';
import { isPostLink } from '../../utils/videoSites';

const TYPE_ICON: Record<FileType, PixelIconName> = {
  video: 'file-video',
  audio: 'file-audio',
  image: 'file-image',
  subtitle: 'subtitles',
  document: 'file-doc',
  archive: 'file-archive',
  app: 'file-app',
  other: 'file',
};

function PlayingBars({ color }: { color: string }) {
  const m = useMotion();
  const b1 = useSharedValue(0.45);
  const b2 = useSharedValue(0.9);
  const b3 = useSharedValue(0.6);

  useEffect(() => {
    if (m.disabled) {
      cancelAnimation(b1);
      cancelAnimation(b2);
      cancelAnimation(b3);
      return;
    }
    const ease = Easing.inOut(Easing.ease);
    b1.value = withRepeat(
      withSequence(withTiming(1, { duration: motion.loop.step, easing: ease }), withTiming(0.35, { duration: motion.loop.step, easing: ease })),
      -1,
      true,
    );
    b2.value = withRepeat(
      withSequence(withTiming(0.35, { duration: motion.loop.bob, easing: ease }), withTiming(1, { duration: motion.loop.bob, easing: ease })),
      -1,
      true,
    );
    b3.value = withRepeat(
      withSequence(withTiming(0.95, { duration: motion.loop.debridFlow, easing: ease }), withTiming(0.3, { duration: motion.loop.debridFlow, easing: ease })),
      -1,
      true,
    );
    return () => {
      cancelAnimation(b1);
      cancelAnimation(b2);
      cancelAnimation(b3);
    };
  }, [m.disabled, b1, b2, b3]);

  const s1 = useAnimatedStyle(() => ({ transform: [{ scaleY: b1.value }] }));
  const s2 = useAnimatedStyle(() => ({ transform: [{ scaleY: b2.value }] }));
  const s3 = useAnimatedStyle(() => ({ transform: [{ scaleY: b3.value }] }));

  if (m.disabled) {
    return <PixelIcon name="play" size={20} color={color} />;
  }
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={barStyles.wrap}
    >
      <Animated.View style={[barStyles.bar, { backgroundColor: color }, s1]} />
      <Animated.View style={[barStyles.bar, { backgroundColor: color }, s2]} />
      <Animated.View style={[barStyles.bar, { backgroundColor: color }, s3]} />
    </View>
  );
}

const barStyles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, height: 18 },
  bar: { width: 3, height: 16, borderRadius: 1 },
});

/** Shows which row Show led to. It holds, fades once and is gone (FoundTray). */
function RowTint({ value, style }: { value: SharedValue<number>; style: StyleProp<ViewStyle> }) {
  const fade = useAnimatedStyle(() => ({ opacity: value.value }));
  return <Animated.View pointerEvents="none" style={[style, fade]} />;
}

export interface FoundRowProps {
  item: FoundItem;
  /** The name the file will get. */
  name: string;
  userAgent: string;
  /** Position among otherwise indistinguishable streams on this page. */
  streamLabel?: string;
  /** The file is already a download in Transfers: the row says so and a tap opens it. */
  inTransfers: boolean;
  /** The device on the network this file is on, when a batch could not add it for that reason. */
  device?: string;
  /** This file or stream is playing on the page. */
  playing: boolean;
  /** The playing row is on screen, so its bars may move. */
  moving: boolean;
  /** Selection mode: the row shows a box instead of Remove, and a tap ticks it. */
  selecting: boolean;
  checked: boolean;
  /** Small, and listed all the same. */
  small: boolean;
  /** Its size came after it was listed, and does not fit the size limit. */
  outside: boolean;
  /** Found by the last Scan again, or since the list was opened. */
  fresh: boolean;
  /** Set for a moment after Show: how strong the tint behind the row is, from 1 down to 0. */
  tint?: SharedValue<number>;
  onPress: (item: FoundItem) => void;
  onLongPress: (item: FoundItem) => void;
  onRemove: (item: FoundItem) => void;
  /** Pull request builds only: "Test this download's connection" for this file. */
  onTest?: (item: FoundItem) => void;
  /** Hands out the row's pressable, for screen reader focus. */
  onNode: (id: string, node: unknown) => void;
}

/** One file. Drawn again only when something it shows changes, so a tick or a new size redraws one row. */
export const FoundRow = memo(function FoundRow({ item, name, userAgent, streamLabel, inTransfers, device, playing, moving, selecting, checked, small, outside, fresh, tint, onPress, onLongPress, onRemove, onTest, onNode }: FoundRowProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { probeStream } = useEngineActions();
  const [thumbFailed, setThumbFailed] = useState(false);
  const fileType = fileTypeOf(item);
  const installer = fileType === 'app';
  // A stream is saved from its own sheet, so it can't be ticked: it has no box and says why.
  const alone = selecting && !canSelect(item);
  const meta = foundRowMeta(item, useFoundSize(item, userAgent, probeStream), I18nManager.isRTL, streamLabel);
  const node = useMemo(() => (n: unknown) => onNode(item.id, n), [onNode, item.id]);
  // One line for both words, so a new file that is added changes the word and moves no row.
  const tag = inTransfers ? foundTray.inTransfers : fresh ? foundTray.newTag : null;
  const spoken = [
    name,
    fresh && !inTransfers && foundTray.newTag,
    meta.spoken,
    inTransfers && foundTray.inTransfers,
    playing && foundTray.playing,
    device && foundTray.needsOk(device),
    small && foundTray.smallTag,
    outside && foundTray.outsideSize,
    installer && banners.browser.installer.title,
    alone && foundTray.streamAloneSpoken,
  ].filter(Boolean).join(', ');
  return (
    <View style={styles.rowWrap}>
      {tint ? <RowTint value={tint} style={styles.tint} /> : null}
      <PressableScale
        pressableRef={node}
        onPress={() => onPress(item)}
        onLongPress={() => onLongPress(item)}
        disabled={alone}
        // Without a box it is still read out, with the reason.
        focusable
        accessibilityRole={selecting && !alone ? 'checkbox' : 'button'}
        accessibilityLabel={spoken}
        accessibilityHint={selecting || item.stream ? undefined : foundTray.holdHint}
        accessibilityState={alone ? { disabled: true } : selecting ? { checked } : undefined}
        style={styles.row}
        containerStyle={styles.rowMain}
      >
        <View style={[styles.thumb, selecting && checked && styles.thumbChecked, playing && !selecting && styles.thumbPlaying]}>
          {selecting && !alone ? (
            <PixelIcon name={checked ? 'check' : 'checkbox-empty'} size={20} color={checked ? colors.accentText : colors.textMuted} />
          ) : playing ? (
            moving ? <PlayingBars color={colors.accentText} /> : <PixelIcon name="play" size={20} color={colors.accentText} />
          ) : item.private !== true && item.kind === 'image' && isProbeable(item.url) && !thumbFailed ? (
            // Never for a private tab: Android's picture loader always uses the normal session. The same rule as a size lookup: a page must not make the app load from the person's own network.
            // Decoded at the size of the tile: whole photos for a screen of rows take hundreds of megabytes and stop the scroll.
            <Image source={{ uri: item.url }} style={styles.thumbImage} resizeMode="cover" resizeMethod="resize" onError={() => setThumbFailed(true)} />
          ) : (
            <PixelIcon name={item.stream ? 'stream' : item.id.startsWith('page-video:') && isPostLink(item.url) ? 'link' : TYPE_ICON[fileType]} size={20} color={installer ? colors.warning : colors.textMuted} />
          )}
        </View>
        <View style={styles.main}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.meta}>
            {alone ? foundTray.streamAlone : meta.text}
            {/* These two can come after the row was listed: in this line they push no other row. */}
            {small ? <Text style={styles.mark}> · {foundTray.smallTag}</Text> : null}
            {outside ? <Text style={styles.mark}> · {foundTray.outsideSize}</Text> : null}
          </Text>
          {tag ? <Text style={styles.tag}>{tag}</Text> : null}
          {device ? <Text style={styles.tag}>{foundTray.needsOk(device)}</Text> : null}
          {installer ? (
            <Text style={styles.warning}>
              {banners.browser.installer.title}. {banners.browser.installer.body}
            </Text>
          ) : null}
        </View>
      </PressableScale>
      {selecting || !onTest ? null : (
        <PressableScale
          onPress={() => onTest(item)}
          haptic="select"
          feedback="sink"
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={connectionTest.action(name)}
          style={styles.remove}
        >
          <PixelIcon name="network" size={20} color={colors.textMuted} />
        </PressableScale>
      )}
      {selecting ? null : (
        <PressableScale
          onPress={() => onRemove(item)}
          haptic="select"
          feedback="sink"
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={foundTray.remove(name)}
          style={styles.remove}
        >
          <PixelIcon name="close" size={20} color={colors.textMuted} />
        </PressableScale>
      )}
    </View>
  );
});

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    rowWrap: { flexDirection: 'row', alignItems: 'center' },
    // The same tint as a selected chip. It reaches past the row on both sides, so the icon tile sits inside it.
    tint: { ...StyleSheet.absoluteFill, left: -spacing.sm, right: -spacing.sm, borderRadius: radius.md, backgroundColor: c.selBg },
    rowMain: { flex: 1, minWidth: touch.min },
    row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    remove: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    thumb: {
      width: 40,
      height: 40,
      borderRadius: radius.md,
      backgroundColor: c.surfaceRaised,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    thumbChecked: { backgroundColor: c.selBg, borderColor: c.selBorder },
    thumbPlaying: { backgroundColor: alpha(c.accent, 0.14), borderColor: c.accent },
    thumbImage: { width: 40, height: 40 },
    // The text column takes what is left and wraps, so nothing runs off a 320 dp screen.
    main: { flex: 1, minWidth: 0 },
    name: { ...type.mono, fontSize: type.size.md, color: c.text },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted, marginTop: 2 },
    mark: { color: c.accentText },
    tag: { ...type.mono, fontSize: type.size.sm, color: c.accentText, marginTop: 2 },
    warning: { ...type.body, fontSize: type.size.sm, lineHeight: 17, color: c.warning, marginTop: 2 },
  }));
