export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

export const PLURAL_CATEGORIES: readonly PluralCategory[] = ['zero', 'one', 'two', 'few', 'many', 'other'];

/**
 * Plural category per language, from CLDR's rules, written out here. Never `Intl.PluralRules`: Hermes has it on some
 * builds and not others, and a plural must read the same on every phone. A language is not shippable until its rule is
 * in this table.
 */
const RULES: Record<string, (n: number) => PluralCategory> = {
  // Cardinal counts are ordinary numbers, never compact exponents.
  // https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html
  ja: () => 'other',
  ko: () => 'other',
  zh: () => 'other',
  es: (n) => {
    if (Math.abs(n) === 1) return 'one';
    return n !== 0 && Number.isInteger(n) && n % 1_000_000 === 0 ? 'many' : 'other';
  },
  en: (n) => (Math.abs(n) === 1 ? 'one' : 'other'),
};

/** The category for `n` in `locale` ("en", "en-US"). A language with no rule yet reads every number as "other". */
export function pluralCategory(locale: string, n: number): PluralCategory {
  const lang = String(locale).split(/[-_]/)[0].toLowerCase();
  return Object.prototype.hasOwnProperty.call(RULES, lang) ? RULES[lang](n) : 'other';
}
