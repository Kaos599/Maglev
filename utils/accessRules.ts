/**
 * What opens while Android's access to all files is off. Maglev does not go ahead without it, with one exception: the
 * page an update notice opens, so an installed app can always be updated. Everything else waits behind the question.
 */

/** The route file of the one page that opens without the access. */
export const UPDATES_ROUTE = 'settings/updates';

/** True for the path of a page that opens without the access. */
export function opensWithoutAccess(pathname: string | null | undefined): boolean {
  return (pathname ?? '').split(/[?#]/)[0].replace(/\/+$/, '') === `/${UPDATES_ROUTE}`;
}
