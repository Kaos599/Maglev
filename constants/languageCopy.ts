import { defineCopy } from '../utils/i18n/defineCopy.ts';

export const languageCopy = defineCopy('appLanguage', {
  label: 'App language',
  options: [
    { value: 'system', label: "Phone's language" },
    { value: 'en', label: 'English' },
  ],
  caption: 'English is the only language available right now.',
} as const);
