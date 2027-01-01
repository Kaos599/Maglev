declare const require: ((id: string) => any) | undefined;

/** What Android and the last agreement say. `android` is null before Android 13, which keeps no language for an app. */
export interface NativeLanguagePlaces {
  phone: string;
  android: string | null;
  agreed: string | null;
}

interface NativeLanguage {
  appLanguage(): NativeLanguagePlaces;
  setAppLanguage(choice: string): void;
}

/** The engine module directly: copy files load before the engine entry point. Null on web and in Node. */
export function nativeLanguage(): NativeLanguage | null {
  try {
    if (typeof require !== 'function') return null;
    const module = require('expo').requireOptionalNativeModule('MaglevEngine');
    return typeof module?.appLanguage === 'function' ? module : null;
  } catch {
    return null;
  }
}
