/**
 * Tracker address rules. The same rules run in Rust (`native/maglev-core/src/trackers.rs`),
 * in the mock engine and in the Add tracker sheet, so a bad line is caught before it is sent and the three agree.
 */
import { ipv4Bytes, ipv6Groups } from '../../../utils/ownNetwork.ts';
import { accountControlsCopy } from '../../../constants/accountControlsCopy.ts';

export const MAX_TRACKERS_PER_CALL = 100;
const MAX_URL_LEN = 2048;

function splitUrl(s: string): { scheme: string; authority: string; tail: string } | null {
  const at = s.indexOf('://');
  if (at < 0) return null;
  const rest = s.slice(at + 3);
  const end = rest.search(/[/?#]/);
  const cut = end < 0 ? rest.length : end;
  return { scheme: s.slice(0, at).toLowerCase(), authority: rest.slice(0, cut).toLowerCase(), tail: rest.slice(cut) };
}

function stripDefaultPort(scheme: string, authority: string): string {
  const def = scheme === 'http' ? ':80' : scheme === 'https' ? ':443' : null;
  if (def && authority.endsWith(def) && authority.length > def.length) return authority.slice(0, -def.length);
  return authority;
}

/** Form two addresses are compared in: lower case scheme and host, no default port, "/" for an empty path, no fragment. */
export function trackerKey(url: string): string {
  const t = url.trim();
  const p = splitUrl(t);
  if (!p) return t;
  const tail = p.tail.split('#')[0] || '/';
  return `${p.scheme}://${stripDefaultPort(p.scheme, p.authority)}${tail}`;
}

export type TrackerUrlCheck = { ok: true; url: string } | { ok: false; reason: string };

type TrackerReason = keyof typeof accountControlsCopy.trackers.reasons;
type TrackerAddressCheck = { ok: true; url: string } | { ok: false; reason: TrackerReason };

function checkTrackerAddress(raw: string): TrackerAddressCheck {
  const t = raw.trim();
  const bad = (reason: TrackerReason): TrackerAddressCheck => ({ ok: false, reason });
  if (!t) return bad('empty');
  if (t.length > MAX_URL_LEN) return bad('tooLong');
  if (/[\s\u0000-\u001f\u007f]/.test(t)) return bad('whitespace');
  const p = splitUrl(t);
  if (!p) return bad('missingScheme');
  if (p.scheme !== 'http' && p.scheme !== 'https' && p.scheme !== 'udp') {
    return bad('unsupportedScheme');
  }
  const a = p.authority;
  if (!a) return bad('missingHost');
  if (a.includes('@')) return bad('credentials');
  let host: string;
  let port: string | null;
  if (a.startsWith('[')) {
    const close = a.indexOf(']');
    if (close < 0) return bad('unclosedIpv6');
    host = a.slice(1, close);
    if (!/^[0-9a-f:.]+$/.test(host) || !ipv6Groups(host)) return bad('invalidIpv6');
    const after = a.slice(close + 1);
    if (after === '') port = null;
    else if (after.startsWith(':')) port = after.slice(1);
    else return bad('invalidPort');
  } else {
    const colon = a.lastIndexOf(':');
    host = colon < 0 ? a : a.slice(0, colon);
    port = colon < 0 ? null : a.slice(colon + 1);
    if (!host) return bad('missingHost');
    if (!/^[a-z0-9._-]+$/.test(host)) return bad('invalidHost');
    const address = host.replace(/\.$/, '');
    if (/^[\d.]+$/.test(host) && !ipv4Bytes(address)) return bad('invalidIpv4');
  }
  if (!host) return bad('missingHost');
  if (port !== null) {
    const n = /^\d+$/.test(port) ? Number(port) : NaN;
    if (!(n > 0 && n <= 65535)) return bad('invalidPort');
  } else if (p.scheme === 'udp') {
    return bad('missingUdpPort');
  }
  return { ok: true, url: trackerKey(t) };
}

/** Checks one announce URL (http, https or udp) and returns its canonical form, or a short reason. */
export function validateTrackerUrl(raw: string): TrackerUrlCheck {
  const result = checkTrackerAddress(raw);
  return result.ok ? result : { ok: false, reason: accountControlsCopy.trackers.reasons[result.reason] };
}

export type TrackerListCheck = { ok: true; urls: string[] } | { ok: false; message: string };

/** Checks a list of lines. Blank lines are ignored and repeats are dropped. One bad line fails the whole list. */
export function checkTrackerLines(lines: readonly string[]): TrackerListCheck {
  const words = accountControlsCopy.trackers;
  const urls: string[] = [];
  const seen = new Set<string>();
  let count = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    count += 1;
    if (count > MAX_TRACKERS_PER_CALL) return { ok: false, message: words.limit({ limit: MAX_TRACKERS_PER_CALL }) };
    const r = checkTrackerAddress(line);
    if (!r.ok) {
      const shown = Array.from(line).slice(0, 60).join('');
      return { ok: false, message: words.invalid({ address: shown, reason: words.reasons[r.reason] }) };
    }
    const key = trackerKey(r.url);
    if (!seen.has(key)) {
      seen.add(key);
      urls.push(r.url);
    }
  }
  if (urls.length === 0) return { ok: false, message: words.empty };
  return { ok: true, urls };
}

/** Pasted text: one address per line (any whitespace also separates, since an address has none). */
export function checkTrackerText(text: string): TrackerListCheck {
  return checkTrackerLines(text.split(/\s+/));
}

/** An empty or partially malformed download must never displace the previous list. */
export function parseTrackerImport(body: string): string[] | null {
  if (body.length > 524288) return null;
  const imported = new Set<string>();
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const result = checkTrackerAddress(line);
    if (!result.ok) return null;
    imported.add(result.url);
    if (imported.size > 1000) return null;
  }
  return imported.size ? [...imported] : null;
}
