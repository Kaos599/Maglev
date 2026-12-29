/** Dotted message IDs, including i18next v4 plural suffixes, after review and source matching. */
export type FlatCatalog = Readonly<Record<string, string>>;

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

/** Only reviewed, bundled translations belong here. English already lives in the copy trees. */
export function catalogFor(_locale: string): FlatCatalog | null {
  return null;
}
