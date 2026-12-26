import { useCallback } from 'react';
import { Linking } from 'react-native';
import { useEngineActions } from '../../context/EngineContext';
import { haptic } from '../../constants/haptics';
import { failure, type FailureAction } from '../../utils/passwords/errors';
import type { PasswordFailure } from '../../utils/passwords/types';

const NOTICE_MS = 6000;

/** Android's security page, where the screen lock is; its own Settings when a phone has no such page. */
export async function openScreenLockSettings() {
  try {
    await Linking.sendIntent('android.settings.SECURITY_SETTINGS');
  } catch {
    await Linking.openSettings().catch(() => {});
  }
}

/** Says why a call failed, with its button when the screen gives one. Quiet for a prompt the person closed. */
export function useTell() {
  const { showNotice } = useEngineActions();
  return useCallback((reply: PasswordFailure, actions: Partial<Record<FailureAction, () => void>> = {}) => {
    const f = failure(reply);
    if (!f) return;
    haptic('fail');
    const run = f.action === 'settings' ? () => void openScreenLockSettings() : f.action && (actions[f.action] ?? (f.action === 'retryOrDelete' ? actions.retry : undefined));
    showNotice({ message: f.text, ...(run ? { actionLabel: f.label, onAction: run } : {}) }, NOTICE_MS);
  }, [showNotice]);
}
