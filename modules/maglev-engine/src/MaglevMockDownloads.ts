import type {
  DownloadError,
  DownloadConflict,
  DownloadOptions,
  DownloadResumeResult,
  DownloadSnapshot,
  EngineErrorCode,
  EngineResult,
  UrlProbe,
} from './MaglevEngine.types.ts';
import { displayUrl, nameFromUrl, parseDownloadUrl, sanitizeFileName } from './downloadLink.ts';

/**
 * Dev and web simulation of URL downloads. Same validation and the same error
 * codes as the Rust engine; only the bytes are invented. Never used in a release build (see MaglevNativeBridge).
 *
 * Words in a link steer the simulation, so every download state can be reached by hand:
 * `404` HTTP_STATUS, `auth` AUTH_REQUIRED (401), `httpauth` the same from a site that asks for a name and password itself, `refused` LINK_REFUSED (403), `sitecheck` SITE_CHECK, `pageinstead` PAGE_INSTEAD, `.html` NOT_A_FILE, `offline` NETWORK, `expire` link expires half way
 * (needs_link), `changed` FILE_CHANGED half way, `noresume` a server without resume.
 */

/** Rule tags an item can be exempted from. */
const EXEMPTABLE = new Set(['wifi_only', 'battery', 'charging_only', 'schedule', 'seed_metered']);
const MAX_ACTIVE = 3;
const SPEED = 2_000_000;
const MIN = 1_000_000;
const SPAN = 400_000_000;

export interface MockDownloadHooks {
  /** A governance tag (`wifi_only`, `battery`, ...) while transfers are blocked, else null. */
  blockedReason: () => string | null;
  folder: () => string;
  changed: () => void;
  /** The simulated link is mobile data. Absent means unmetered. */
  metered?: () => boolean;
  /** Boost is running: parts of every download come over mobile data. Absent means no. */
  boosting?: () => boolean;
  /** Reports the bytes a step moved over mobile data for Boost, so the simulator can count them. */
  boostBytes?: (n: number) => void;
}

/** Share of a boosted download that comes over mobile data in the simulation. */
const BOOST_SHARE = 0.3;
const BOOST_PARTS = 4;
const BOOST_PARTS_MOBILE = 1;

/** A link the simulation treats as one Boost cannot use (the real engine skips video sites, debrid and signed-in links). */
const boostSkipped = (i: { url: string; debridJobId?: string | null }) => !!i.debridJobId || /youtube|googlevideo|auth/i.test(i.url);

interface Item extends Omit<DownloadSnapshot, 'downLimitBps'> {
  url: string;
  limit: number;
  /** The size the add carried, shown until the link first answers. */
  seenSize: number | null;
  /** Added with Add to queue and not started since. */
  queued?: boolean;
  pageUrl?: string | null;
  origin?: string | null;
  /** Ticks left in `resolving` before the probe answers. */
  resolveTicks: number;
  /** `asksPassword`: a 401 with an HTTP sign-in (Basic or Digest). */
  probeFail: { code: EngineErrorCode; message: string; httpStatus?: number; asksPassword?: boolean } | null;
  sawExpire: boolean;
  sawChanged: boolean;
  needsRestart: boolean;
  privateTab?: boolean;
  /** What the site got of the session it last said no to, and its noes (PassedCheck.tla: three at most). */
  sessionUsed?: string;
  sessionTries?: number;
  /** The open of the page that asked last, and whether it may ask once more because the page was opened again. */
  sessionOpen?: string;
  sessionMore?: boolean;
  /** Milliseconds spent in `downloading`. The seconds, finish time and byte counts live on the snapshot fields. */
  activeMs: number;
}

/** What the engine saves of a page URL: the secret-looking query keys (and the fragment) cut off, the other keys kept, and nothing when it ends up empty. */
export function cleanPageUrl(raw: string | undefined | null): string | null {
  const t = (raw ?? '').trim();
  if (!t) return null;
  const q = t.indexOf('?');
  if (q < 0) return t;
  const secret = /(^|[^a-z0-9])(token|secret|password|passwd|pwd|signature|sig|session|sessionid|apikey|key|auth|jwt|sign)([^a-z0-9]|$)/i;
  const pairs = t.slice(q + 1).split('#')[0].split('&');
  const kept = pairs.filter((kv) => !secret.test(kv.split('=')[0] ?? ''));
  if (kept.length === pairs.length) return t;
  return (t.slice(0, q) + (kept.length ? `?${kept.join('&')}` : '')) || null;
}

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Answers that keep a download waiting for you: a check, a sign-in, a refusal, a page in place of the file. */
const SITE_STOPS: ReadonlySet<string> = new Set(['AUTH_REQUIRED', 'LINK_REFUSED', 'SITE_CHECK', 'PAGE_INSTEAD']);
const SESSION_TRIES = 3;

/** The snapshot's `sessionWait`: whether the browser's session may still be tried on a stopped link. */
function sessionWaitOf(i: Item): DownloadSnapshot['sessionWait'] {
  // The browser keeps the password of an HTTP sign-in, so no session of it gets the file.
  if (i.error?.code === 'AUTH_REQUIRED' && i.probeFail?.asksPassword) return null;
  if (i.state !== 'needs_link' || !SITE_STOPS.has(i.error?.code ?? '') || i.privateTab || i.fromRead || i.debridJobId) return null;
  return (i.sessionTries ?? 0) < SESSION_TRIES ? 'open' : 'over';
}

/** Size of the file behind a link. The query is ignored, so a refreshed link to the same file has the same size. */
export function mockSizeFor(url: string): number {
  return MIN + (hash(url.split(/[?#]/)[0]) % SPAN);
}

function probeFailure(url: string): Item['probeFail'] {
  const u = url.toLowerCase();
  if (u.includes('offline')) return { code: 'NETWORK', message: "Couldn't reach that link. Check your connection and the address." };
  if (u.includes('httpauth')) return { code: 'AUTH_REQUIRED', message: 'This site wants you to sign in.', httpStatus: 401, asksPassword: true };
  if (u.includes('auth')) return { code: 'AUTH_REQUIRED', message: 'This site wants you to sign in.', httpStatus: 401 };
  if (u.includes('sitecheck')) return { code: 'SITE_CHECK', message: 'This site wants to check that a person is there.', httpStatus: 403 };
  if (u.includes('pageinstead')) return { code: 'PAGE_INSTEAD', message: 'The site sent a web page instead of the file.' };
  if (u.includes('refused')) return { code: 'LINK_REFUSED', message: 'The site refused this link. Open its page again, then retry.', httpStatus: 403 };
  if (u.includes('404')) return { code: 'HTTP_STATUS', message: "The file isn't there (404).", httpStatus: 404 };
  if (/\.html?(?:[?#]|$)/.test(u)) return { code: 'NOT_A_FILE', message: 'This link opens a web page, not a file.' };
  return null;
}

function errorFor(code: DownloadError['code'], httpStatus?: number): DownloadError {
  switch (code) {
    case 'HTTP_STATUS':
      return { code, httpStatus: httpStatus ?? null, message: `The server returned an error (${httpStatus ?? '?'}).` };
    case 'FILE_CHANGED':
      return { code, message: 'That link points to a different file' };
    case 'NOT_A_FILE':
      return { code, message: 'This link opens a web page, not a file.' };
    case 'CHECKSUM_MISMATCH':
      return { code, message: "File doesn't match the checksum." };
    case 'PERMISSION':
      return { code, message: "Maglev can't write to that folder." };
    case 'AUTH_REQUIRED':
      return { code, message: 'This site wants you to sign in.', httpStatus: httpStatus ?? null };
    case 'LINK_REFUSED':
      return { code, message: 'The site refused this link. Open its page again, then retry.', httpStatus: httpStatus ?? null };
    case 'SITE_CHECK':
      return { code, message: 'This site wants to check that a person is there.', httpStatus: httpStatus ?? null };
    case 'PAGE_INSTEAD':
      return { code, message: 'The site sent a web page instead of the file.' };
    case 'LINK_EXPIRED':
      return { code, message: 'Link expired', httpStatus: httpStatus ?? null };
    default:
      return { code: 'NETWORK', message: "Couldn't reach the server. Check your connection, then retry." };
  }
}

const fail = (code: EngineErrorCode, message: string, extra: { id?: string; httpStatus?: number } = {}): EngineResult<any> => ({
  ok: false,
  code,
  message,
  ...extra,
});

export class MockDownloads {
  private items = new Map<string, Item>();
  private seq = 0;
  private hooks: MockDownloadHooks;

  constructor(hooks: MockDownloadHooks) {
    this.hooks = hooks;
  }

  private boostOn(i: { url: string; debridJobId?: string | null }): boolean {
    return this.hooks.boosting?.() === true && !boostSkipped(i);
  }

  /** Whether any download is running, read straight from the items: the boosting hook asks this, and building snapshots would ask the hook again. */
  anyRunning(): boolean {
    for (const i of this.items.values()) if (i.state === 'downloading') return true;
    return false;
  }

  snapshots(): DownloadSnapshot[] {
    return [...this.items.values()]
      .sort((a, b) => a.addedAt - b.addedAt || (a.id < b.id ? -1 : 1))
      .map((i) => ({
        id: i.id,
        transferInstance: i.transferInstance,
        urlDisplay: i.urlDisplay,
        backupLinkWhole: !i.privateTab && !i.debridJobId && i.urlDisplay === i.url,
        name: i.name,
        state: i.state,
        pausedBy: i.state === 'paused' ? i.pausedBy : null,
        ...(i.queued && i.state === 'paused' && i.downloaded === 0 ? { notStarted: true } : {}),
        allowedAnyway: i.allowedAnyway === true,
        pageUrl: i.pageUrl ?? null,
        sessionWait: sessionWaitOf(i),
        origin: i.origin ?? null,
        ...(i.fromRead ? { fromRead: true } : {}),
        ...(i.extractAudio ? { extractAudio: true } : {}),
        size: i.size ?? i.seenSize,
        downloaded: i.downloaded,
        downBps: i.state === 'downloading' ? i.downBps : 0,
        eta: i.state === 'downloading' && i.size != null && i.downBps > 0 ? Math.ceil((i.size - i.downloaded) / i.downBps) : -1,
        segmentsActive: i.state === 'downloading' ? (this.boostOn(i) ? BOOST_PARTS : 1) : 0,
        ...(i.state === 'downloading' && this.boostOn(i) ? { segmentsMobile: BOOST_PARTS_MOBILE } : {}),
        ...(this.hooks.boosting && boostSkipped(i) ? { boostOff: true } : {}),
        downLimitBps: i.limit,
        resumable: i.resumable,
        folder: i.folder,
        addedAt: i.addedAt,
        error: i.error,
        notice: i.notice ?? null,
        activeSecs: Math.floor(i.activeMs / 1000),
        finishedAt: i.finishedAt ?? 0,
        sessionBytes: i.sessionBytes ?? 0,
        bytesWifi: i.bytesWifi ?? 0,
        bytesMobile: i.bytesMobile ?? 0,
        boostMobileBytes: i.boostMobileBytes ?? 0,
        privateTab: i.privateTab === true,
        ...(i.debridJobId ? { debridJobId: i.debridJobId, fileKey: i.fileKey ?? null, secretLink: true } : {}),
      }));
  }

  /** Marks a download as one file of a debrid job (the mock's stand-in for Rust's `debrid_job_id` and `file_key`). */
  tagForDebrid(id: string, jobId: string, fileKey: string): void {
    const i = this.items.get(id);
    if (i) {
      i.debridJobId = jobId;
      i.fileKey = fileKey;
    }
  }

  instanceOf(id: string): string | undefined {
    return this.items.get(id)?.transferInstance;
  }

  stateOf(id: string): DownloadSnapshot['state'] | null {
    return this.items.get(id)?.state ?? null;
  }

  private checkOptions(options: DownloadOptions | undefined): EngineResult<any> | null {
    const o = options ?? {};
    // Legacy callers may request up to 256. Android caps these at 32. The mock never opens range requests.
    if (o.segments !== undefined && (!Number.isInteger(o.segments) || o.segments < 0 || o.segments > 256)) {
      return fail('INVALID_ARGUMENT', 'Use 1 to 32 parts or Auto');
    }
    if (o.expectedHash) return fail('UNSUPPORTED', "Checking a checksum isn't available yet");
    if (o.stream) return fail('STREAM_UNSUPPORTED', "Maglev can't save this kind of stream yet.");
    if (o.extractAudio && o.parts) return fail('INVALID_ARGUMENT', "Those download options aren't valid");
    return null;
  }

  async probeUrl(url: string, options: DownloadOptions): Promise<EngineResult<UrlProbe>> {
    const bad = this.checkOptions(options);
    if (bad) return bad;
    const check = parseDownloadUrl(url);
    if (!check.ok) return fail('INVALID_SOURCE', 'That link doesn\'t start with http or https.');
    const f = probeFailure(check.url);
    if (f) return fail(f.code, f.message, f.httpStatus !== undefined ? { httpStatus: f.httpStatus } : {});
    return {
      ok: true,
      name: options?.name ? sanitizeFileName(options.name) : nameFromUrl(check.url),
      size: mockSizeFor(check.url),
      resumable: !check.url.toLowerCase().includes('noresume'),
      splittable: !/noresume|noetag/.test(check.url.toLowerCase()),
      urlDisplay: check.display,
      contentType: null,
    };
  }

  /** Bind the simulated add to the same inputs even when no transfer matched. */
  plan(url: string, options: DownloadOptions): string {
    const folder = options.folder || this.hooks.folder();
    return hash(JSON.stringify([url, folder, options.name, options.sort, options.category])).toString(16);
  }

  private workNameTaken(folder: string, name: string): boolean {
    const part = name + '.part';
    const sidecar = name + '.maglev-dl.json';
    return [...this.items.values()].some(r => r.folder === folder && (r.name === part || r.name === sidecar));
  }

  /** The mock has no filesystem. Keep its URL and name matching separate from display URLs. */
  conflict(url: string, options: DownloadOptions): DownloadConflict | null {
    const parsed = parseDownloadUrl(url);
    if (!parsed.ok) return null;
    const folder = options.folder || this.hooks.folder();
    const name = options.name && sanitizeFileName(options.name);
    const rows = [...this.items.values()];
    const owner = rows.find(r => r.folder === folder && r.name === name);
    const i = owner ?? rows.find(r => r.url === parsed.url);
    if (!i) return null;
    const plain = !i.stream && !i.queued && !i.debridJobId && !i.extractAudio;
    const resumable = plain && ['paused', 'error', 'needs_link'].includes(i.state)
      && (i.downloaded > 0 || !this.workNameTaken(i.folder, i.name));
    const ticket = hash(JSON.stringify([parsed.url, folder, name, i.url, i.id, i.state, i.downloaded])).toString(16);
    return { id: i.id, name: i.name, state: i.state, ticket, resumable,
      replaceable: !!owner && resumable && i.downloaded === 0 };
  }

  async add(url: string, options: DownloadOptions): Promise<EngineResult<{ id: string }>> {
    const bad = this.checkOptions(options);
    if (bad) return bad;
    const check = parseDownloadUrl(url);
    if (!check.ok) return fail('INVALID_SOURCE', 'That link doesn\'t start with http or https.');
    const folder = options?.folder || this.hooks.folder();
    let name = options?.name ? sanitizeFileName(options.name) : nameFromUrl(check.url);
    if (options.duplicateAction) {
      if (options.duplicateAction !== 'replace' && options.duplicatePlan !== this.plan(url, options)) {
        return fail('DUPLICATE', 'Check the file again.');
      }
      const hit = this.conflict(url, options);
      if (options.duplicateAction === 'keep') {
        const original = name;
        const dot = original.lastIndexOf('.');
        const cut = dot > 0 ? dot : original.length;
        let n = 1;
        while (this.workNameTaken(folder, name) || [...this.items.values()].some(r => r.folder === folder && r.name === name)) {
          name = original.slice(0, cut) + ' (' + n++ + ')' + original.slice(cut);
        }
      } else if (options.duplicateAction === 'replace' && hit?.id && hit.replaceable && hit.ticket === options.duplicateTicket) {
        this.items.delete(hit.id);
      } else if (hit || options.duplicateAction === 'replace') {
        return fail('DUPLICATE', 'Check this download again.', { id: hit?.id ?? undefined });
      }
    } else for (const i of this.items.values()) {
      if (
        i.url === check.url
        && i.folder === folder
        && i.state !== 'finished'
        && (i.extractAudio === true) === (options?.extractAudio === true)
      ) {
        return fail('DUPLICATE', 'This link is already in your downloads', { id: i.id });
      }
    }
    const idDigits = options.restoreFromBackup ? 32 : 12;
    const id = `dl_${(++this.seq).toString(16).padStart(idDigits, '0')}`;
    const item: Item = {
      id,
      transferInstance: `mock-${id}`,
      url: check.url,
      urlDisplay: check.display,
      name,
      state: 'resolving',
      pausedBy: null,
      size: null,
      downloaded: 0,
      downBps: 0,
      eta: -1,
      segmentsActive: 0,
      resumable: false,
      folder,
      addedAt: Math.floor(Date.now() / 1000) + this.seq,
      error: null,
      notice: null,
      limit: options?.downLimitBps ?? 0,
      seenSize: Number.isSafeInteger(options?.seenSize) && options.seenSize! > 0 && !options.stream && !options.parts ? options.seenSize! : null,
      pageUrl: cleanPageUrl(options?.pageUrl),
      origin: options?.origin ?? null,
      ...(options?.privateTab ? { privateTab: true } : {}),
      ...(options?.fromRead && cleanPageUrl(options?.pageUrl) ? { fromRead: true } : {}),
      ...(options?.extractAudio ? { extractAudio: true } : {}),
      resolveTicks: 1,
      probeFail: probeFailure(check.url),
      sawExpire: false,
      sawChanged: false,
      needsRestart: false,
      activeMs: 0,
      finishedAt: 0,
      sessionBytes: 0,
      bytesWifi: 0,
      bytesMobile: 0,
    };
    if (options?.paused || options?.queued) item.pausedBy = 'user';
    if (options?.queued) item.queued = true;
    if (item.pausedBy === 'user' && (options.duplicateAction === 'check' || options.restoreFromBackup)) item.state = 'paused';
    this.items.set(id, item);
    this.hooks.changed();
    return { ok: true, id };
  }

  pause(id: string): EngineResult {
    const i = this.items.get(id);
    if (!i) return fail('NOT_FOUND', "That download isn't in your list");
    if (i.state === 'downloading' || i.state === 'queued') {
      i.state = 'paused';
      i.pausedBy = 'user';
      i.allowedAnyway = false;
      i.downBps = 0;
      this.hooks.changed();
    }
    return { ok: true };
  }

  /** Resume and exempt the item from the rule pauses until it finishes or the user pauses it. */
  resumeAnyway(id: string): DownloadResumeResult {
    const i = this.items.get(id);
    if (!i) return fail('NOT_FOUND', "That download isn't in your list");
    i.allowedAnyway = true;
    return this.resume(id);
  }

  resume(id: string): DownloadResumeResult {
    const i = this.items.get(id);
    if (!i) return fail('NOT_FOUND', "That download isn't in your list");
    i.queued = false;
    if (i.state === 'resolving' && i.pausedBy === 'user') {
      i.pausedBy = null;
      this.hooks.changed();
      return { ok: true, started: true };
    }
    if (i.state === 'paused') {
      i.state = i.resolveTicks > 0 ? 'resolving' : 'queued';
      i.pausedBy = null;
      this.hooks.changed();
      return { ok: true, started: true };
    }
    return { ok: true };
  }

  retry(id: string): EngineResult {
    const i = this.items.get(id);
    if (!i) return fail('NOT_FOUND', "That download isn't in your list");
    if (i.state !== 'error') return fail('INVALID_STATE', 'Only a failed download can be retried');
    if (i.error?.code === 'FILE_CHANGED' || i.error?.code === 'CHECKSUM_MISMATCH' || i.needsRestart) {
      i.downloaded = 0;
      i.size = null;
      i.needsRestart = false;
      i.sawChanged = true; // the restarted file is the new one
      if (i.error?.code === 'FILE_CHANGED') {
        // A different file, so the old counts go.
        i.activeMs = 0;
        i.finishedAt = 0;
        i.sessionBytes = 0;
        i.bytesWifi = 0;
        i.bytesMobile = 0;
      }
    }
    // Trying again is a start by hand, so an Add to queue row doesn't end paused again.
    if (i.queued) {
      i.queued = false;
      i.pausedBy = null;
    }
    i.state = 'resolving';
    i.resolveTicks = 1;
    i.error = null;
    i.probeFail = probeFailure(i.url);
    this.hooks.changed();
    return { ok: true };
  }

  remove(id: string, _deleteFiles: boolean): EngineResult {
    if (!this.items.delete(id)) return fail('NOT_FOUND', "That download isn't in your list");
    this.hooks.changed();
    return { ok: true };
  }

  /** Asks a stopped link again with the browser's session, as Rust does. A cookie with "passed" is a check that was done. */
  private refreshSession(id: string, options: DownloadOptions): EngineResult {
    const i = this.items.get(id);
    if (!i) return fail('NOT_FOUND', "That download isn't in your list");
    const h = options.headers ?? {};
    // Only the cookies the link's own site gets make a session.
    const host = /^https?:\/\/([^/:?#]+)/i.exec(i.url)?.[1].toLowerCase() ?? '';
    const own = (h.Cookies ?? []).filter((c) => host === c.host || (!c.hostOnly && host.endsWith(`.${c.host}`)));
    const session = JSON.stringify([h.Cookie ?? '', own, h['User-Agent'] ?? '']);
    const wait = sessionWaitOf(i);
    if (wait && options.sessionOpen && options.sessionOpen !== i.sessionOpen) {
      i.sessionMore = i.sessionOpen !== undefined || (i.sessionTries ?? 0) > 0;
      i.sessionOpen = options.sessionOpen;
    }
    const changed = session !== i.sessionUsed;
    const tap = options.sessionTap === true;
    if (!wait || !(tap || (wait === 'over' ? changed && i.sessionMore : changed || i.sessionMore))) {
      return fail('INVALID_STATE', "This download can't be asked again with that session");
    }
    const f = i.probeFail;
    const passed = !f || session.includes('passed');
    if (!passed) {
      i.sessionUsed = session;
      if (!tap && !i.sessionMore) i.sessionTries = (i.sessionTries ?? 0) + 1;
    }
    if (!tap || passed) i.sessionMore = false;
    this.hooks.changed();
    if (f && !passed) return fail(f.code, f.message, f.httpStatus !== undefined ? { httpStatus: f.httpStatus } : {});
    i.probeFail = null;
    i.sessionTries = 0;
    i.error = null;
    i.state = 'queued';
    return { ok: true };
  }

  async refreshUrl(id: string, url: string, options: DownloadOptions): Promise<EngineResult> {
    if (options?.session) return this.refreshSession(id, options);
    const bad = this.checkOptions(options);
    if (bad) return bad;
    const check = parseDownloadUrl(url);
    if (!check.ok) return fail('INVALID_SOURCE', 'That link doesn\'t start with http or https.');
    const i = this.items.get(id);
    if (!i) return fail('NOT_FOUND', "That download isn't in your list");
    // Same rules as Rust's refresh_url: needs_link as before; a paused plain file keeps its bytes on the same file,
    // is left alone on another file, and starts over from 0 with `restart`.
    if (options.duplicateTicket) {
      const hit = this.conflict(url, options);
      if (options.duplicatePlan !== this.plan(url, options) || !hit?.resumable || hit.id !== id || hit.ticket !== options.duplicateTicket) return fail('INVALID_STATE', 'Check again.');
      if (i.size != null && mockSizeFor(check.url) !== i.size) return fail('FILE_CHANGED', 'Different file');
      if (options.restart) return fail('INVALID_STATE', 'Check again.');
    }
    const paused = i.state === 'paused' || !!options.duplicateTicket;
    if (i.state !== 'needs_link' && !paused) {
      const working = i.state === 'downloading' || i.state === 'queued' || i.state === 'resolving';
      return fail('INVALID_STATE', working ? 'Pause the download first, then give it a new link' : "This download doesn't need a new link");
    }
    if (options?.restart && !paused) return fail('INVALID_STATE', 'Only a paused download can start over with a new link');
    if (paused && i.stream) return fail('INVALID_STATE', 'A video stream takes a new link only when it needs one');
    const f = probeFailure(check.url);
    if (f) return fail(f.code, f.message, f.httpStatus !== undefined ? { httpStatus: f.httpStatus } : {});
    if (paused) {
      if (!options?.restart && i.size != null && mockSizeFor(check.url) !== i.size) return fail('FILE_CHANGED', 'That link points to a different file');
      i.url = check.url;
      i.urlDisplay = displayUrl(check.url);
      i.seenSize = null;
      if (options?.pageUrl !== undefined) i.pageUrl = cleanPageUrl(options.pageUrl);
      if (options?.restart) {
        i.downloaded = 0;
        i.size = null;
        i.state = 'queued';
        i.pausedBy = null;
      }
      if (options.duplicateTicket) {
        i.state = 'queued';
        i.pausedBy = null;
        i.error = null;
      }
      this.hooks.changed();
      return { ok: true };
    }
    if (i.size != null && mockSizeFor(check.url) !== i.size) {
      i.state = 'error';
      i.error = errorFor('FILE_CHANGED');
      this.hooks.changed();
      return fail('FILE_CHANGED', 'That link points to a different file');
    }
    i.url = check.url;
    i.urlDisplay = displayUrl(check.url);
    if (options?.pageUrl !== undefined) i.pageUrl = cleanPageUrl(options.pageUrl);
    i.sawExpire = true; // do not expire again
    i.sessionTries = 0;
    i.probeFail = null;
    i.state = 'queued';
    i.error = null;
    this.hooks.changed();
    return { ok: true };
  }

  setLimits(id: string, limits: { downLimitBps: number }): EngineResult {
    const i = this.items.get(id);
    if (!i) return fail('NOT_FOUND', "That download isn't in your list");
    i.limit = Math.max(0, Math.floor(limits?.downLimitBps ?? 0));
    return { ok: true };
  }

  /** Advances the simulation by `seconds`. Returns the downloads that finished in this step. */
  step(seconds: number): DownloadSnapshot[] {
    const done: DownloadSnapshot[] = [];
    const blockedAll = this.hooks.blockedReason();
    let active = [...this.items.values()].filter((i) => i.state === 'downloading').length;
    let changed = false;
    for (const i of [...this.items.values()].sort((a, b) => a.addedAt - b.addedAt)) {
      const blocked = i.allowedAnyway && blockedAll && EXEMPTABLE.has(blockedAll) ? null : blockedAll;
      switch (i.state) {
        case 'resolving': {
          if (--i.resolveTicks > 0) break;
          changed = true;
          if (i.probeFail?.code !== 'NETWORK') i.seenSize = null;
          if (i.probeFail) {
            const f = i.probeFail;
            if (SITE_STOPS.has(f.code)) {
              i.state = 'needs_link';
              i.error = errorFor(f.code as DownloadError['code'], f.httpStatus);
            } else {
              i.state = 'error';
              i.error = errorFor(f.code as DownloadError['code'], f.httpStatus);
            }
            break;
          }
          i.size = i.size ?? mockSizeFor(i.url);
          i.resumable = !i.url.toLowerCase().includes('noresume');
          if (i.pausedBy === 'user') {
            i.state = 'paused';
          } else if (blocked || active >= MAX_ACTIVE) {
            i.state = 'queued';
          } else {
            i.state = 'downloading';
            active++;
          }
          break;
        }
        case 'queued': {
          if (!blocked && active < MAX_ACTIVE) {
            i.state = 'downloading';
            active++;
            changed = true;
          }
          break;
        }
        case 'paused': {
          // A governance pause clears by itself; a user pause waits for Resume (the user's pause wins).
          if (i.pausedBy && i.pausedBy !== 'user' && i.pausedBy !== 'storage_full' && i.pausedBy !== blocked) {
            i.state = 'queued';
            i.pausedBy = null;
            changed = true;
          }
          break;
        }
        case 'downloading': {
          if (blocked) {
            i.state = 'paused';
            i.pausedBy = blocked;
            i.downBps = 0;
            active--;
            changed = true;
            break;
          }
          const speed = i.limit > 0 ? Math.min(i.limit, SPEED) : SPEED;
          i.downBps = speed;
          const had = i.downloaded;
          i.downloaded = Math.min(i.size ?? 0, i.downloaded + Math.floor(speed * seconds));
          // Time and bytes count only while downloading.
          const got = i.downloaded - had;
          i.activeMs += Math.round(seconds * 1000);
          i.sessionBytes = (i.sessionBytes ?? 0) + got;
          if (this.hooks.metered?.()) i.bytesMobile = (i.bytesMobile ?? 0) + got;
          else if (this.boostOn(i)) {
            const mobile = Math.floor(got * BOOST_SHARE);
            i.bytesMobile = (i.bytesMobile ?? 0) + mobile;
            i.boostMobileBytes = (i.boostMobileBytes ?? 0) + mobile;
            i.bytesWifi = (i.bytesWifi ?? 0) + got - mobile;
            this.hooks.boostBytes?.(mobile);
          } else i.bytesWifi = (i.bytesWifi ?? 0) + got;
          const frac = i.size ? i.downloaded / i.size : 0;
          if (!i.sawExpire && i.url.toLowerCase().includes('expire') && frac >= 0.5) {
            i.sawExpire = true;
            i.state = 'needs_link';
            i.error = errorFor('LINK_EXPIRED', 410);
            i.downBps = 0;
            active--;
          } else if (!i.sawChanged && i.url.toLowerCase().includes('changed') && frac >= 0.3) {
            i.sawChanged = true;
            i.state = 'error';
            i.error = errorFor('FILE_CHANGED');
            i.downBps = 0;
            active--;
          } else if (i.size != null && i.downloaded >= i.size) {
            i.state = 'verifying';
            i.downBps = 0;
            active--;
          }
          changed = true;
          break;
        }
        case 'verifying': {
          i.state = 'finished';
          if (!i.finishedAt) i.finishedAt = Math.max(1, Math.floor(Date.now() / 1000));
          i.allowedAnyway = false;
          changed = true;
          done.push(this.snapshots().find((s) => s.id === i.id)!);
          break;
        }
        default:
          break;
      }
    }
    if (changed) this.hooks.changed();
    return done;
  }

  /** Used by tests and by the engine's shutdown. */
  clear(): void {
    this.items.clear();
  }
}
