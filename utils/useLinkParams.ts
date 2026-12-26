import { useRoute } from 'expo-router';

/**
 * The parameters of a screen that is opened with a link, as they were sent. The router has already decoded them once.
 * `useLocalSearchParams` decodes every value a second time, so a link with an escape in it changes on the way: `%2B` in a
 * signature becomes `+` and the server refuses it, and `%20` becomes a space, which reads as words to search for.
 * A parameter that is there twice (`?url=a&url=b`, which any web page can send) arrives as a list. It is left out: which of
 * the two was meant can't be told, and a screen that reads text would crash on a list.
 * Use this wherever a parameter holds a link. `scripts/test-link-text.js` runs the installed router to show the difference.
 */
export function useLinkParams<T extends Record<string, string | undefined>>(): Partial<T> {
  const params = (useRoute().params ?? {}) as Record<string, unknown>;
  const isText = (value: unknown) => value === undefined || typeof value === 'string';
  if (Object.values(params).every(isText)) return params as Partial<T>;
  return Object.fromEntries(Object.entries(params).filter(([, value]) => isText(value))) as Partial<T>;
}
