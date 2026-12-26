/**
 * What floats over the bottom of a screen (the Found button, the add button, the selection bar), so the app's one notice
 * can sit above it. Each tells where it is when asked; nothing is measured while no notice is up.
 */
import { useEffect, useRef, type RefObject, type ComponentRef } from 'react';
import type { View } from 'react-native';
import { useIsFocused } from 'expo-router';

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
