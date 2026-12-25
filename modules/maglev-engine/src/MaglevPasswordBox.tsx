import * as React from 'react';
import { View, type ViewProps } from 'react-native';
import { Platform, requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

let Native: any = null;
try {
  Native = Platform.OS === 'android' ? requireOptionalNativeModule('MaglevEngine') : null;
} catch {
  Native = null;
}

const NativeBox = Native ? requireNativeViewManager<ViewProps & { site?: string | null }>('MaglevEngine', 'PasswordBoxView') : null;

/**
 * Goes around every name and password box Maglev draws itself. With no `site`, the phone's password app is told nothing
 * about the boxes inside. With one (a web address), it can offer that site's sign-in: only for a sign-in box a site
 * asked for, and only while the phone's app is in charge.
 */
export function PasswordBox({ site, ...rest }: ViewProps & { site?: string }) {
  return NativeBox ? <NativeBox {...rest} site={site ?? null} /> : <View {...rest} />;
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
