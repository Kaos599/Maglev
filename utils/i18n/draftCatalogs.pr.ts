declare const require: (id: string) => unknown;

/** Each require runs only for its own language, so a start in English never reads a catalog. */
export const draftCatalogs: Record<string, () => unknown> = {
  es: () => require('../../locales/es.json'),
  ko: () => require('../../locales/ko.json'),
  'zh-Hans': () => require('../../locales/zh-Hans.json'),
  'zh-Hant': () => require('../../locales/zh-Hant.json'),
  ja: () => require('../../locales/ja.json'),
};
