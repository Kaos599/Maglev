import * as React from 'react';
import { View, type ViewProps } from 'react-native';
import { Platform, requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

let Native: any = null;
try {
  Native = Platform.OS === 'android' ? requireOptionalNativeModule('MaglevEngine') : null;
} catch {
  Native = null;
}

type FocusEvent = { nativeEvent: { focused: boolean } };
type BoxProps = ViewProps & { site?: string | null; secure?: boolean; onWindowFocus?(e: FocusEvent): void };

const NativeBox = Native ? requireNativeViewManager<BoxProps>('MaglevEngine', 'PasswordBoxView') : null;

const ears = new Set<(focused: boolean) => void>();
const tell = (e: FocusEvent) => [...ears].forEach((fn) => fn(e.nativeEvent.focused));

/**
 * Calls back when the window a `PasswordBox` is in gets or loses the focus, also when that is a dialog's own window,
 * which React Native's AppState never mentions. Gives the way to stop.
 */
export function onPasswordBoxFocus(fn: (focused: boolean) => void): () => void {
  ears.add(fn);
  return () => {
    ears.delete(fn);
  };
}

/**
 * Goes around every name and password box Maglev draws itself. With no `site`, the phone's password app is told nothing
 * about the boxes inside. With one (a web address), it can offer that site's sign-in: only for a sign-in box a site
 * asked for, and only while the phone's app is in charge. `secure`: a password can be read in it, so Android takes no
 * screenshot of this window, a dialog's window included.
 */
export function PasswordBox({ site, secure = false, ...rest }: ViewProps & { site?: string; secure?: boolean }) {
  return NativeBox ? <NativeBox {...rest} site={site ?? null} secure={secure} onWindowFocus={tell} /> : <View {...rest} />;
}

/**
 * A sign-in typed in a `PasswordBox` with a `site` ended. `worked` true lets the phone's password app offer to save it;
 * false closes what it has open. Never throws.
 */
export async function finishPhoneSignIn(worked: boolean): Promise<void> {
  try {
    if (typeof Native?.finishPhoneSignIn === 'function') await Native.finishPhoneSignIn(worked);
  } catch {
    // The phone's app asks by itself or not at all.
  }
}
