import { empty, notices, refusedSourceCopy } from '../constants/copy.ts';
import { transfersCopy } from '../constants/transfersCopy.ts';
import { engineText } from './engineText.ts';

export const START_ENGINE_LABEL = transfersCopy.actions.startEngine;
const PICK_FOLDER_LABEL = transfersCopy.actions.pickAgain;

export interface AddNotice {
  tone: 'info' | 'danger';
  title: string;
  body?: string;
  actionLabel?: string;
  action?: 'startEngine';
  onAction?: () => void;
  /** How long the notice stays, when longer than the default. */
  durationMs?: number;
}

/** True when an add failed because the native engine is stopped and the automatic restart did not work. */
export function isEngineStopped(e: unknown): boolean {
  const x = e as { code?: string; engineStopped?: boolean } | null;
  return x?.code === 'NOT_INITIALIZED' || x?.engineStopped === true;
}

/** Body for a stopped engine: the real reason, or a plain fallback when the engine gave none. */
export function engineStoppedBody(e: unknown): string {
  const x = e as { code?: string; message?: string; debugMessage?: string } | null;
  const m = x?.debugMessage ?? x?.message;
  // The bare "isn't running yet" text is what a failed restart replaces; do not show it as a reason.
  if (!m || (x?.code === 'NOT_INITIALIZED' && /isn't running/.test(m))) return empty.engineStopped.noReason;
  return engineText({ debugMessage: m }, empty.engineStopped.noReason);
}

/**
 * Maps an engine add failure to plain copy. The Error carries `.code`.
 * `startEngine` (when given) becomes the "Start the downloader" button of the stopped-engine notice.
 * `page` is the result's own page, for a source that shows the magnet only there: when it asks for a check, the browser
 * can pass it and Maglev can't.
 */
export function addErrorNotice(
  e: unknown,
  startEngine?: () => void,
  page?: { source: string; open: () => void },
): { duplicate: boolean; notice: AddNotice } {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'DUPLICATE') {
    return { duplicate: true, notice: { tone: 'info', title: notices.addError.duplicate } };
  }
  if (code === 'LAN_ADDRESS') {
    return { duplicate: false, notice: { tone: 'danger', title: notices.addError.localAddress, durationMs: 12_000 } };
  }
  if (code === 'INVALID_SOURCE') {
    return { duplicate: false, notice: { tone: 'danger', title: notices.addError.badLink } };
  }
  if (isEngineStopped(e)) {
    return {
      duplicate: false,
      notice: {
        tone: 'danger',
        title: empty.engineStopped.title,
        body: engineStoppedBody(e),
        ...(startEngine ? { action: 'startEngine', actionLabel: START_ENGINE_LABEL, onAction: startEngine, durationMs: 12_000 } : {}),
      },
    };
  }
  if (page && (e as { kind?: string } | null)?.kind === 'challenge') {
    return {
      duplicate: false,
      notice: { tone: 'danger', title: notices.search.pageCheck(page.source), actionLabel: refusedSourceCopy.open(page.source), onAction: page.open, durationMs: 12_000 },
    };
  }
  const message = engineText(e instanceof Error ? e : undefined, notices.addError.tryAgain);
  return { duplicate: false, notice: { tone: 'danger', title: notices.addError.failed, body: message } };
}

/** A title and what follows it as one line of sentences: the app's notice has no separate body. */
export function noticeLine(title: string, body?: string): string {
  return [title, body].filter((s): s is string => !!s).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ');
}

/** The arguments for `showNotice` that say an add failed: the same words, button and time on screen. */
export function addErrorSnackbar(n: AddNotice): [{ message: string; actionLabel?: string; onAction?: () => void; error?: boolean; stopped?: boolean }, number | undefined] {
  return [
    {
      message: noticeLine(n.title, n.body),
      ...(n.actionLabel ? { actionLabel: n.actionLabel, onAction: n.onAction } : {}),
      ...(n.action === 'startEngine' ? { stopped: true } : {}),
      ...(n.tone === 'danger' ? { error: true } : {}),
    },
    n.durationMs,
  ];
}

export type EngineFailureAction = 'startEngine' | 'pickFolder';

/**
 * What the "engine failed to start" screen offers first. A permission or storage failure goes to the folder
 * picker ("Pick folder again"); everything else restarts.
 */
export function engineFailureAction(code?: string): { action: EngineFailureAction; label: string } {
  if (code === 'PERMISSION' || code === 'DISK_FULL' || code === 'STORAGE_UNAVAILABLE') {
    return { action: 'pickFolder', label: PICK_FOLDER_LABEL };
  }
  return { action: 'startEngine', label: START_ENGINE_LABEL };
}
