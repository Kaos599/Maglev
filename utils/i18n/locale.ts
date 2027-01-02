import { APP_LANGUAGES } from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import type { AppLanguage } from '../../modules/maglev-engine/src/MaglevSettings.types.ts';
import { settingsStore } from '../../modules/maglev-engine/src/MaglevSettingsStore.ts';
import { approvedLanguages, offeredLanguages } from './catalogs.ts';
import { languagePlaces, tellAndroid } from './nativeLanguage.ts';
import type { NativeLanguagePlaces } from './nativeLanguage.ts';

/** The phone may choose only approved languages. An Experimental one needs an explicit pick, here or in Android's settings. */
export const CATALOG_LOCALES: readonly string[] = APP_LANGUAGES.filter((tag) => tag === 'en' || approvedLanguages.includes(tag));
export const selectableLanguages: readonly string[] = APP_LANGUAGES.filter((tag) => tag === 'en' || offeredLanguages.includes(tag));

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
    // A bare "zh" means Simplified: https://www.unicode.org/cldr/charts/latest/supplemental/likely_subtags.html
    if (qualifier === undefined || ['cn', 'sg', 'hans'].includes(qualifier)) return match('zh-hans') ?? 'en';
    if (['tw', 'hk', 'mo', 'hant'].includes(qualifier)) return match('zh-hant') ?? 'en';
    return 'en';
  }
  return match(language) ?? 'en';
}

/** An explicit choice stays pinned when the phone changes language. */
export function resolveAppLanguage(preference: unknown, phoneTag?: unknown, available?: readonly string[]): string {
  return typeof preference === 'string' && (available ?? selectableLanguages).includes(preference)
    ? preference
    : pickCatalogLocale(phoneTag, available);
}

let phoneTag: string | undefined;
const UNSET = Symbol('unset');
let cachedDateLocale: string | undefined | typeof UNSET = UNSET;
const MAX_DATE_FORMATTERS = 64;
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

/** What Android has for the phone and for Maglev. The phone's tag is kept for dates, which are too many to ask each time. */
export function readLanguagePlaces(): NativeLanguagePlaces | null {
  const places = languagePlaces();
  phoneTag = places?.phone;
  cachedDateLocale = UNSET;
  dateFormatters.clear();
  return places;
}

/**
 * The phone's own language. Android knows it. The runtime's locale is the language Maglev is shown in, which from
 * Android 13 on is the one picked for Maglev, without the phone's region.
 */
export function phoneLanguage(): string | undefined {
  const phone = readLanguagePlaces()?.phone;
  if (phone) return phone;
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

/**
 * One choice out of the app's setting and Android's. Android's wins only when it moved since both last agreed: then it
 * was changed in the phone's settings. "tell" means Android, or the agreement, still has to hear the choice. The first
 * agreement is always told: until then the notices use the choice from before Android 13.
 */
export function mergeLanguage(saved: AppLanguage, places: NativeLanguagePlaces | null): { choice: AppLanguage; tell: boolean } {
  const restored = selectableLanguages.includes(saved) ? saved : 'system';
  if (!places) return { choice: restored, tell: false };
  const agreed = places.agreed ?? 'system';
  const android = places.android;
  const known = android === 'system' || (android !== null && selectableLanguages.includes(android));
  const choice = known && android !== agreed ? (android as AppLanguage) : restored;
  return { choice, tell: choice !== places.agreed || (android !== null && choice !== android) };
}

function startLanguage(): string {
  const places = readLanguagePlaces();
  const saved = settingsStore.getSettings().appearance.appLanguage;
  const { choice, tell } = mergeLanguage(saved, places);
  if (choice !== saved) settingsStore.updateSettings((prev) => ({ appearance: { ...prev.appearance, appLanguage: choice } }));
  if (tell) tellAndroid(choice);
  return resolveAppLanguage(choice, choice === 'system' ? places?.phone ?? phoneLanguage() : undefined);
}

let resolved: string | undefined;

/** All copy trees bind to the same settings snapshot during startup. */
export function uiLocale(): string {
  resolved ??= startLanguage();
  return resolved;
}

/** English display formatting remains stable across device regions. */
export function formatLocale(): string {
  const language = uiLocale();
  return language === 'en' ? 'en-US' : language;
}

let numberFormatter: Intl.NumberFormat | undefined;

/** Format a number with the active locale's digit grouping. */
export function formatGroupedNumber(value: number): string {
  numberFormatter ??= new Intl.NumberFormat(formatLocale());
  return numberFormatter.format(value);
}

/** The phone's own regional style while it speaks the app's language, else the app language's style. */
function dateLocale(): string | undefined {
  if (cachedDateLocale !== UNSET) return cachedDateLocale;
  const phone = phoneTag ?? phoneLanguage();
  const spoken = pickCatalogLocale(phone, selectableLanguages) === uiLocale() && normaliseLocaleTag(phone).split('-')[0].toLowerCase() === uiLocale().split('-')[0];
  cachedDateLocale = spoken ? phone : formatLocale();
  return cachedDateLocale;
}

type DateFormatMode = 'datetime' | 'date' | 'time';

const DATE_OPTION_KEYS: readonly (keyof Intl.DateTimeFormatOptions)[] = ['weekday', 'year', 'month', 'day'];
const TIME_OPTION_KEYS: readonly (keyof Intl.DateTimeFormatOptions)[] = ['dayPeriod', 'hour', 'minute', 'second', 'fractionalSecondDigits'];
const DEFAULT_DATE_OPTIONS: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'numeric', day: 'numeric' };
const DEFAULT_TIME_OPTIONS: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: 'numeric', second: 'numeric' };
const DEFAULT_DATETIME_OPTIONS: Intl.DateTimeFormatOptions = { ...DEFAULT_DATE_OPTIONS, ...DEFAULT_TIME_OPTIONS };

function resolveDateTimeOptions(mode: DateFormatMode, options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormatOptions {
  if (!options) {
    return mode === 'date' ? DEFAULT_DATE_OPTIONS : mode === 'time' ? DEFAULT_TIME_OPTIONS : DEFAULT_DATETIME_OPTIONS;
  }
  if (mode === 'date' && options.timeStyle !== undefined) {
    throw new TypeError('Invalid option : timeStyle');
  }
  if (mode === 'time' && options.dateStyle !== undefined) {
    throw new TypeError('Invalid option : dateStyle');
  }
  let needDefaults = options.dateStyle === undefined && options.timeStyle === undefined;
  if (needDefaults && (mode === 'date' || mode === 'datetime')) {
    if (DATE_OPTION_KEYS.some((key) => options[key] !== undefined)) needDefaults = false;
  }
  if (needDefaults && (mode === 'time' || mode === 'datetime')) {
    if (TIME_OPTION_KEYS.some((key) => options[key] !== undefined)) needDefaults = false;
  }
  if (!needDefaults) return options;
  const defaults = mode === 'date' ? DEFAULT_DATE_OPTIONS : mode === 'time' ? DEFAULT_TIME_OPTIONS : DEFAULT_DATETIME_OPTIONS;
  return { ...options, ...defaults };
}

function dateFormatterKey(mode: DateFormatMode, locale: string | undefined, options?: Intl.DateTimeFormatOptions): string {
  const prefix = `${mode}\0${locale ?? ''}`;
  if (!options) return prefix;
  const keys = Object.keys(options) as (keyof Intl.DateTimeFormatOptions)[];
  if (keys.length === 0) return prefix;
  if (keys.length > 1) keys.sort();
  let key = prefix;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = options[k];
    if (v !== undefined) key += `\0${k}=${String(v)}`;
  }
  return key;
}

function getDateFormatter(mode: DateFormatMode, options?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = dateLocale();
  const key = dateFormatterKey(mode, locale, options);
  const cached = dateFormatters.get(key);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat(locale, resolveDateTimeOptions(mode, options));
  if (dateFormatters.size >= MAX_DATE_FORMATTERS) {
    const oldest = dateFormatters.keys().next().value;
    if (oldest !== undefined) dateFormatters.delete(oldest);
  }
  dateFormatters.set(key, formatter);
  return formatter;
}

function formatWithMode(mode: DateFormatMode, date: Date, options?: Intl.DateTimeFormatOptions): string {
  if (Number.isNaN(date.getTime())) return 'Invalid Date';
  return getDateFormatter(mode, options).format(date);
}

/** Format a date with its time in the app's language. */
export function formatDateTime(date: Date, options?: Intl.DateTimeFormatOptions): string {
  return formatWithMode('datetime', date, options);
}

/** Format a calendar date without changing the device time zone. */
export function formatDate(date: Date, options?: Intl.DateTimeFormatOptions): string {
  return formatWithMode('date', date, options);
}

/** Show a time without a date. */
export function formatTime(date: Date, options?: Intl.DateTimeFormatOptions): string {
  return formatWithMode('time', date, options);
}
