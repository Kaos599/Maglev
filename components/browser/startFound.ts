/**
 * One found file into Transfers: probeUrl first (so a page that is not a file is refused), then addDownload with
 * the page's cookie, referer and user agent. The single-download sheet and the batch both use this path.
 * The engine and the header builder are passed in so the function runs without React or native modules.
 */
import type { DownloadOptions, EngineResult, UrlProbe } from '../../modules/maglev-engine/src/MaglevEngine.types';
import { mediaName } from './defaultName';
import { pageUrlOption } from './pageUrlOption';

export interface StartDeps {
  headersFor: (t: { url: string; pageUrl: string; userAgent: string; referer?: string | null; noReferer?: boolean; isPrivate: boolean; session?: string | null }) => Promise<NonNullable<DownloadOptions['headers']>>;
  probeUrl: (url: string, options?: DownloadOptions) => Promise<({ ok: true } & UrlProbe) | { ok: false; code: string; debugMessage: string; httpStatus?: number | null }>;
  startDownload: (url: string, options?: DownloadOptions) => Promise<EngineResult<{ id: string }>>;
}

// What the engine answers when its own time limit on a check runs out (engine.rs, `run`). A refusal, a block or a
// failed connection comes back under its own code.
const CHECK_TIMED_OUT = 'That took too long. Try again.';

export async function startFound(
  deps: StartDeps,
  t: { url: string; pageUrl: string; userAgent: string; referer?: string | null; noReferer?: boolean; isPrivate?: boolean; session?: string | null; /** The download must not remember its page. */ noPage?: boolean },
  extra: Pick<DownloadOptions, 'name' | 'sort' | 'category' | 'folder' | 'stats' | 'paused' | 'queued' | 'allowLan' | 'origin'> = {},
  suggestName?: (probe: UrlProbe) => string | undefined,
  /** Set for a file whose type is already known: a check that only timed out adds it, under this name or the engine's. */
  ifSlow?: { name?: string },
): Promise<{ ok: true; id: string } | { ok: false; code?: string; debugMessage?: string }> {
  const headers = await deps.headersFor({ ...t, isPrivate: t.isPrivate === true });
  const probe = await deps.probeUrl(t.url, { headers, ...(extra.allowLan ? { allowLan: true } : {}) });
  // The download waits out a slow server and retries by itself; the check doesn't.
  const slow = !probe.ok && !!ifSlow && probe.code === 'INTERNAL' && probe.debugMessage === CHECK_TIMED_OUT;
  if (!probe.ok && !slow) return { ok: false, code: probe.code, debugMessage: probe.debugMessage };
  // The browser may have found the URL before the server sent a media type.
  const suggested = extra.name || (probe.ok ? suggestName?.(probe) : ifSlow?.name);
  const original = suggested || (probe.ok ? probe.name : '');
  const name = original && mediaName(original, probe.ok ? probe.contentType : undefined);
  const res = await deps.startDownload(t.url, {
    // From a private tab: no page is kept, and the link is never asked with the normal session.
    headers, ...(t.isPrivate ? { privateTab: true } : t.noPage ? {} : pageUrlOption(t.pageUrl)), ...extra,
    ...(name && (suggested || name !== original) ? { name } : {}),
  });
  return res.ok ? { ok: true, id: res.id } : { ok: false, code: res.code, debugMessage: res.debugMessage };
}
