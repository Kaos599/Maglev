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
  forgetStartLink(): void;
}

/** The engine module directly: copy files load before the engine entry point. Null on web and in Node. */
function nativeLanguage(): NativeLanguage | null {
  try {
    if (typeof require !== 'function') return null;
    const module = require('expo').requireOptionalNativeModule('MaglevEngine');
    return typeof module?.appLanguage === 'function' ? module : null;
  } catch {
    return null;
  }
}

/** Null when Android can't say. The first text of every screen waits for this answer, so it never throws. */
export function languagePlaces(): NativeLanguagePlaces | null {
  try {
    return nativeLanguage()?.appLanguage() ?? null;
  } catch {
    return null;
  }
}

/** A choice Android didn't take stays unagreed, so the next start tells it again. */
export function tellAndroid(choice: string): void {
  try {
    nativeLanguage()?.setAppLanguage(choice);
  } catch {
    // The app's own setting is saved already.
  }
}

/** Android repeats the link that started Maglev to every new load of the screens, which would open it a second time. */
export function forgetStartLink(): void {
  try {
    nativeLanguage()?.forgetStartLink();
  } catch {
    // At worst the link's page opens again.
  }
}
