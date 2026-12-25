import { useRoute } from 'expo-router';

/**
 * The parameters of a screen that is opened with a link, as they were sent. The router has already decoded them once.
 * `useLocalSearchParams` decodes every value a second time, so a link with an escape in it changes on the way: `%2B` in a
 * signature becomes `+` and the server refuses it, and `%20` becomes a space, which reads as words to search for.
 * Use this wherever a parameter holds a link. `scripts/test-link-text.js` runs the installed router to show the difference.
 */
export function useLinkParams<T extends Record<string, string | undefined>>(): Partial<T> {
  return (useRoute().params ?? {}) as Partial<T>;
}
