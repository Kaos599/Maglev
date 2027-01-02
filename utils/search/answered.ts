// How many search sources actually answered. Pure: no React, no IO.
import type { SourceStatus } from './types';
import { API_KEY_REFUSED_MESSAGE, REFUSED_MESSAGE } from './http.ts';
import { refusedSourceCopy } from '../../constants/copy.ts';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';

/**
 * A source answered when it returned a list (with or without hits). A source that is still searching,
 * timed out, failed, was blocked or sits behind a Cloudflare check has not answered.
 */
function hasAnswered(s: SourceStatus): boolean {
  return s.state === 'done' || s.state === 'empty';
}

export interface SourceTally {
  total: number;
  answered: number;
  /** Sources that need the user to pass a Cloudflare check (they have not answered). */
  needsCheck: number;
  /** Sources that gave up: timeout, error or blocked. */
  failed: number;
}

export function tallySources(sources: SourceStatus[]): SourceTally {
  let answered = 0;
  let needsCheck = 0;
  let failed = 0;
  for (const s of sources) {
    if (hasAnswered(s)) answered++;
    else if (s.state === 'challenge') needsCheck++;
    else if (s.state === 'timeout' || s.state === 'error' || s.state === 'blocked') failed++;
  }
  return { total: sources.length, answered, needsCheck, failed };
}

/** "1 needs a quick check", "2 need a quick check · 1 didn't respond", or "" when everything answered. */
export function unansweredNote(t: SourceTally): string {
  const checks = t.needsCheck > 0 ? discoveryCopy.search.needsCheck(t.needsCheck) : '';
  const failures = t.failed > 0 ? discoveryCopy.search.failed(t.failed) : '';
  return checks && failures ? discoveryCopy.search.unansweredChecksAndFailures({ checks, failures }) : checks || failures;
}

/**
 * The short line under the result count: "12 of 14 sources" when some did not answer, "No source answered" (bad)
 * when none did, null when all did. A source behind a quick check counts as not answered; the fix hint offers it.
 */
export function sourcesLine(t: SourceTally): { text: string; bad: boolean } | null {
  if (t.total === 0 || t.answered >= t.total) return null;
  if (t.answered === 0) return { text: discoveryCopy.search.noSourceAnswered, bad: true };
  return { text: discoveryCopy.search.sourceCount({ answered: t.answered, total: t.total }), bad: false };
}

/** True when no source answered at all (and there was at least one). */
export function allFailed(t: SourceTally): boolean {
  return t.total > 0 && t.answered === 0 && t.needsCheck + t.failed === t.total;
}

/** "84 results · 1 didn't respond"; "Stopped · " leads when the user stopped the search. */
export function resultsSummary(count: number, t: SourceTally, stopped: boolean): string {
  const note = unansweredNote(t);
  if (note) return stopped ? discoveryCopy.search.summaryStopped(count, { note }) : discoveryCopy.search.summaryRunning(count, { note });
  return stopped ? discoveryCopy.search.stoppedResults(count) : discoveryCopy.search.results(count);
}

/** A plain reason a source did not answer. Built from the state and the message the search already keeps. */
export function unansweredReason(s: SourceStatus): string {
  if (s.state === 'timeout') return discoveryCopy.search.timedOut;
  if (s.state === 'blocked') {
    if (s.failureReason === 'refused-after-check') return refusedSourceCopy.reason;
    if (s.failureReason === 'key-refused') return API_KEY_REFUSED_MESSAGE;
    if (s.failureReason === 'refused') return REFUSED_MESSAGE;
    if (s.message === refusedSourceCopy.reason || s.message === API_KEY_REFUSED_MESSAGE || s.message === REFUSED_MESSAGE) return s.message;
    return discoveryCopy.search.blockedByBotCheck;
  }
  if (s.state === 'challenge') return discoveryCopy.search.needsQuickCheck;
  const m = s.message ?? '';
  if (m === discoveryCopy.search.downForMaintenance || m === discoveryCopy.search.notAnswering) return m;
  if (/^HTTP 5\d\d$/.test(m)) return discoveryCopy.search.notAnswering;
  if (s.failureReason === 'network' || /network|failed to fetch|offline|connection|dns|resolve|timed? ?out/i.test(m)) return discoveryCopy.search.noConnection;
  return discoveryCopy.search.didntRespond;
}

export interface UnansweredSource {
  providerId: string;
  name: string;
  reason: string;
}

/** The sources that did not answer, with their names and reasons, for the sheet behind the note. */
export function unansweredSources(sources: SourceStatus[], nameOf: (id: string) => string): UnansweredSource[] {
  return sources
    .filter((s) => s.state !== 'searching' && !hasAnswered(s))
    .map((s) => ({ providerId: s.providerId, name: nameOf(s.providerId), reason: unansweredReason(s) }));
}

/** True for a status the source gave by refusing: a check, or a plain refusal. */
export const isRefusal = (s: SourceStatus): boolean => s.state === 'challenge' || s.state === 'blocked';

/** A source that refused Maglev right after its check needs no check any more: it counts as one that didn't respond. */
export function asRefused(s: SourceStatus): SourceStatus {
  return { ...s, state: 'blocked', failureReason: 'refused-after-check', message: refusedSourceCopy.reason };
}

/** After the user closes the "needs a quick check" line, it stays away this long. */
const FIX_HINT_QUIET_MS = 24 * 60 * 60 * 1000;

/** Show the fix line when a source needs a check and the user has not closed it in the last 24 hours. */
export function shouldShowFixHint(now: number, dismissedAt: number, needsCheck: number): boolean {
  if (needsCheck <= 0) return false;
  if (!dismissedAt || dismissedAt > now) return true;
  return now - dismissedAt >= FIX_HINT_QUIET_MS;
}

/** Providers that need a check after a search: the ones now behind a check, plus earlier ones that did not answer this time. */
export function nextNeedsCheck(previous: string[], sources: SourceStatus[]): string[] {
  const behind = sources.filter((s) => s.state === 'challenge').map((s) => s.providerId);
  const answered = new Set(sources.filter(hasAnswered).map((s) => s.providerId));
  return [...new Set([...previous.filter((id) => !answered.has(id)), ...behind])];
}
