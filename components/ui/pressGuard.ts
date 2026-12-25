/** How long a button ignores a finger after it appears or changes. Browsers guard their own prompts the same way. */
export const GUARD_MS = 500;

/** Whether the finger came down before the person could have seen what is under it. */
export function tooSoon(shownAt: number, downAt: number): boolean {
  return downAt - shownAt < GUARD_MS;
}

/** A finger on the screen carries touches. A press by TalkBack, a switch or a keyboard arrives as a plain click. */
export function fromTouch(event: { nativeEvent?: object } | null | undefined): boolean {
  return !!event?.nativeEvent && 'touches' in event.nativeEvent;
}
