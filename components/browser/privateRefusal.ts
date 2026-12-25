/** Which words a refused file of a private tab gets. Pure, so scripts run it without React or native modules. */

/** `open`: its session was used. `closed`: that session is over. `none`: it never had one, like a link pasted while a private tab is open, or its sign-in could not be read. */
export type PrivateSessionState = 'open' | 'closed' | 'none';

/** Answers a site may give because the sign-in was missing. A page in place of the file is often its sign-in page. */
const REFUSED = new Set(['LINK_REFUSED', 'AUTH_REQUIRED', 'NOT_A_FILE']);

/** Null: the usual words fit. */
export function privateRefusal(res: { code?: string; httpStatus?: number | null }, state: PrivateSessionState): 'closed' | 'none' | null {
  if (state === 'open') return null;
  return REFUSED.has((res.code ?? '').toUpperCase()) || res.httpStatus === 401 || res.httpStatus === 403 ? state : null;
}
