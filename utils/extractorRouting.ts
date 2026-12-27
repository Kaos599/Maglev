/** A decision for the new reader route only; existing routes keep their own behaviour. */
export type ReaderRoute = 'existing' | 'blocked' | 'specific';

export interface ReaderRouteInput {
  kind: 'page' | 'file' | 'cloud' | 'stream' | 'magnet';
  /** Established by the caller; a URL's shape alone cannot establish that it is public. */
  publicPage: boolean;
  explicit: boolean;
  privacy: 'regular' | 'private' | 'unknown';
  denied: boolean;
  /** Identities of the actual reader and the reader from which the index was made. */
  installedId: string | null;
  indexId: string | null;
  match: 'specific' | 'unknown';
}

/** This policy does not make requests, classify URLs, or supply a reader index. */
export function routeReader(input: ReaderRouteInput): ReaderRoute {
  if (input.kind !== 'page') return 'existing';
  if (input.publicPage !== true || input.explicit !== true ||
      input.privacy !== 'regular' || input.denied !== false) return 'blocked';
  if (typeof input.installedId !== 'string' || !input.installedId || input.installedId !== input.indexId ||
      (input.match !== 'specific' && input.match !== 'unknown')) return 'blocked';
  if (input.match === 'specific') return 'specific';
  return 'blocked';
}
