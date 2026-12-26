/**
 * Counts the links other apps hand over while Maglev runs. A link is counted when it comes in, which is a moment before
 * the router has put it on screen. A screen that closes itself in that moment looks here first (utils/useLeaveScreen.ts).
 */
let arrived = 0;
let lastAt = 0;

export function noteLinkArrived(): void {
  arrived++;
  lastAt = Date.now();
}

export function linksArrived(): number {
  return arrived;
}

/** How long ago the last one came in, in milliseconds. */
export function sinceLastLink(): number {
  return Date.now() - lastAt;
}
