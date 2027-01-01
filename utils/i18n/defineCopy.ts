import { catalogFor, hasVisibleText } from './catalogs.ts';
import type { FlatCatalog } from './catalogs.ts';
import { PLURAL_CATEGORIES } from './pluralRules.ts';
import { uiLocale } from './locale.ts';
import { info, msg, localisedPlural } from './messages.ts';
import type { PluralForms } from './messages.ts';

interface CopySource {
  tree: unknown;
  fixed: readonly string[];
}

let collector: ((namespace: string, source: CopySource) => void) | undefined;

/** Only the Node exporter installs a collector, before loading any copy modules. */
export function collectCopy(onTree: (namespace: string, source: CopySource) => void): void {
  collector = onTree;
}

/**
 * Keep the caller's shape, including literal unions and function signatures.
 * Fixed paths are data, such as sample files and format names that a translation must never change.
 */
export function defineCopy<const T>(ns: string, tree: T, fixed: readonly string[] = []): T {
  collector?.(ns, { tree, fixed });
  const catalog = catalogFor(uiLocale());
  return catalog ? localise(ns, tree, catalog, fixed) : tree;
}

/** The English text, message or branch that each translated one stands for. Empty while the app is in English. */
const englishOf = new Map<unknown, unknown>();

/**
 * A question about deletion, money or privacy stays in English until a native speaker approved all of it
 * (`SENSITIVE_FLOWS` in scripts/check-translation-batch.js). Words from elsewhere that show inside it, such as why the
 * last try failed, go through here, so the question is in one language. `question` is the key of one of its messages. A
 * message or a branch of copy is exact. A finished sentence is looked up by its text, and one that isn't copy comes back
 * as it is, so no reason is lost.
 */
export function inLanguageOf<T>(question: string, words: T): T {
  if (catalogFor(uiLocale())?.[question]) return words;
  return (englishOf.get(words) as T | undefined) ?? words;
}

/** Select a translated message when present. Missing or empty text retains the English source. */
export function localise<T>(ns: string, tree: T, catalog: FlatCatalog, fixed: readonly string[] = [], locale = uiLocale()): T {
  const translated = (key: string) => hasVisibleText(catalog[key]) ? catalog[key] : undefined;
  const walk = (node: unknown, key: string): unknown => {
    const shown = walkNode(node, key);
    // Two English lines can share one translation. The first stands for both.
    if (shown !== node && !englishOf.has(shown)) englishOf.set(shown, node);
    return shown;
  };
  const walkNode = (node: unknown, key: string): unknown => {
    if (fixed.includes(key.slice(ns.length + 1))) return node;
    if (typeof node === 'string') return translated(key) ?? node;
    const made = info(node);
    if (made?.kind === 'msg') return msg(translated(key) ?? made.template);
    if (made?.kind === 'plural') {
      const forms: Partial<PluralForms> = {};
      for (const c of PLURAL_CATEGORIES) {
        const text = translated(`${key}_${c}`);
        if (text !== undefined) forms[c] = text;
      }
      return localisedPlural(made.forms, locale, forms);
    }
    if (!node || typeof node !== 'object' || node instanceof RegExp) return node;
    if (Array.isArray(node)) {
      return node.map((item) => {
        if (typeof item?.value !== 'string') return item;
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(item)) out[k] = k === 'value' ? v : walk(v, `${key}.${item.value}.${k}`);
        return out;
      });
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) out[k] = walk(v, `${key}.${k}`);
    return out;
  };
  return walk(tree, ns) as T;
}
