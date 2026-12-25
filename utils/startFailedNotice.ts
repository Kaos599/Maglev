import { addErrorNotice, addErrorSnackbar, isEngineStopped } from './addErrorNotice';
import { duplicateNotice } from './duplicateNotice';
import { startFailureText } from './signIn';

/**
 * The notice for a download that failed to start when its own screen can't say so: another link has taken the screen, or
 * the person has left it. The same words that screen would use.
 */
export function startFailedNotice(res: Parameters<typeof startFailureText>[0] & { id?: string }) {
  if (res.code === 'DUPLICATE') return duplicateNotice(res.id);
  if (isEngineStopped(res)) return addErrorSnackbar(addErrorNotice(res).notice)[0];
  return { message: startFailureText(res), error: true };
}
