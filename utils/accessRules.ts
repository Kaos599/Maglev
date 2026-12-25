/**
 * What opens while Android's access to all files is off. Maglev does not go ahead without it, with one exception: the
 * page an update notice opens, so an installed app can always be updated. Everything else waits behind the question.
 */

/** The route file of the one page that opens without the access. */
export const UPDATES_ROUTE = 'settings/updates';

let covered = false;
const later: (() => void)[] = [];

/** The page that asks for the access went over the whole app, or left it. */
export function coverApp(on: boolean): void {
  covered = on;
  if (!on) later.splice(0).forEach((say) => say());
}

/**
 * True when the page covers the app: [say] then runs once it is gone. A notice has a short time on screen, which must
 * not pass where nobody can see it.
 */
export function saidLater(say: () => void): boolean {
  if (covered) later.push(say);
  return covered;
}

/** True for the path of a page that opens without the access. */
export function opensWithoutAccess(pathname: string | null | undefined): boolean {
  return (pathname ?? '').split(/[?#]/)[0].replace(/\/+$/, '') === `/${UPDATES_ROUTE}`;
}
