import { DEFAULT_EXT_RECIPE } from './extRecipe.ts';
import { decodeEntities, stripTags } from './text.ts';

interface ExtRow {
  id?: string;
  href?: string;
  title?: string;
  category?: string;
  size?: string;
  seeds?: string;
  leechs?: string;
  age?: string;
}

/** Consume whole values, so an attribute-looking substring inside a tooltip never becomes a selector. */
function attributes(raw: string): Record<string, string> {
  const fields: Record<string, string> = Object.create(null);
  for (const match of raw.matchAll(/(?:^|\s)([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/g)) {
    const key = match[1].toLowerCase();
    fields[key] ??= decodeEntities(match[2] ?? match[3] ?? match[4]);
  }
  return fields;
}

function hasClass(fields: Record<string, string>, token: string): boolean {
  return fields.class?.split(/\s+/).includes(token) ?? false;
}

/** Walk one result table. Ignore other tables, markup in scripts, and placeholders in comments. */
function* tableRows(body: string, recipe: typeof DEFAULT_EXT_RECIPE): Generator<ExtRow> {
  const tags = /<!--|<(\/?)([a-z][\w:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi;
  let depth = 0;
  let row: ExtRow | undefined;
  let titleStart = -1;
  let spanDepth = 0;
  let spanStart = -1;
  let label = '';
  let labelSpan = false;
  let tooltip = '';
  let tag;
  while ((tag = tags.exec(body))) {
    if (tag[0] === '<!--') {
      const end = body.indexOf('-->', tags.lastIndex);
      if (end < 0) return;
      tags.lastIndex = end + 3;
      continue;
    }
    const closing = tag[1] === '/';
    const name = tag[2].toLowerCase();
    if (!closing && (name === 'script' || name === 'style' || name === 'template' || name === 'textarea')) {
      const end = new RegExp('</' + name + '\\s*>', 'gi');
      end.lastIndex = tags.lastIndex;
      if (!end.exec(body)) return;
      tags.lastIndex = end.lastIndex;
      continue;
    }
    if (name === 'table') {
      if (!closing) {
        if (depth || hasClass(attributes(tag[3]), recipe.tableClass)) depth++;
      } else if (depth && --depth === 0) {
        if (row) yield row;
        return;
      }
      continue;
    }
    if (depth !== 1) continue;
    if (name === 'tr') {
      if (row) yield row;
      row = closing ? undefined : {};
      titleStart = -1;
      spanDepth = 0;
      label = '';
      continue;
    }
    if (!row) continue;
    if (name === 'a') {
      if (closing) {
        if (titleStart >= 0) row.title = stripTags(body.slice(titleStart, tag.index));
        titleStart = -1;
        continue;
      }
      const a = attributes(tag[3]);
      if (hasClass(a, recipe.titleClass) && a.href && !row.title) {
        row.href = a.href;
        titleStart = tags.lastIndex;
      }
      if (hasClass(a, recipe.idClass) && /^\d+$/.test(a['data-id'] ?? '')) row.id ??= a['data-id'];
      // The text before a category may be translated or interrupted by markup.
      // An adult marker takes precedence even when the row lists another category first.
      const path = a.href?.trim() ?? '';
      if (/^\/xxx(?:[/?#]|$)/i.test(path)) row.category = 'xxx';
      else if (!hasClass(a, recipe.titleClass) && !hasClass(a, recipe.idClass)) {
        row.category ??= /^\/(anime|applications|books|games|movies|music|tv|other)\/?(?:[?#]|$)/i.exec(path)?.[1]?.toLowerCase();
      }
    } else if (name === 'td') {
      label = '';
      spanDepth = 0;
    } else if (name === 'span') {
      if (!closing) {
        if (++spanDepth > 1) continue;
        const span = attributes(tag[3]);
        labelSpan = hasClass(span, 'add-block');
        tooltip = span.title;
        spanStart = tags.lastIndex;
      } else if (spanDepth > 0 && --spanDepth === 0) {
        const text = stripTags(body.slice(spanStart, tag.index));
        if (labelSpan) label = text.toLowerCase();
        else {
          if (label === 'age') row.age = tooltip;
          if (label === 'size' || label === 'seeds' || label === 'leechs') row[label] = text;
          label = '';
        }
      }
    }
  }
  if (row) yield row;
  // Older mirrors can still serve the original layout. Never mix rows from two tables.
  if (!depth && recipe.tableClass !== DEFAULT_EXT_RECIPE.tableClass) yield* tableRows(body, DEFAULT_EXT_RECIPE);
}

/** A mirror can adopt the new table and link classes at different times. Select one layout per page. */
export function* extRows(body: string, recipe: typeof DEFAULT_EXT_RECIPE): Generator<ExtRow> {
  const rows = tableRows(body, recipe);
  if (recipe.tableClass !== DEFAULT_EXT_RECIPE.tableClass ||
      (recipe.titleClass === DEFAULT_EXT_RECIPE.titleClass && recipe.idClass === DEFAULT_EXT_RECIPE.idClass)) {
    yield* rows;
    return;
  }

  let sawCandidates = false;
  for (const row of rows) {
    if (row.title && row.href && row.id) {
      yield row;
      yield* rows;
      return;
    }
    if (row.title || row.id || row.size) sawCandidates = true;
  }
  if (sawCandidates) yield* tableRows(body, DEFAULT_EXT_RECIPE);
}
