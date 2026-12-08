import { callNative } from './bridge.ts';

/**
 * The part of `expo/fetch` the app uses, in the same shape, so a call site only changes its
 * import: a response with `ok`, `status`, `headers.get`, `text`, `json` and a streamed `body`
 * whose `getReader()` yields `Uint8Array` chunks.
 *
 * The work is `HttpURLConnection` in Kotlin (`platform/network/StreamingFetch.kt`). The head,
 * each chunk, the end and any failure arrive as events of `onStreamingFetch`, each tagged with
 * the request id made here, so two requests in flight can never read each other's reply.
 */

const EVENT = 'onStreamingFetch';

export interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  /** Accepted so the expo/fetch call sites keep compiling. HttpURLConnection sends no cookie jar. */
  credentials?: 'omit' | 'include' | 'same-origin';
}

export interface FetchHeaders {
  get(name: string): string | null;
}

export interface FetchReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(reason?: unknown): Promise<void> | void;
}

export interface FetchBody {
  getReader(): FetchReader;
  cancel(reason?: unknown): Promise<void> | void;
}

export interface FetchResponse {
  ok: boolean;
  status: number;
  headers: FetchHeaders;
  body: FetchBody | null;
  text(): Promise<string>;
  json<T>(): Promise<T>;
}

interface Head {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
}

interface Pending {
  onHead(head: Head): void;
  onChunk(data: Uint8Array): void;
  onEnd(): void;
  onError(error: Error): void;
}

interface EventPayload {
  id?: string;
  type?: string;
  status?: number;
  ok?: boolean;
  headers?: Record<string, string>;
  data?: string;
  message?: string;
}

const pending = new Map<string, Pending>();
let listenerReady: Promise<boolean> | null = null;
let sequence = 0;

/**
 * Subscribes to the module's event once. `callNative` finds the native module's own
 * `addListener`, so this file needs nothing from `bridge.ts` beyond the shared lookup.
 */
function ensureListener(): Promise<boolean> {
  if (!listenerReady) {
    listenerReady = (async () => {
      const subscribing = callNative<{ remove?: () => void }>('addListener', EVENT, dispatch);
      if (!subscribing) return false;
      const subscription = await subscribing.catch(() => null);
      return subscription != null;
    })();
  }
  return listenerReady;
}

function dispatch(raw: unknown): void {
  const event = (raw ?? {}) as EventPayload;
  const id = typeof event.id === 'string' ? event.id : '';
  const target = pending.get(id);
  if (!target) return;
  switch (event.type) {
    case 'head':
      target.onHead({
        status: typeof event.status === 'number' ? event.status : 0,
        ok: event.ok === true,
        headers: event.headers ?? {},
      });
      break;
    case 'chunk':
      target.onChunk(decodeBase64(typeof event.data === 'string' ? event.data : ''));
      break;
    case 'end':
      target.onEnd();
      break;
    case 'error':
      target.onError(new Error(typeof event.message === 'string' && event.message ? event.message : 'The request failed.'));
      break;
  }
}

/** A request id that is unique across app runs: time, a counter and a random tail. */
function newId(): string {
  sequence = (sequence + 1) % Number.MAX_SAFE_INTEGER;
  return `f${Date.now().toString(36)}-${sequence.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function abortError(): Error {
  const error = new Error('The request was stopped.');
  error.name = 'AbortError';
  return error;
}

function makeHeaders(raw: Record<string, string>): FetchHeaders {
  const lower: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) lower[name.toLowerCase()] = String(value);
  return { get: (name) => lower[name.toLowerCase()] ?? null };
}

/**
 * An in-memory readable stream: the subset of `ReadableStream` the call sites use, `getReader()`
 * and `cancel()`. A hand-written one keeps the behaviour identical on every runtime instead of
 * depending on whether Hermes ships a global `ReadableStream`.
 */
class ChunkStream implements FetchBody {
  private chunks: Uint8Array[] = [];
  private waiters: Array<{
    resolve: (result: { done: boolean; value?: Uint8Array }) => void;
    reject: (error: Error) => void;
  }> = [];
  private ended = false;
  private failure: Error | null = null;
  private onCancel: (() => void) | null;

  constructor(onCancel?: () => void) {
    this.onCancel = onCancel ?? null;
  }

  enqueue(chunk: Uint8Array): void {
    if (this.ended || this.failure) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter.resolve({ done: false, value: chunk });
    else this.chunks.push(chunk);
  }

  close(): void {
    if (this.ended || this.failure) return;
    this.ended = true;
    for (const waiter of this.waiters.splice(0)) waiter.resolve({ done: true, value: undefined });
  }

  fail(error: Error): void {
    if (this.ended || this.failure) return;
    this.failure = error;
    for (const waiter of this.waiters.splice(0)) waiter.reject(error);
  }

  cancel(): Promise<void> {
    if (this.ended || this.failure) return Promise.resolve();
    this.ended = true;
    for (const waiter of this.waiters.splice(0)) waiter.resolve({ done: true, value: undefined });
    const cancel = this.onCancel;
    this.onCancel = null;
    cancel?.();
    return Promise.resolve();
  }

  getReader(): FetchReader {
    return { read: () => this.read(), cancel: () => this.cancel() };
  }

  private read(): Promise<{ done: boolean; value?: Uint8Array }> {
    const chunk = this.chunks.shift();
    if (chunk) return Promise.resolve({ done: false, value: chunk });
    if (this.failure) return Promise.reject(this.failure);
    if (this.ended) return Promise.resolve({ done: true, value: undefined });
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }
}

/** Every byte the body still holds. */
async function readAll(body: FetchBody | null): Promise<Uint8Array> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.length > 0) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The Kotlin side sends body chunks as base64; this turns them back into the bytes a reader expects. */
function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let at = 0;
  for (let i = 0; i < clean.length; i++) {
    const value = BASE64.indexOf(clean[i]);
    if (value < 0) continue;
    acc = (acc << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (acc >> bits) & 0xff;
    }
  }
  return at === out.length ? out : out.subarray(0, at);
}

async function parseJson<T>(text: () => Promise<string>): Promise<T> {
  return JSON.parse(await text()) as T;
}

/**
 * Fetches [url] and resolves as soon as the response head arrives; the body keeps streaming
 * afterwards through `response.body`. Rejects on a connection failure, or with an `AbortError`
 * when [FetchInit.signal] is aborted.
 */
export async function fetch(url: string, init: FetchInit = {}): Promise<FetchResponse> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = init.headers ?? {};
  const signal = init.signal;
  if (signal?.aborted) throw abortError();

  const native = await ensureListener();
  if (!native) {
    // Web, Node tests or an older APK: the platform's own fetch is still a real one.
    const fallback = (globalThis as { fetch?: (u: string, i?: FetchInit) => Promise<unknown> }).fetch;
    if (typeof fallback === 'function') return (await fallback(url, init)) as FetchResponse;
    throw new Error("Network requests aren't available in this build.");
  }

  const id = newId();
  // Assigned below, once onAbort exists: cancelling the body must also drop this request's entry.
  let cleanup: () => void = () => {};
  const body = new ChunkStream(() => {
    void callNative('streamFetchAbort', id);
    cleanup();
  });

  let settleHead: { resolve: (head: Head) => void; reject: (error: Error) => void } | null = null;
  const head = new Promise<Head>((resolve, reject) => {
    settleHead = { resolve, reject };
  });

  const onAbort = (): void => {
    void callNative('streamFetchAbort', id);
    const error = abortError();
    body.fail(error);
    settleHead?.reject(error);
    settleHead = null;
    cleanup();
  };

  cleanup = (): void => {
    pending.delete(id);
    signal?.removeEventListener('abort', onAbort);
  };

  pending.set(id, {
    onHead: (h) => {
      settleHead?.resolve(h);
      settleHead = null;
    },
    onChunk: (data) => body.enqueue(data),
    onEnd: () => {
      body.close();
      cleanup();
    },
    onError: (error) => {
      body.fail(error);
      settleHead?.reject(error);
      settleHead = null;
      cleanup();
    },
  });
  signal?.addEventListener('abort', onAbort, { once: true });

  const started = callNative<boolean>('streamFetchStart', id, url, method, headers, init.body ?? null);
  if (!started) {
    cleanup();
    throw new Error("Network requests aren't available in this build.");
  }
  started.catch((error: unknown) => {
    pending.get(id)?.onError(new Error(error instanceof Error ? error.message : 'The request failed.'));
  });

  let answer: Head;
  try {
    answer = await head;
  } catch (error) {
    cleanup();
    throw error;
  }

  const text = (): Promise<string> => readAll(body).then((bytes) => new TextDecoder().decode(bytes));
  return {
    ok: answer.ok,
    status: answer.status,
    headers: makeHeaders(answer.headers),
    body,
    text,
    json: <T>() => parseJson<T>(text),
  };
}
