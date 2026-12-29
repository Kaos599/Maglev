import { formatPlural, interpolate } from './format.ts';
import type { Params } from './format.ts';
import { pluralCategory } from './pluralRules.ts';
import type { PluralCategory } from './pluralRules.ts';

export type PluralForms = Partial<Record<PluralCategory, string>> & { one: string; other: string };

export type MessageInfo = { kind: 'msg'; template: string } | { kind: 'plural'; forms: PluralForms };

const infoOf = new WeakMap<object, MessageInfo>();

/** What a message function was made from; undefined for any other value. */
export function info(value: unknown): MessageInfo | undefined {
  return typeof value === 'function' ? infoOf.get(value) : undefined;
}

/** A sentence with `{{name}}` placeholders. `P` names them, so a call site must pass every one. */
export function msg<P extends Params = Record<never, never>>(template: string): (params: P) => string {
  const fn = (params: P) => interpolate(template, params);
  infoOf.set(fn, { kind: 'msg', template });
  return fn;
}

/** A sentence with a count. English uses `one` and `other`; the category always comes from pluralRules.ts. */
export function plural(forms: PluralForms): (count: number, params?: Params) => string {
  return localisedPlural(forms, 'en', {});
}

/** Missing translations must use English grammar, even when the target has no singular form. */
export function localisedPlural(english: PluralForms, locale: string, target: Partial<PluralForms>) {
  const fn = (count: number, params?: Params) =>
    target[pluralCategory(locale, count)] !== undefined
      ? formatPlural(target, locale, count, params)
      : formatPlural(english, 'en', count, params);
  infoOf.set(fn, { kind: 'plural', forms: { ...english, ...target } });
  return fn;
}
