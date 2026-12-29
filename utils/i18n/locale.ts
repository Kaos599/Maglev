import { settingsStore } from '../../modules/maglev-engine/src/MaglevSettingsStore.ts';

/** Only languages with a reviewed, bundled catalog may be automatically selected. */
export const CATALOG_LOCALES: readonly string[] = ['en'];

/** Ignore device extensions such as calendar preferences when choosing a catalog. */
export function normaliseLocaleTag(tag: unknown): string {
  if (typeof tag !== 'string') return 'en';
  const clean = tag.trim().replace(/_/g, '-').split(/-u-/i)[0];
  return /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(clean) ? clean : 'en';
}

/** Match a language tag without crossing writing systems when only one script ships. */
export function pickCatalogLocale(tag: unknown, available: readonly string[] = CATALOG_LOCALES): string {
  const clean = normaliseLocaleTag(tag).toLowerCase();
  const match = (candidate: string) => available.find((locale) => locale.toLowerCase() === candidate);
  const exact = match(clean);
  if (exact) return exact;
  const [language, qualifier] = clean.split('-');
  if (language === 'zh') {
    if (['cn', 'sg', 'hans'].includes(qualifier)) return match('zh-hans') ?? 'en';
    if (['tw', 'hk', 'mo', 'hant'].includes(qualifier)) return match('zh-hant') ?? 'en';
    return 'en';
  }
  return match(language) ?? 'en';
}

/** An explicit choice stays pinned when the phone changes language. */
export function resolveAppLanguage(preference: unknown, phoneTag?: unknown, available = CATALOG_LOCALES): string {
  return typeof preference === 'string' && available.includes(preference)
    ? preference
    : pickCatalogLocale(phoneTag, available);
}

export function phoneLanguage(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

let resolved: string | undefined;

/** All copy trees bind to the same settings snapshot during startup. */
export function uiLocale(): string {
  if (!resolved) {
    const preference = settingsStore.getSettings().appearance.appLanguage;
    resolved = resolveAppLanguage(preference, preference === 'en' ? undefined : phoneLanguage());
  }
  return resolved;
}

/** English display formatting remains stable across device regions. */
export function formatLocale(): string {
  const language = uiLocale();
  return language === 'en' ? 'en-US' : language;
}

/** Format a number with the active locale's digit grouping. */
export function formatGroupedNumber(value: number): string {
  return new Intl.NumberFormat(formatLocale()).format(value);
}

/** Keep the existing device date and clock conventions until a second app language ships. */
export function formatDateTime(date: Date, options?: Intl.DateTimeFormatOptions): string {
  return date.toLocaleString(undefined, options);
}

/** Format a calendar date without changing the device time zone. */
export function formatDate(date: Date, options?: Intl.DateTimeFormatOptions): string {
  return date.toLocaleDateString(undefined, options);
}

/** Show a time without a date. */
export function formatTime(date: Date, options?: Intl.DateTimeFormatOptions): string {
  return date.toLocaleTimeString(undefined, options);
}
