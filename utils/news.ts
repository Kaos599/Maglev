import type { NewsState, NewsUse } from 'maglev-engine';
import { remindersCopy as copy } from '../constants/copy.ts';

/** Import evidence, never consent or refusal strikes. A failed read is different from an empty store. */
export function newsHistory(star: string | null, watches: string | null, browser: boolean | null, video: boolean | null) {
  const used: NewsUse[] = [];
  if (browser) used.push('browser');
  if (video) used.push('video');
  let knownHistory = browser !== null && video !== null;
  try {
    const old = star === null ? {} : JSON.parse(star);
    if (!old || typeof old !== 'object' || Array.isArray(old) ||
      ('never' in old && typeof old.never !== 'boolean') ||
      ('starred' in old && typeof old.starred !== 'boolean') ||
      ('dismissCount' in old && (!Number.isSafeInteger(old.dismissCount) || old.dismissCount < 0)) ||
      (old.lastDismissedAt != null && (!Number.isFinite(old.lastDismissedAt) || old.lastDismissedAt < 0))) {
      knownHistory = false;
    } else if (old.starred || old.never || old.dismissCount > 0 || old.lastDismissedAt != null) {
      used.push('support');
    }
  } catch {
    knownHistory = false;
  }
  try {
    const list = watches === null ? [] : JSON.parse(watches);
    if (!Array.isArray(list)) knownHistory = false;
    else if (list.length) used.push('watches');
  } catch {
    knownHistory = false;
  }
  return { knownHistory, used };
}

/** Channel blocking affects delivery, never the saved switch. */
export function reminderRow(state: NewsState | null) {
  const checked = !!state?.enabled && !state.locked;
  return {
    checked,
    disabled: !state || state.locked,
    body: !state ? copy.unavailable : state.locked ? copy.locked : checked ? copy.body + ' ' + copy.stop : copy.body,
  };
}
