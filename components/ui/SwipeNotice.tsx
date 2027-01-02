import { commonCopy } from '../../constants/commonCopy.ts';
import React, { useLayoutEffect, useRef } from 'react';
import { useWindowDimensions, type TextProps, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { motion } from '../../constants/theme';
import { swipeDismisses } from '../../utils/viewNotice';
import { useMotion } from './useMotion';

const keys = new WeakMap<object, number>();
// A Files sheet can reopen during the exit and mount the same Undo again.
const accepted = new WeakSet<object>();
let sequence = 0;

interface SwipeNoticeProps {
  identity: object;
  onDismiss: () => void;
  onAccessibilityDismiss?: () => void;
  onAccept?: () => void;
  style?: StyleProp<ViewStyle>;
  children: (guard: (action: () => void) => () => void, dismissNow: () => void) => React.ReactNode;
}

/** A new occurrence gets its own native gesture, even if it has the same words and action. */
export function SwipeNotice({ identity, ...props }: SwipeNoticeProps) {
  let key = keys.get(identity);
  if (key === undefined) {
    key = ++sequence;
    keys.set(identity, key);
  }
  return <SwipeNoticeGesture key={key} identity={identity} {...props} />;
}

type NoticeTitleAccessibility = Pick<TextProps, 'accessible' | 'accessibilityActions' | 'onAccessibilityAction'>;

/** Put the dismiss action on the words so sibling buttons retain their own TalkBack focus. */
export function noticeDismissAccessibility(onDismiss?: () => void): NoticeTitleAccessibility {
  if (!onDismiss) return {};
  return {
    accessible: true,
    accessibilityActions: [{ name: 'dismiss', label: commonCopy.actions.dismiss }],
    onAccessibilityAction: (e) => { if (e.nativeEvent.actionName === 'dismiss') onDismiss(); },
  };
}

function SwipeNoticeGesture({ identity, onDismiss, onAccessibilityDismiss, onAccept, style, children }: SwipeNoticeProps) {
  const { width } = useWindowDimensions();
  const { disabled, base, easing } = useMotion();
  const x = useSharedValue(0);
  const [exiting, setExiting] = React.useState(() => accepted.has(identity));
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Android may have queued the press before the subtree was hidden or replaced.
  const guard = (action: () => void) => () => {
    if (mounted.current && !accepted.has(identity)) action();
  };
  // Dismiss and a queued button press can arrive before React removes the old button.
  const dismissNow = guard(() => {
    accepted.add(identity);
    (onAccessibilityDismiss ?? onDismiss)();
  });
  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    onUpdate: (e) => {
      if (mounted.current && !disabled && !accepted.has(identity) && Math.abs(e.translationX) > Math.abs(e.translationY)) {
        x.value = e.translationX;
      }
    },
    onDeactivate: (e) => {
      if (!mounted.current || accepted.has(identity)) return;
      if (e.canceled || !swipeDismisses(e.translationX, e.velocityX) || Math.abs(e.translationX) <= Math.abs(e.translationY)) {
        x.value = disabled ? 0 : withTiming(0, { duration: base, easing });
        return;
      }
      accepted.add(identity);
      onAccept?.();
      if (disabled) {
        onDismiss();
        return;
      }
      setExiting(true);
      x.value = withTiming(Math.sign(e.translationX) * width, { duration: motion.duration.exit, easing });
      // A completed swipe still dismisses its own notice if its host closes during the exit.
      setTimeout(onDismiss, motion.duration.exit);
    },
  });
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[style, animatedStyle]}
        pointerEvents={exiting ? 'none' : 'auto'}
        importantForAccessibility={exiting ? 'no-hide-descendants' : 'auto'}
      >
        {children(guard, dismissNow)}
      </Animated.View>
    </GestureDetector>
  );
}
