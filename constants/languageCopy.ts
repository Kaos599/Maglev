import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { selectableLanguages } from '../utils/i18n/locale.ts';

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
  experimentalNote: 'Experimental languages are AI translations that native speakers are still checking. Some words may be wrong.',
  // Every language goes by its own name, so a person can find theirs from any other.
} as const, ['options.en.label', 'options.es.label', 'options.ko.label', 'options.zh-Hans.label', 'options.zh-Hant.label', 'options.ja.label']);

export const languageCopy = {
  ...allLanguages,
  options: allLanguages.options.filter(({ value }) => value === 'system' || selectableLanguages.includes(value)),
};

/**
 * Languages that show as Experimental because native speakers are still checking the translation.
 * Set one to false to drop its label.
 */
export const experimentalLanguages: Readonly<Record<(typeof languageCopy.options)[number]['value'], boolean>> = {
  system: false,
  en: false,
  es: true,
  ko: true,
  'zh-Hans': true,
  'zh-Hant': true,
  ja: true,
};
