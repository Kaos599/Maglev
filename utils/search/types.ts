// Search types: categories, the provider interface and the merged result.

export type Category = 'all' | 'movies' | 'tv' | 'anime' | 'music' | 'apps' | 'games' | 'books' | 'other' | 'adult';

export const CATEGORY_ORDER: Category[] = ['all', 'movies', 'tv', 'anime', 'music', 'apps', 'games', 'books', 'other', 'adult'];

export interface SearchResult {
  providerId: string;
  name: string;
  infoHash: string;
  magnet: string;
  /**
   * What an indexer said about privacy. A private row with an empty magnet opens with `torrentUrl`. With neither it only
   * keeps a public duplicate from being opened in its place.
   */
  trackerPolicy?: 'private' | 'unknown' | 'supplied';
  sizeBytes?: number;
  seeders?: number;
  leechers?: number;
  publishedAt?: number;
  category?: Category;
  detailUrl?: string;
  /**
   * An https link to the result's `.torrent` file, set only where the source really gives one. Adding then reads the
   * file first (see withTorrentSource) and falls back to the magnet, because a magnet needs a peer to hand over the
   * file list and some sources have no peers at all. On a private row with no tracker it is the only source, and may be
   * http when it is on the user's own indexer.
   */
  torrentUrl?: string;
  /**
   * A plain https file instead of a torrent. A direct result has no magnet. Its `magnet` is ''
   * and `infoHash` is a `<providerId>:<id>` stand-in.
   */
  directUrl?: string;
}

export interface SearchContext {
  baseUrl: string;
  signal: AbortSignal;
  hideAdult: boolean;
  limit: number;
  /** Drop rows from uploaders that are not trusted, for sources that expose an uploader status (TPB). */
  trustedOnly?: boolean;
  /**
   * True when baseUrl is one the user set (a mirror they typed, a Torznab server): requests built on it may reach the own
   * network. Addresses read from a source's answer never get this.
   */
  userBase?: boolean;
}

export interface SearchProvider {
  id: string;
  name: string;
  abbr: string;
  homepage: string;
  /** Saved aliases can share a request address while keeping distinct source IDs. */
  webRequestKey?: string;
  mirrors: string[];
  categories: Category[];
  nsfw: boolean;
  unsafeReason?: string;
  enabledByDefault: boolean;
  method: 'json' | 'rss' | 'html' | 'torznab';
  canPage: boolean;
  /** Set when the source can sit behind a Cloudflare check: the page the user opens to pass it. */
  cloudflare?: { solverUrl: string };
  search(q: string, category: Category, page: number, ctx: SearchContext): Promise<SearchResult[]>;
  /**
   * For sources whose list page has no magnet (rows come back with `magnet: ''` and a stand-in `infoHash`):
   * fetch the real magnet and info hash when the user adds the result. Use resolveResult() to call it.
   */
  resolveMagnet?(result: SearchResult, signal: AbortSignal, userBase?: string): Promise<{ magnet: string; infoHash: string }>;
}

/** Context handed to the pure parse() functions. */
export interface ParseContext {
  baseUrl: string;
  category: Category;
  hideAdult: boolean;
  limit: number;
  trustedOnly?: boolean;
}

export type SourceState = 'searching' | 'done' | 'empty' | 'timeout' | 'error' | 'blocked' | 'challenge';

/** Known failure causes carried independently of the localized message. */
export type SourceFailureReason = 'refused' | 'key-refused' | 'refused-after-check' | 'network';

export interface SourceStatus {
  providerId: string;
  state: SourceState;
  count: number;
  ms: number;
  message?: string;
  failureReason?: SourceFailureReason;
  /** For a check or a refusal: the page of the source that answered with it. */
  checkPage?: string;
}

export interface MergedResult extends SearchResult {
  /** The selected source's count. Null means unknown even when another source supplied the displayed peak. */
  winnerSeeders?: number | null;
  /** Provider ids that returned this hash, in priority order. */
  sources: string[];
}

export interface SearchUpdate {
  results: MergedResult[];
  /** Hidden zero-seed private and unclassified winners still constrain any duplicate from a provider retry. */
  hiddenPrivateResults?: MergedResult[];
  /** Every queried source is built-in and uses its public endpoint. */
  publicOnly?: boolean;
  /** Queried providers whose effective mirrors are all shipped public endpoints. */
  publicSources?: string[];
  sources: SourceStatus[];
  done: boolean;
}

export type SortKey = 'best' | 'seeders' | 'newest' | 'size' | 'name';
