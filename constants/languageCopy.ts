import { defineCopy } from '../utils/i18n/defineCopy.ts';

export const languageCopy = defineCopy('appLanguage', {
  label: 'Language',
  options: [
    { value: 'system', label: "Phone's language" },
    { value: 'en', label: 'English' },
  ],
  caption: 'English is the only language available right now.',
} as const);
