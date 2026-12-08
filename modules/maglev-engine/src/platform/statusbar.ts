import { useEffect } from 'react';
import { callNative } from './bridge.ts';

export type StatusBarStyle = 'light' | 'dark' | 'auto' | 'inverted';

/**
 * Sets the status bar icon appearance, in the shape expo-status-bar's <StatusBar style> had.
 * 'light' means light icons for a dark background. Renders nothing.
 */
export function StatusBar({ style = 'auto' }: { style?: StatusBarStyle }) {
  useEffect(() => {
    // 'auto' keeps the theme default; only an explicit light/dark flips the icons.
    if (style === 'auto') return;
    void callNative('setSystemBarsStyle', style === 'light')?.catch(() => {});
  }, [style]);
  return null;
}
