/**
 * One list check. Pure: every outside thing (fetch, signature check, network
 * facts, stored serial, applying) comes in through `ListDeps`, so Node tests run it with fakes.
 * The request carries no cookies and no identifiers: no custom headers, `credentials: 'omit'`.
 */
import { parseSourcesFile, type SourcesFile } from './schema.ts';
import {
  adListAllowed,
  netVerdict,
  serialDecision,
  type AdResult,
  type FailedWhy,
  type ListsEvent,
  type ListsNet,
  type ListsState,
  type NetRules,
  type SourcesResult,
} from './machine.ts';

export const SOURCES_URL = 'https://harshdayal.dev/maglev/lists/sources.json';
export const SIGNATURE_URL = `${SOURCES_URL}.sig`;
export const FETCH_TIMEOUT_MS = 15_000;
/** The most the source file may hold. */
export const SOURCES_MAX_BYTES = 512 * 1024;
/** The signature is a short base64 string; anything bigger is not one. */
const SIG_MAX_CHARS = 1024;

export type TextFetch = (
  url: string,
  init: { signal?: AbortSignal; beforeRequest?: () => Promise<void>; credentials?: 'omit' | 'same-origin' | 'include' },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

class ListFetchError extends Error {
  readonly why: FailedWhy;
  constructor(why: FailedWhy) {
    super(why);
    this.why = why;
  }
}

async function getText(fetchImpl: TextFetch, url: string, signal: AbortSignal | undefined, maxChars: number, beforeRequest: () => Promise<void>): Promise<string> {
  let res;
  try {
    res = await fetchImpl(url, { signal, credentials: 'omit', beforeRequest });
  } catch (error) {
    if (error instanceof ListFetchError) throw error;
    throw new ListFetchError('network');
  }
  if (!res.ok) throw new ListFetchError('http');
  try {
    const text = await res.text();
    // Leave one extra character so the caller can reject an oversized response.
    return text.length > maxChars ? text.slice(0, maxChars + 1) : text;
  } catch {
    throw new ListFetchError('network');
  }
}

// A transport can ignore cancellation while a body is being read. Release the screen
// at the deadline, but do not start another pair on this transport until both settle.
const inFlight = new WeakMap<TextFetch, Promise<void>>();

/** Wait for an earlier abort, without overlapping it or waiting indefinitely. */
async function waitForPrevious(pending: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([pending, new Promise<void>((resolve) => { timer = setTimeout(resolve, FETCH_TIMEOUT_MS); })]);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSources(fetchImpl: TextFetch, beforeRequest: () => Promise<void>, onHttpFailure: () => void): Promise<{ body: string; sig: string }> {
  if (inFlight.has(fetchImpl)) throw new ListFetchError('network');
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ListFetchError('network'));
      controller.abort();
    }, FETCH_TIMEOUT_MS);
  });
  const pair = [
    getText(fetchImpl, SOURCES_URL, controller.signal, SOURCES_MAX_BYTES, beforeRequest),
    getText(fetchImpl, SIGNATURE_URL, controller.signal, SIG_MAX_CHARS, beforeRequest),
  ];
  const settled = Promise.allSettled(pair).then(() => { inFlight.delete(fetchImpl); });
  inFlight.set(fetchImpl, settled);
  try {
    const [body, sig] = await Promise.race([Promise.all(pair), deadline]);
    return { body, sig: sig.trim() };
  } catch (error) {
    // A restart during the bounded drain must already see the HTTP failure.
    if (error instanceof ListFetchError && error.why === 'http') onHttpFailure();
    controller.abort();
    await Promise.race([settled, deadline]).catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** How many provider entries differ between two files (added, removed or changed). */
export function countChangedSources(prev: SourcesFile | null, next: SourcesFile): number {
  let n = 0;
  for (const key of ['sources', 'subtitles'] as const) {
    const a = prev?.[key] ?? {};
    const b = next[key] ?? {};
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[id] ?? null) !== JSON.stringify(b[id] ?? null)) n++;
    }
  }
  return n;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The file's `blocklistUrls` become the default list address. They replace the user's addresses only when those
 * still equal the previous default; a list the user chose is kept. Returns the new addresses, or null for no change.
 */
export function nextBlocklistUrls(userUrls: readonly string[], previousDefault: readonly string[], fileUrls: readonly string[] | undefined): string[] | null {
  if (!fileUrls || fileUrls.length === 0) return null;
  if (!sameList(userUrls, previousDefault)) return null;
  return sameList(userUrls, fileUrls) ? null : fileUrls.slice();
}

export interface AdUpdateOutcome {
  ok: boolean;
  code?: string;
  domains?: number;
  changed?: boolean;
  /** Nothing to report (no browser to block for, or a list that is on isn't in use yet): shown as skipped, not as a failed check. */
  skipped?: boolean;
  /** The run waits for the browser to load the engine: the 24 h gate must not count it as a check. */
  waits?: boolean;
}

export interface ListDeps {
  now(): number;
  fetch: TextFetch;
  verify(body: string, sigB64: string): Promise<boolean>;
  /** Provider ids the file may describe. */
  known: ReadonlySet<string>;
  /** Subtitle provider ids the file may describe. Omit to keep every id. */
  knownSubtitles?: ReadonlySet<string>;
  net(): Promise<ListsNet | null>;
  rules(): NetRules;
  appliedSerial(manual: boolean): number;
  /** Stores a verified newer file. A null result means it no longer advances the durable or applied serial. */
  apply(file: SourcesFile, manual: boolean): number | null;
  /** Records a successful check only if this serial is still present on disk. */
  recordSourcesCurrent(serial: number, manual: boolean): boolean;
  /** Runs the ad list update with the user's current addresses. */
  updateAdList(conditional: boolean, manual: boolean): Promise<AdUpdateOutcome>;
  dispatch(e: ListsEvent): ListsState;
  /** At least one requested row is already in use. */
  isBusy(part: ListCheckPart): boolean;
  /** The visit must still be active and the automatic switch on before each phase. */
  automaticAllowed?(): boolean;
  /** The visit ended after sources succeeded, before filters had their turn. */
  interruptedAfterSources?(): void;
  /** Throttle completed automatic failures without counting them as successful checks. */
  backoff?(row: 'sources' | 'ad'): void;
  /** Advance the shared daily gate when the requested work is covered; manual combined checks keep their existing behavior. */
  markChecked(at: number | null): void;
  /** The 24 h gate's current time. Omit when nothing needs to put it back. */
  lastChecked?(): number | null;
}

export function adResultOf(o: AdUpdateOutcome): AdResult {
  if (o.ok) return o.changed === false ? { kind: 'notModified' } : { kind: 'updated', domains: o.domains ?? 0 };
  if (o.skipped) return { kind: 'skipped' };
  switch (o.code) {
    case 'BLOCKED':
      return { kind: 'failed', why: 'blocked' };
    case 'HTTP_STATUS':
      return { kind: 'failed', why: 'http' };
    case 'LIST_INVALID':
    case 'LIST_TOO_LARGE':
      return { kind: 'failed', why: 'invalid' };
    default:
      return { kind: 'failed', why: 'network' };
  }
}

async function checkSourcesHalf(d: ListDeps, allowed: () => boolean, manual: boolean): Promise<SourcesResult> {
  let got: { body: string; sig: string };
  try {
    got = await fetchSources(d.fetch, async () => {
      const net = await d.net().catch(() => null);
      const verdict = netVerdict(net, d.rules());
      // An automatic hold preserves the prior result. A tap reports the current cause.
      if (!allowed()) throw new ListFetchError('blocked');
      if (verdict !== 'ok') throw new ListFetchError(manual ? verdict : 'blocked');
    }, () => { if (!manual) d.backoff?.('sources'); });
  } catch (e) {
    return { kind: 'failed', why: e instanceof ListFetchError ? e.why : 'network' };
  }
  d.dispatch({ type: 'fetched' });
  let signed = false;
  try {
    signed = await d.verify(got.body, got.sig);
  } catch {
    signed = false;
  }
  if (!signed) return { kind: 'rejected', why: 'signature' };
  const parsed = parseSourcesFile(got.body, d.known, d.knownSubtitles);
  if (!parsed.ok) return { kind: 'rejected', why: 'schema' };
  try {
    const decision = serialDecision(parsed.file.serial, d.appliedSerial(manual));
    if (decision === 'rollback') return { kind: 'rejected', why: 'serial' };
    if (decision === 'unchanged') {
      return d.recordSourcesCurrent(parsed.file.serial, manual) ? { kind: 'unchanged' } : { kind: 'rejected', why: 'serial' };
    }
    const changed = d.apply(parsed.file, manual);
    return changed === null ? { kind: 'rejected', why: 'serial' } : { kind: 'applied', changed };
  } catch {
    return { kind: 'failed', why: 'storage' };
  }
}

/** Each button runs one row. A daily check runs the rows still due for this visit. */
export type ListCheckPart = 'both' | 'sources' | 'ad';

/**
 * Runs a check: the source file first, then the ad list. `manual` is "Check now": it ignores the 24 h gate (the
 * caller's job) and allows a metered link for the ad list. `part` limits a manual check to one half, so a button
 * only works (and spins) for its own list. Returns false when a check was already running.
 */
export async function runListCheck(d: ListDeps, opts: { manual: boolean; part?: ListCheckPart }): Promise<boolean> {
  const part = opts.part ?? 'both';
  if (d.isBusy(part)) return false;
  const doSources = part !== 'ad';
  const doAd = part !== 'sources';
  const automatic = !opts.manual;
  const allowed = () => !automatic || !d.automaticAllowed || d.automaticAllowed();
  // Reserve before yielding. A cancelled automatic check must not replace a previous manual result.
  if (automatic) d.dispatch({ type: 'reserveAutomatic', sources: doSources, ad: doAd });
  else if (doSources) d.dispatch({ type: 'start', keepAd: !doAd });
  else d.dispatch({ type: 'adStart' });
  const previous = doSources ? inFlight.get(d.fetch) : undefined;
  if (previous) await waitForPrevious(previous);
  const net = await d.net().catch(() => null);
  const verdict = netVerdict(net, d.rules());
  if (automatic && (!allowed() || verdict !== 'ok')) {
    d.dispatch({ type: 'cancelAutomatic' });
    return false;
  }
  if (verdict !== 'ok') {
    if (doSources) d.dispatch({ type: 'sourcesResult', result: { kind: 'failed', why: verdict } });
    if (doAd) d.dispatch({ type: 'adResult', result: { kind: 'failed', why: verdict } });
    return true;
  }
  // Keep the daily gate untouched until the final network and lifecycle checks have passed.
  const before = d.lastChecked?.() ?? null;
  // A bounded wait can expire while the old transport is still draining. This
  // visit may check filters, but cannot count an unstarted source check as done.
  const sourceDeferred = doSources && inFlight.has(d.fetch);
  const manualAt = !sourceDeferred && !automatic && part === 'both' ? d.now() : null;
  let markedManual = false;
  // On a filters-only visit the coordinator owns the source credit or retry delay.
  let sourcesDone = automatic && !doSources;
  if (doSources) {
    if (automatic) d.dispatch({ type: 'beginReserved', row: 'sources' });
    const sources = await checkSourcesHalf(d, allowed, opts.manual).catch((): SourcesResult => ({ kind: 'failed', why: 'network' }));
    sourcesDone = sources.kind === 'applied' || sources.kind === 'unchanged';
    // Keep the manual attempt time, but wait to stamp it until a storage failure can no longer hide a retry.
    const storageFailed = sources.kind === 'failed' && sources.why === 'storage';
    if (manualAt !== null && !storageFailed) {
      d.markChecked(manualAt);
      markedManual = true;
    }
    // HTTP was recorded before drainage. Do not move its expiry to the end of the wait.
    // A pure timeout still draining, or a policy hold, leaves the visit retryable.
    const held = sources.kind === 'failed' && sources.why === 'blocked';
    const terminal = sources.kind === 'failed' && sources.why === 'http';
    if (automatic && !sourcesDone && !sourceDeferred && !held && !terminal && !inFlight.has(d.fetch)) d.backoff?.('sources');
    d.dispatch({ type: 'sourcesResult', result: sources });
  }
  if (!doAd) {
    if (automatic && sourcesDone && !sourceDeferred) {
      const at = d.now();
      if (allowed()) d.markChecked(at);
    }
    return true;
  }
  if (!allowed()) {
    if (sourcesDone) d.interruptedAfterSources?.();
    d.dispatch({ type: 'cancelAutomatic' });
    return true;
  }
  // Sources can take long enough for the connection to change before filters start.
  const adNet = automatic ? await d.net().catch(() => null) : net;
  if (!allowed()) {
    if (sourcesDone) d.interruptedAfterSources?.();
    d.dispatch({ type: 'cancelAutomatic' });
    return true;
  }
  if (adListAllowed(adNet, d.rules(), opts.manual)) {
    if (automatic) d.dispatch({ type: 'beginReserved', row: 'ad' });
    else if (doSources) d.dispatch({ type: 'adStart' });
    let outcome: AdUpdateOutcome;
    try {
      outcome = await d.updateAdList(true, opts.manual);
    } catch {
      outcome = { ok: false, code: 'NETWORK' };
    }
    // A low-memory phone defers filters until the browser exists. Retry only the
    // missing row on the next visit if sources already succeeded.
    if (markedManual && outcome.waits && !outcome.ok) d.markChecked(before);
    // A blocked or interrupted operation can retry when the browser or network becomes available.
    if (automatic && !outcome.ok && !outcome.waits && outcome.code !== 'BLOCKED' && outcome.code !== 'INVALID_STATE') {
      d.backoff?.('ad');
    }
    const result = adResultOf(outcome);
    // A tap on Check now on a phone with no browser says why the ad lists weren't used; an automatic check stays quiet.
    const deferred = automatic && !outcome.ok && (outcome.waits || outcome.code === 'NO_WEBVIEW' ||
      outcome.code === 'BLOCKED' || outcome.code === 'INVALID_STATE');
    d.dispatch({ type: 'adResult', deferred, result: outcome.code === 'NO_WEBVIEW' && opts.manual ? { kind: 'skipped', reason: 'noBrowser' } : result });
    if (automatic) {
      const at = d.now();
      if (sourcesDone && !sourceDeferred && outcome.ok && allowed()) d.markChecked(at);
      else if (sourcesDone) d.interruptedAfterSources?.();
    }
  } else {
    d.dispatch({ type: 'adResult', result: { kind: 'skipped' } });
    if (automatic && sourcesDone) d.interruptedAfterSources?.();
  }
  return true;
}
