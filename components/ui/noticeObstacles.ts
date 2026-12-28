/**
 * Keeps the app's one notice and what floats at the bottom of a screen apart. A bar (the selection bar, the group strip)
 * tells where it is and the notice sits above it. A button (the add button, the Found button) moves up instead, so the
 * notice keeps its place. Nothing is measured while no notice is up.
 */
import { useEffect, useRef, useSyncExternalStore, type RefObject, type ComponentRef } from 'react';
import type { View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { spacing } from '../../constants/theme';
import { liftOverNotice } from '../../utils/viewNotice';
import { useMotion } from './useMotion';

/** Top and bottom edges in window coordinates. */
export interface ObstacleEdges {
  top: number;
  bottom: number;
}

type Read = (report: (edges: ObstacleEdges | null) => void) => void;

const obstacles = new Set<Read>();
const listeners = new Set<() => void>();

/** Something registered, left or moved. */
export function noticeObstaclesChanged(): void {
  listeners.forEach((l) => l());
}

export function onNoticeObstaclesChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function noticeObstacleReads(): Read[] {
  return [...obstacles];
}

/**
 * Registers the view in `ref` while its screen is the one in front. `edges` turns the view's place in the window into
 * the part to keep clear (null: nothing is drawn). `moved` is any value that changes when that part does.
 */
export function useNoticeObstacle(
  ref: RefObject<ComponentRef<typeof View> | null>,
  edges: (y: number, height: number) => ObstacleEdges | null,
  moved: string,
): void {
  const focused = useIsFocused();
  const latest = useRef(edges);
  latest.current = edges;
  useEffect(() => {
    if (!focused) return;
    const read: Read = (report) => {
      if (!ref.current) return report(null);
      ref.current.measureInWindow((_x, y, _w, h) => report(latest.current(y, h)));
    };
    obstacles.add(read);
    noticeObstaclesChanged();
    return () => {
      obstacles.delete(read);
      noticeObstaclesChanged();
    };
  }, [focused, moved, ref]);
}

let notice: ObstacleEdges | null = null;
const noticeListeners = new Set<() => void>();
const onNotice = (listener: () => void) => {
  noticeListeners.add(listener);
  return () => { noticeListeners.delete(listener); };
};
const noticeNow = () => notice;

/** Where the notice is, or null when there is none. Only NoticeHost calls this. */
export function noticeIsAt(edges: ObstacleEdges | null): void {
  if (notice?.top === edges?.top && notice?.bottom === edges?.bottom) return;
  notice = edges;
  noticeListeners.forEach((l) => l());
}

/**
 * How far up a floating button has to be drawn, animated. `ref` is a view that does not move with it, and `edges` turns
 * that view's place into the button's own at rest (null: nothing is drawn) with the highest it may go.
 */
export function useNoticeLift(
  ref: RefObject<ComponentRef<typeof View> | null>,
  edges: (y: number, height: number) => (ObstacleEdges & { limit?: number }) | null,
  moved: string,
): SharedValue<number> {
  const focused = useIsFocused();
  const at = useSyncExternalStore(onNotice, noticeNow, noticeNow);
  const { disabled, base, easing } = useMotion();
  const lift = useSharedValue(0);
  const latest = useRef(edges);
  latest.current = edges;
  useEffect(() => {
    let current = true;
    const go = (to: number) => { lift.value = disabled ? to : withTiming(to, { duration: base, easing }); };
    if (!focused || !at) go(0);
    else ref.current?.measureInWindow((_x, y, _w, h) => {
      if (!current) return;
      const button = latest.current(y, h);
      go(button ? liftOverNotice(button, at, spacing.sm, button.limit) : 0);
    });
    return () => { current = false; };
  }, [focused, at, moved, disabled, base, easing, lift, ref]);
  return lift;
}
