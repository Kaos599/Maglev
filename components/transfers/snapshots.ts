/**
 * Telemetry arrives once a second (`onTelemetry` fires once per second) as fresh objects.
 * These helpers keep the previous objects when nothing in them changed, so React state only updates
 * on a real change and memoized rows keep their identity. Pure: no React, no react-native.
 */

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sameFlat(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  for (const k in a) if (a[k] !== b[k]) return false;
  for (const k in b) if (!(k in a) && b[k] !== undefined) return false;
  return true;
}

/**
 * True when every field is equal. Plain-object fields (`error: {code, message}`) are compared one
 * level deep; a missing field and `undefined` count as equal.
 */
export function sameFields(a: object, b: object): boolean {
  if (a === b) return true;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  // Walk the snapshot directly so a progress change can stop the comparison immediately.
  for (const k in x) {
    const u = x[k];
    const v = y[k];
    if (u === v) continue;
    if (isPlainObject(u) && isPlainObject(v) && sameFlat(u, v)) continue;
    return false;
  }
  for (const k in y) if (!(k in x) && y[k] !== undefined) return false;
  return true;
}

/** A debrid job is unchanged when its fields and every file entry are equal (`files` is a new array on every tick). */
export function sameJob(a: { files: readonly object[] }, b: { files: readonly object[] }): boolean {
  const { files: fa, ...ra } = a;
  const { files: fb, ...rb } = b;
  return sameFields(ra, rb) && fa.length === fb.length && fa.every((f, i) => sameFields(f, fb[i]));
}

/**
 * The next list with every unchanged row replaced by its previous object. Returns `prev` itself
 * when the lists hold the same rows in the same order, so callers can skip `setState`.
 */
export function shareRows<T extends { id: string }>(prev: readonly T[], next: readonly T[], same: (a: T, b: T) => boolean = sameFields): readonly T[] {
  if (prev === next) return prev;
  // Most ticks keep the same IDs in order. Index by ID only if a row moves,
  // and leave the previous array intact until the first actual change.
  let byId: Map<string, T> | undefined;
  let out: T[] | undefined;
  for (let i = 0; i < next.length; i++) {
    const n = next[i];
    let p: T | undefined = prev[i];
    if (p?.id !== n.id) {
      if (!byId) {
        byId = new Map();
        for (const row of prev) byId.set(row.id, row);
      }
      p = byId.get(n.id);
    }
    const row = p && same(p, n) ? p : n;
    if (!out && row !== prev[i]) out = prev.slice(0, i);
    if (out) out.push(row);
  }
  return out ?? (prev.length === next.length ? prev : prev.slice(0, next.length));
}

/**
 * The same for lists of flat records that keep their places (a torrent's files, peers and trackers): each one that is
 * equal to the record that was in its place is that record. Compared by place, not by a key, because two peers or
 * trackers can be equal and must stay two objects.
 */
export function shareInPlace<T extends object>(prev: T[] | undefined, next: T[]): T[] {
  if (!prev) return next;
  let changed = prev.length !== next.length;
  const out = next.map((n, i) => {
    const p = prev[i];
    if (p && sameFlat(p as Record<string, unknown>, n as Record<string, unknown>)) return p;
    changed = true;
    return n;
  });
  return changed ? out : prev;
}

/** True when the pieces grid shows the same picture, so it is not drawn again. */
export function sameCells(a: readonly number[] | null, b: readonly number[]): boolean {
  return !!a && a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Seconds a magnet has looked for peers, in steps for the Transfers list: 5 s for the first minute,
 * 15 s up to ten minutes, then whole minutes. Rounded down, so the shown time is never more than the
 * real one. The row then changes every few seconds instead of every second (a per-second change keeps
 * Android from ever reaching an idle screen). Null stays null.
 */
export function steadyResolvingSecs(secs: number | null | undefined): number | null {
  if (secs == null) return null;
  if (!Number.isFinite(secs) || secs < 0) return 0;
  const step = secs < 60 ? 5 : secs < 600 ? 15 : 60;
  return Math.floor(secs / step) * step;
}
