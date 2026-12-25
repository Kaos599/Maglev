import { router } from 'expo-router';
import { foundTray, queueCopy } from '../constants/copy';

/**
 * The notice after "Add to queue": it says the link is waiting and View goes to Transfers, where it sits under Not
 * started. The singleton router is used, as in duplicateNotice, so a notice raised while a screen closes still works.
 */
export function queuedNotice() {
  return { message: queueCopy.added, actionLabel: queueCopy.view, onAction: () => router.navigate('/'), brief: true, added: true };
}

/** For "Added to Transfers." from a sheet that has no page to open for the download: View goes to Transfers. */
export const toTransfers = { actionLabel: foundTray.view, onAction: () => router.navigate('/'), brief: true, added: true };
