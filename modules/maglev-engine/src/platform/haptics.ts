import { callNative } from './bridge.ts';

/**
 * The haptic vocabulary expo-haptics exposed, backed by the Android vibrator
 * (platform/PlatformModulePart.kt maps each verb to a VibrationEffect).
 * Callers say what happened; constants/haptics.ts keeps that rule.
 */

export enum ImpactFeedbackStyle {
  Light = 'light',
  Medium = 'medium',
  Heavy = 'heavy',
  Soft = 'soft',
  Rigid = 'rigid',
}

export enum NotificationFeedbackType {
  Success = 'success',
  Warning = 'warning',
  Error = 'error',
}

async function buzz(verb: 'select' | 'tap' | 'commit' | 'done' | 'warn' | 'fail'): Promise<void> {
  const pending = callNative<void>('haptics', verb);
  if (pending) {
    await pending.catch(() => {});
    return;
  }
  // Web fallback: a short vibration where the browser supports it.
  try {
    navigator.vibrate?.(verb === 'warn' || verb === 'fail' ? [18, 40, 18] : 12);
  } catch {
    // No vibration motor, or the browser refuses: haptics are optional.
  }
}

export function selectionAsync(): Promise<void> {
  return buzz('select');
}

export function impactAsync(style: ImpactFeedbackStyle = ImpactFeedbackStyle.Medium): Promise<void> {
  if (style === ImpactFeedbackStyle.Heavy) return buzz('commit');
  if (style === ImpactFeedbackStyle.Light) return buzz('tap');
  return buzz('commit');
}

export function notificationAsync(type: NotificationFeedbackType = NotificationFeedbackType.Success): Promise<void> {
  if (type === NotificationFeedbackType.Warning) return buzz('warn');
  if (type === NotificationFeedbackType.Error) return buzz('fail');
  return buzz('done');
}
