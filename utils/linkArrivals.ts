/**
 * Counts the links other apps hand over while Maglev runs. A link is counted when it comes in, which is a moment before
 * the router has put it on screen. A screen that closes itself in that moment looks here first (utils/useLeaveScreen.ts).
 */
let arrived = 0;

export function noteLinkArrived(): void {
  arrived++;
}

export function linksArrived(): number {
  return arrived;
}
