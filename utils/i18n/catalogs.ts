import { draftCatalogs } from './draftCatalogs.ts';

/** Dotted message IDs, including i18next v4 plural suffixes, after review and source matching. */
export type FlatCatalog = Readonly<Record<string, string>>;

/** Ignore empty translations, including strings made entirely of invisible formatting marks. */
export function hasVisibleText(text: string | undefined): text is string {
  return !!text && /[^\s\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f]/.test(text);
}

/** English and translated catalogs share the same unambiguous path syntax. */
export function validSegment(key: string): boolean {
  return key.trim() !== '' && !key.includes('.') && !['__proto__', 'prototype', 'constructor'].includes(key);
}

/** Read nested i18next JSON without accepting ambiguous IDs or non-text payloads. */
export function flattenCatalog(tree: unknown): FlatCatalog {
  const result: Record<string, string> = Object.create(null);
  const walk = (node: unknown, prefix: string) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) throw new Error(`Expected catalog object at ${prefix || 'root'}`);
    for (const [name, value] of Object.entries(node)) {
      if (!validSegment(name)) throw new Error(`Invalid catalog key "${name}" under ${prefix || 'root'}`);
      const key = prefix ? `${prefix}.${name}` : name;
      if (typeof value === 'string') result[key] = value;
      else walk(value, key);
    }
  };
  walk(tree, '');
  return result;
}

declare const require: (id: string) => unknown;

/** Node's copy exporter has no Metro loader. An unreadable list also keeps English. */
function readReviewedLanguages(): readonly string[] {
  try {
    const tags = require('../../reviewed/languages.json');
    return Array.isArray(tags) && tags.every((tag) => typeof tag === 'string') ? tags : [];
  } catch {
    return [];
  }
}

export const reviewedLanguages = readReviewedLanguages();

/** Each require runs only for its own language, so a start in English never reads a catalog. */
const CATALOGS: Record<string, () => unknown> = {
  es: () => require('../../reviewed/locales/es.json'),
  ko: () => require('../../reviewed/locales/ko.json'),
  'zh-Hans': () => require('../../reviewed/locales/zh-Hans.json'),
  'zh-Hant': () => require('../../reviewed/locales/zh-Hant.json'),
  ja: () => require('../../reviewed/locales/ja.json'),
};

let loaded: { locale: string; catalog: FlatCatalog | null } | undefined;

/** The bundled translation. English already lives in the copy trees, and stands in for a catalog that can't be read. */
export function catalogFor(locale: string): FlatCatalog | null {
  const loaders = reviewedLanguages.includes(locale) ? CATALOGS : draftCatalogs;
  if (!Object.prototype.hasOwnProperty.call(loaders, locale)) return null;
  if (loaded?.locale !== locale) {
    let catalog: FlatCatalog | null = null;
    try {
      catalog = flattenCatalog(loaders[locale]());
    } catch {
      // Node has no Metro require, and a damaged catalog must not stop the app.
    }
    loaded = { locale, catalog };
  }
  return loaded.catalog;
}
