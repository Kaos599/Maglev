/** Search before paging. A removal on the last page falls back to the last remaining page. */
export function namedPage<T extends { name: string }>(items: readonly T[], query: string, limit: number, index = 0) {
  const needle = query.trim().toLocaleLowerCase();
  const matches = needle ? items.filter(item => item.name.toLocaleLowerCase().includes(needle)) : items;
  const pages = Math.ceil(matches.length / limit);
  const page = Math.max(0, Math.min(index, pages - 1));
  const start = page * limit;
  return { rows: matches.slice(start, start + limit), page, pages };
}
