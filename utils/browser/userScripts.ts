/**
 * Site-specific browser user scripts, persisted in the kv store and read through a hook.
 * Pure functions operate on arrays so tests run them directly; store helpers wrap them.
 *
 * New scripts always start disabled until the user reviews and enables them.
 */
import { useSyncExternalStore } from 'react';
import { kvGet, kvSet } from '../prefs/kv.ts';
import { asciiAddress } from './redirects.ts';

export interface UserScript {
  id: string;
  name: string;
  sites: string[];
  code: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface UserScriptDraft {
  name: string;
  sites: string[];
  code: string;
}

export interface ActiveUserScript {
  id: string;
  sites: string[];
  code: string;
}

export const USER_SCRIPTS_KEY = 'maglev.browser.userScripts.v1';
export const USER_SCRIPTS_CAP = 50;
export const USER_SCRIPT_MAX_NAME = 80;
export const USER_SCRIPT_MAX_SITES = 20;
export const USER_SCRIPT_MAX_CODE = 64 * 1024;

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const IPV6_RE = /^[a-f\d:]*:[a-f\d:]*:[a-f\d:.]*$/i;

function isValidHost(host: string): boolean {
  if (!host || host.length > 253) return false;
  if (host === 'localhost') return true;
  const v4 = IPV4_RE.exec(host);
  if (v4) return v4.slice(1).every((oct) => Number(oct) <= 255);
  if (IPV6_RE.test(host)) return true;
  return DOMAIN_RE.test(host);
}

/**
 * Normalizes a site pattern or URL to a lowercase host without leading `www.` or `*.`.
 * Rejects wildcards (`*`), non-web schemes, bare TLDs, and malformed hosts with `''`.
 * Mirrors `UserScriptRules.normalizeSite` in Kotlin.
 */
export function normalizeScriptSite(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === '*' || trimmed.startsWith('*.') && trimmed.slice(2).trim() === '') return '';
  let s = asciiAddress(trimmed);
  if (s.startsWith('*.')) s = s.slice(2).trim();
  if (!s) return '';
  const schemeMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(s);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return '';
    s = s.slice(schemeMatch[0].length);
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !IPV6_RE.test(s) && !/^\[/.test(s)) {
    // Reject non-web schemes like javascript:, data:, file:, about:, or host:port-less junk.
    const colon = s.indexOf(':');
    const after = s.slice(colon + 1);
    if (!/^\d{1,5}(?:[/?#].*)?$/.test(after)) return '';
  }
  const authority = s.split(/[/?#]/, 1)[0];
  const at = authority.lastIndexOf('@');
  let host = at >= 0 ? authority.slice(at + 1) : authority;
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end < 0) return '';
    const rest = host.slice(end + 1);
    if (rest && !/^:\d{1,5}$/.test(rest)) return '';
    host = host.slice(1, end);
  } else if (host.indexOf(':') === host.lastIndexOf(':')) {
    const colon = host.indexOf(':');
    if (colon >= 0) {
      if (!/^\d{1,5}$/.test(host.slice(colon + 1))) return '';
      host = host.slice(0, colon);
    }
  }
  host = host.toLowerCase().replace(/\.+$/, '');
  if (host.startsWith('www.')) host = host.slice(4);
  return isValidHost(host) ? host : '';
}

/** Extracts the normalized host from an http(s) page URL, or `''` for any non-web or invalid URL. */
export function scriptPageHost(url: string | null | undefined): string {
  const t = (url ?? '').trim();
  const m = /^(https?):\/\/([^/?#]+)/i.exec(t);
  if (!m) return '';
  return normalizeScriptSite(`${m[1].toLowerCase()}://${m[2]}`);
}

/**
 * True when `url` is an http(s) web page whose host matches at least one site in `sites` on a label boundary.
 * Mirrors `UserScriptRules.matches` in Kotlin.
 */
export function matchesScriptUrl(url: string | null | undefined, sites: readonly string[]): boolean {
  const host = scriptPageHost(url);
  if (!host) return false;
  for (const raw of sites) {
    const site = normalizeScriptSite(raw);
    if (site && (host === site || host.endsWith(`.${site}`))) return true;
  }
  return false;
}

/** Splits comma/whitespace-separated site inputs into normalized unique hosts and any invalid tokens. */
export function parseSitesInput(raw: string): { sites: string[]; invalid: string[] } {
  const tokens = (raw ?? '')
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const sites: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const site = normalizeScriptSite(token);
    if (!site) {
      invalid.push(token);
      continue;
    }
    if (!seen.has(site)) {
      seen.add(site);
      sites.push(site);
    }
  }
  return { sites, invalid };
}

export type DraftValidation =
  | { ok: true; draft: UserScriptDraft }
  | { ok: false; errors: { name?: string; sites?: string; code?: string } };

export function validateUserScriptDraft(input: { name: string; sitesText: string; code: string }): DraftValidation {
  const errors: { name?: string; sites?: string; code?: string } = {};
  const name = (input.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name) errors.name = 'Enter a name for this script.';
  else if (name.length > USER_SCRIPT_MAX_NAME) errors.name = `Name must be ${USER_SCRIPT_MAX_NAME} characters or fewer.`;

  const parsed = parseSitesInput(input.sitesText);
  if (parsed.invalid.length > 0) {
    const hasWildcard = parsed.invalid.some((t) => t === '*' || t.startsWith('*'));
    errors.sites = hasWildcard
      ? 'Choose specific sites instead of a wildcard for every site.'
      : 'Enter valid website addresses, such as example.com.';
  } else if (parsed.sites.length === 0) {
    errors.sites = 'Add at least one site where this script can run.';
  } else if (parsed.sites.length > USER_SCRIPT_MAX_SITES) {
    errors.sites = `Add up to ${USER_SCRIPT_MAX_SITES} sites per script.`;
  }

  const code = input.code ?? '';
  if (code.trim().length === 0) errors.code = 'Paste or enter the JavaScript to run.';
  else if (code.length > USER_SCRIPT_MAX_CODE) errors.code = 'Script is too large. Keep it under 64 KB.';

  if (errors.name || errors.sites || errors.code) return { ok: false, errors };
  return { ok: true, draft: { name, sites: parsed.sites, code } };
}

const cleanName = (raw: string) => (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, USER_SCRIPT_MAX_NAME);

function normalizeSitesArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const site = normalizeScriptSite(item);
    if (!site || seen.has(site)) continue;
    seen.add(site);
    out.push(site);
    if (out.length >= USER_SCRIPT_MAX_SITES) break;
  }
  return out;
}

/** Reads stored user scripts and drops malformed entries. Corrupt JSON gives []. */
export function parseUserScripts(raw: string | null | undefined): UserScript[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: UserScript[] = [];
  for (const entry of data) {
    if (!entry || typeof entry !== 'object') continue;
    const o = entry as Record<string, unknown>;
    if (typeof o.id !== 'string' || !o.id || seen.has(o.id)) continue;
    if (typeof o.code !== 'string' || o.code.trim().length === 0 || o.code.length > USER_SCRIPT_MAX_CODE) continue;
    const name = typeof o.name === 'string' ? cleanName(o.name) : '';
    const sites = normalizeSitesArray(o.sites);
    if (!name || sites.length === 0) continue;
    seen.add(o.id);
    const createdAt = typeof o.createdAt === 'number' && Number.isFinite(o.createdAt) ? o.createdAt : 0;
    const updatedAt = typeof o.updatedAt === 'number' && Number.isFinite(o.updatedAt) ? o.updatedAt : createdAt;
    out.push({
      id: o.id,
      name,
      sites,
      code: o.code,
      enabled: o.enabled === true,
      createdAt,
      updatedAt,
    });
    if (out.length >= USER_SCRIPTS_CAP) break;
  }
  return out;
}

export type AddScriptResult = {
  list: UserScript[];
  added: UserScript | null;
  reason: 'added' | 'invalid' | 'full';
};

/**
 * Adds a newly pasted script. New scripts are always saved disabled (`enabled: false`)
 * so the user reviews and enables them explicitly.
 */
export function addScriptTo(
  list: readonly UserScript[],
  draft: UserScriptDraft,
  now: number,
  id: string,
): AddScriptResult {
  if (list.length >= USER_SCRIPTS_CAP) return { list: [...list], added: null, reason: 'full' };
  const name = cleanName(draft.name);
  const sites = normalizeSitesArray(draft.sites);
  const code = draft.code ?? '';
  if (!name || sites.length === 0 || code.trim().length === 0 || code.length > USER_SCRIPT_MAX_CODE) {
    return { list: [...list], added: null, reason: 'invalid' };
  }
  const added: UserScript = {
    id,
    name,
    sites,
    code,
    enabled: false,
    createdAt: now,
    updatedAt: now,
  };
  return { list: [...list, added], added, reason: 'added' };
}

export function updateScriptIn(
  list: readonly UserScript[],
  id: string,
  draft: UserScriptDraft,
  now: number,
): UserScript[] {
  const name = cleanName(draft.name);
  const sites = normalizeSitesArray(draft.sites);
  const code = draft.code ?? '';
  if (!name || sites.length === 0 || code.trim().length === 0 || code.length > USER_SCRIPT_MAX_CODE) {
    return [...list];
  }
  // Editing turns the script off until the user reviews and re-enables the updated version.
  return list.map((s) => (s.id === id ? { ...s, name, sites, code, enabled: false, updatedAt: now } : s));
}

export function setScriptEnabledIn(
  list: readonly UserScript[],
  id: string,
  enabled: boolean,
  now: number,
): UserScript[] {
  return list.map((s) => (s.id === id ? { ...s, enabled, updatedAt: now } : s));
}

export function removeScriptFrom(list: readonly UserScript[], id: string): UserScript[] {
  return list.filter((s) => s.id !== id);
}

export function restoreScriptIn(list: readonly UserScript[], script: UserScript, index: number): UserScript[] {
  if (list.some((s) => s.id === script.id) || list.length >= USER_SCRIPTS_CAP) return [...list];
  const next = [...list];
  next.splice(Math.max(0, Math.min(next.length, index)), 0, script);
  return next;
}

/** Scripts passed to the browser view: only enabled scripts with valid sites and code. */
export function activeScriptsFrom(list: readonly UserScript[]): ActiveUserScript[] {
  return list
    .filter((s) => s.enabled && s.sites.length > 0 && s.code.trim().length > 0)
    .map((s) => ({ id: s.id, sites: s.sites, code: s.code }));
}

/** Merges scripts from a backup, dropping malformed entries, avoiding duplicate ids, and starting them disabled. */
export function mergeUserScripts(existing: readonly UserScript[], incoming: unknown): UserScript[] {
  const out = [...existing];
  if (!Array.isArray(incoming)) return out;
  const ids = new Set(out.map((s) => s.id));
  for (const s of parseUserScripts(JSON.stringify(incoming))) {
    if (out.length >= USER_SCRIPTS_CAP) break;
    if (ids.has(s.id)) continue;
    ids.add(s.id);
    out.push({ ...s, enabled: false });
  }
  return out;
}

// ---- store ----

let cache: UserScript[] | null = null;
let counter = 0;
const listeners = new Set<() => void>();

export function listUserScripts(): UserScript[] {
  if (cache) return cache;
  let raw: string | null = null;
  try {
    raw = kvGet(USER_SCRIPTS_KEY);
  } catch {
    // Unreadable: start empty for this session.
  }
  cache = parseUserScripts(raw);
  return cache;
}

function commit(next: UserScript[]): void {
  cache = next;
  try {
    kvSet(USER_SCRIPTS_KEY, JSON.stringify(next));
  } catch {
    // Kept in memory only.
  }
  listeners.forEach((l) => l());
}

const newId = (now: number) => `us-${now.toString(36)}-${(counter++).toString(36)}`;

export function addUserScript(draft: UserScriptDraft, now: number = Date.now()): AddScriptResult {
  const r = addScriptTo(listUserScripts(), draft, now, newId(now));
  if (r.added) commit(r.list);
  return r;
}

export function updateUserScript(id: string, draft: UserScriptDraft, now: number = Date.now()): void {
  commit(updateScriptIn(listUserScripts(), id, draft, now));
}

export function setUserScriptEnabled(id: string, enabled: boolean, now: number = Date.now()): void {
  commit(setScriptEnabledIn(listUserScripts(), id, enabled, now));
}

export function removeUserScript(id: string): { script: UserScript; index: number } | null {
  const list = listUserScripts();
  const index = list.findIndex((s) => s.id === id);
  if (index < 0) return null;
  commit(removeScriptFrom(list, id));
  return { script: list[index], index };
}

export function restoreUserScript(script: UserScript, index: number): void {
  const before = listUserScripts();
  const next = restoreScriptIn(before, script, index);
  if (next.length !== before.length) commit(next);
}

export function importUserScripts(incoming: unknown): number {
  const before = listUserScripts();
  const next = mergeUserScripts(before, incoming);
  if (next.length === before.length) return 0;
  commit(next);
  return next.length - before.length;
}

export function subscribeUserScripts(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useUserScripts(): UserScript[] {
  return useSyncExternalStore(subscribeUserScripts, listUserScripts, listUserScripts);
}
