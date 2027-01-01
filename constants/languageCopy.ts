import { defineCopy } from '../utils/i18n/defineCopy.ts';

export const languageCopy = defineCopy('appLanguage', {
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
  // Every language goes by its own name, so a person can find theirs from any other.
} as const, ['options.en.label', 'options.es.label', 'options.ko.label', 'options.zh-Hans.label', 'options.zh-Hant.label', 'options.ja.label']);
