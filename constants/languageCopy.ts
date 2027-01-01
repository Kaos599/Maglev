import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { CATALOG_LOCALES, selectableLanguages } from '../utils/i18n/locale.ts';

const allLanguages = defineCopy('appLanguage', {
  label: 'Language',
  options: [
    { value: 'system', label: "Phone's language" },
    { value: 'en', label: 'English' },
    { value: 'es', label: 'Español' },
    { value: 'ko', label: '한국어' },
    { value: 'zh-Hans', label: '简体中文' },
    { value: 'zh-Hant', label: '繁體中文' },
    { value: 'ja', label: '日本語' },
  ],
  reloadNote: 'Screens reload in the new language. Downloads keep going. During private browsing, it changes the next time Maglev starts.',
  experimentalNote: "Experimental languages are AI translations that native speakers haven't approved yet. Some words may be wrong. Questions about deleting, privacy, payments and accounts stay in English.",
  // Every language goes by its own name, so a person can find theirs from any other.
} as const, ['options.en.label', 'options.es.label', 'options.ko.label', 'options.zh-Hans.label', 'options.zh-Hant.label', 'options.ja.label']);

export const languageCopy = {
  ...allLanguages,
  options: allLanguages.options.filter(({ value }) => value === 'system' || selectableLanguages.includes(value)),
};

/** Shown as Experimental until native speakers have approved every message. Those languages never follow the phone. */
export const experimentalLanguages: Readonly<Record<string, boolean>> = Object.fromEntries(
  languageCopy.options.map(({ value }) => [value, value !== 'system' && !CATALOG_LOCALES.includes(value)]),
);
