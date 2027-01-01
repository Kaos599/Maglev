import { reloadAppAsync } from 'expo';
import { settingsStore } from '../../modules/maglev-engine/src/MaglevSettingsStore.ts';
import type { AppLanguage } from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import { getBrowserPrefs } from '../prefs/browser.ts';
import { mergeLanguage, phoneLanguage, readLanguagePlaces, resolveAppLanguage, uiLocale } from './locale.ts';
import { forgetStartLink, tellAndroid } from './nativeLanguage.ts';

type Save = (choice: AppLanguage) => void;

let holds = 0;
const finishers = new Set<() => Promise<unknown>>();

const saveSetting: Save = (appLanguage) => {
  settingsStore.updateSettings((prev) => ({ appearance: { ...prev.appearance, appLanguage } }));
};

/**
 * Work that a reload would cut short, such as a restore, keeps the screens as they are until it lets go. The last one
 * to let go brings the language up to date, so a restored choice doesn't wait for the app to leave and come back.
 */
export function holdLanguageReload(): () => void {
  let held = true;
  holds += 1;
  return () => {
    if (!held) return;
    held = false;
    holds -= 1;
    if (holds === 0) syncLanguage(saveSetting);
  };
}

/** Short work that only the screens know of, such as a removal in its Undo window, is done before they reload. */
export function beforeLanguageReload(finish: () => Promise<unknown>): () => void {
  finishers.add(finish);
  return () => {
    finishers.delete(finish);
  };
}

/** Private tabs, and the regular tabs put aside for them, live only in memory. They outrank the language. */
const mustWait = (): boolean => holds > 0 || getBrowserPrefs().privateBrowsing;

/** How long the old screens may still run after Expo took the order to reload. */
const RELOAD_MS = 3000;
let reloading = false;

/** One at a time: the screens it loads read the newest choice, so a second call while one runs has nothing to add. */
async function reload(): Promise<void> {
  if (reloading) return;
  reloading = true;
  let ordered = false;
  try {
    await Promise.allSettled([...finishers].map((finish) => finish()));
    if (mustWait()) return;
    forgetStartLink();
    await reloadAppAsync('The app language changed');
    ordered = true;
  } finally {
    // Expo answers before the old screens are gone. If they are still here later, no reload came, and the next call may try.
    if (ordered) setTimeout(() => { reloading = false; }, RELOAD_MS);
    else reloading = false;
  }
}

/**
 * Bring the app's setting and Android's together, then load the screens again when they show another language. The
 * settings are saved first and Android second, so a process that dies in between finishes the same way next time.
 */
export function syncLanguage(save: Save): void {
  const places = readLanguagePlaces();
  const saved = settingsStore.getSettings().appearance.appLanguage;
  const { choice, tell } = mergeLanguage(saved, places);
  if (choice !== saved) save(choice);
  if (tell) tellAndroid(choice);
  const wanted = resolveAppLanguage(choice, places?.phone ?? phoneLanguage());
  if (wanted === uiLocale() || mustWait()) return;
  void reload().catch(() => {});
}

/** A tap on the Language page. */
export function chooseLanguage(choice: AppLanguage, save: Save): void {
  save(choice);
  syncLanguage(save);
}
