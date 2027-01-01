import type { MediaSearchApi as MediaApi, MediaProvider as Provider } from '../../modules/maglev-engine/src/MaglevEngine.types';
export type { MediaApi };

export const mediaNames = { youtube: 'YouTube', soundcloud: 'SoundCloud', bilibili: 'Bilibili', all: 'All media' };
export type MediaScope = keyof typeof mediaNames;
export type MediaItem = {
  provider: Provider;
  url: string;
  title: string;
  creator?: string;
  duration?: number;
  thumbnail?: string;
};
export type MediaUpdate = { items: MediaItem[]; pending: number; errors: string[]; hasMore?: boolean };
export type MediaSearchHandle = (() => void) & { more(): void };
const canonical = {
  youtube: /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/,
  soundcloud: /^https:\/\/soundcloud\.com\/[\w-]+\/[\w-]+$/,
  bilibili: /^https:\/\/www\.bilibili\.com\/video\/(?:BV\w+|av\d+)\/?$/,
};

function text(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 300) : '';
}

/** Keep only canonical media pages belonging to the provider that was asked. */
export function mediaItems(provider: Provider, input: unknown): MediaItem[] {
  if (!Array.isArray(input)) throw new Error('Invalid reply');
  const rows = new Map<string, MediaItem>();
  for (const row of input.slice(0, 50)) {
    const title = text(row?.title);
    if (!title || typeof row.url !== 'string' || !canonical[provider].test(row.url) || rows.has(row.url)) continue;
    const thumbnail = typeof row.thumbnail === 'string' && row.thumbnail.startsWith('https://') ? row.thumbnail : undefined;
    rows.set(row.url, { provider, url: row.url, title, creator: text(row.creator), thumbnail,
      duration: Number.isFinite(row.duration) && row.duration > 0 ? row.duration : undefined });
  }
  return Array.from(rows.values());
}

/** Format only a duration returned by the provider. */
export function mediaDuration(seconds?: number): string {
  if (!seconds || seconds < 0 || !Number.isFinite(seconds)) return '';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return (hours ? hours + ':' + pad(minutes) : minutes) + ':' + pad(Math.floor(seconds % 60));
}

let sequence = 0;
/** Each provider owns a cursor. Only successful pages advance, so a retry preserves earlier results. */
export function searchMedia(
  api: MediaApi, scope: MediaScope, query: string, notify: (update: MediaUpdate) => void,
): MediaSearchHandle {
  const providers: Provider[] = scope === 'all' ? ['youtube', 'soundcloud'] : [scope];
  const next = new Map<Provider, number>(providers.map(provider => [provider, 0]));
  const pending = new Set<string>();
  const items = new Map<string, MediaItem>();
  const errors = new Map<Provider, string>();
  const publish = () => notify({
    items: [...items.values()], errors: [...errors.values()], pending: pending.size,
    hasMore: pending.size === 0 && next.size > 0,
  });

  async function read(provider: Provider, page: number, id: string) {
    try {
      const raw = await api.mediaLabSearch(provider, query.trim(), id, page);
      if (!pending.has(id)) return;
      const result = JSON.parse(raw);
      const error = text(result.error);
      if (error) {
        errors.set(provider, mediaNames[provider] + ' · ' + error);
      } else {
        const rows = mediaItems(provider, result.items);
        if (!rows.length && result.items.length) throw new Error('No valid media links');
        for (const row of rows) if (!items.has(row.url)) items.set(row.url, row);
        if (result.hasMore === true && page < 10) next.set(provider, page + 1);
        else next.delete(provider);
      }
    } catch {
      if (pending.has(id)) errors.set(provider, 'Could not search ' + mediaNames[provider] + '. Try again.');
    }
    if (pending.delete(id)) publish();
  }

  function load(announce: boolean) {
    if (pending.size || !next.size) return;
    const requested = [...next].filter(([provider]) => !errors.size || errors.has(provider));
    const jobs = requested.map(([provider, page]) => {
      const id = 'media-' + Date.now() + '-' + ++sequence;
      pending.add(id);
      return { provider, page, id };
    });
    errors.clear();
    if (announce) publish();
    for (const { provider, page, id } of jobs) if (pending.has(id)) void read(provider, page, id);
  }

  function cancel() {
    const ids = [...pending];
    pending.clear();
    for (const id of ids) {
      try { void Promise.resolve(api.mediaLabCancel(id)).catch(() => {}); } catch { /* Ignore replies even if native cancellation failed. */ }
    }
  }

  load(false);
  return Object.assign(cancel, { more: () => load(true) });
}
