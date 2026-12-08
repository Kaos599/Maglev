import { callNative } from './bridge.ts';

/**
 * The Android navigation-button appearance, replacing expo-navigation-bar's setStyle.
 * 'light' means light buttons for a dark theme. No-op where there is no native module.
 */
export function setNavigationBarStyle(style: 'light' | 'dark'): void {
  void callNative('setSystemBarsStyle', style === 'light')?.catch(() => {});
}
