import { reloadAppAsync } from 'expo';
import { settingsStore } from '../../modules/maglev-engine/src/MaglevSettingsStore.ts';
import type { AppLanguage } from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import { getBrowserPrefs } from '../prefs/browser.ts';
import { mergeLanguage, phoneLanguage, resolveAppLanguage, uiLocale } from './locale.ts';
import { nativeLanguage } from './nativeLanguage.ts';

type Save = (choice: AppLanguage) => void;

let holds = 0;

/** Work that a reload would cut short, such as a restore, keeps the screens as they are until it lets go. */
export function holdLanguageReload(): () => void {
  let held = true;
  holds += 1;
  return () => {
    if (held) holds -= 1;
    held = false;
  };
}

/**
 * Bring the app's setting and Android's together, then load the screens again when they show another language. The
 * settings are saved first and Android second, so a process that dies in between finishes the same way next time.
 */
export function syncLanguage(save: Save): void {
  const native = nativeLanguage();
  const places = native?.appLanguage() ?? null;
  const saved = settingsStore.getSettings().appearance.appLanguage;
  const { choice, tell } = mergeLanguage(saved, places);
  if (choice !== saved) save(choice);
  if (tell) native?.setAppLanguage(choice);
  const wanted = resolveAppLanguage(choice, places?.phone ?? phoneLanguage());
  // Private tabs, and the regular tabs put aside for them, live only in memory. They outrank the language.
  if (wanted === uiLocale() || holds > 0 || getBrowserPrefs().privateBrowsing) return;
  void reloadAppAsync('The app language changed').catch(() => {});
}

/** A tap on the Language page. */
export function chooseLanguage(choice: AppLanguage, save: Save): void {
  save(choice);
  syncLanguage(save);
}
