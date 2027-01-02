import { resultsCopy } from '../../constants/resultsCopy.ts';
// Age of a result written out, for result rows. Pure: no React, no IO.
const MIN = 60_000;
const DAY = 86_400_000;

/** Age written out for result rows: "just now", "5 minutes ago", "3 months ago", "1 year ago". Empty when unknown. */
export function formatAgeLong(publishedAt: number | undefined, now = Date.now()): string {
  if (!publishedAt || publishedAt > now + DAY) return '';
  const diff = now - publishedAt;
  if (diff < 2 * MIN) return resultsCopy.age.now;
  if (diff < 60 * MIN) return resultsCopy.age.minutes(Math.round(diff / MIN));
  if (diff < DAY) return resultsCopy.age.hours(Math.round(diff / (60 * MIN)));
  const days = Math.round(diff / DAY);
  if (days < 30) return resultsCopy.age.days(days);
  if (days < 365) return resultsCopy.age.months(Math.round(days / 30));
  return resultsCopy.age.years(Math.round(days / 365));
}
