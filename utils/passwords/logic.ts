import { passwordCopy as c } from '../../constants/passwordCopy.ts';
import type { Charge, Differs, FillName, ImportPreview, OfferAnswer, PasswordOffer, PasswordRow, PasswordsStatus } from './types.ts';

/** scheme and host without https://, and with the port when it isn't the usual one. */
export const hostText = (origin: string) => origin.replace(/^https:\/\//, '');

/** The name, and the site's own area when it has one: both are part of what makes an account. */
export function accountLine(a: { username: string; realm?: string | null }): string {
  return [a.username || c.noName, a.realm].filter(Boolean).join(' · ');
}

export function searchRows(rows: readonly PasswordRow[], query: string): PasswordRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => [r.origin, r.username, r.realm ?? ''].some((t) => t.toLowerCase().includes(q)));
}

/** Names that can be filled in first; erased ones after them, in the same order. */
export function splitNames<T extends Pick<FillName, 'lost'>>(names: readonly T[]): T[] {
  return [...names.filter((x) => !x.lost), ...names.filter((x) => x.lost)];
}

export const phoneAppName = (s: Pick<PasswordsStatus, 'phoneApp'>) => s.phoneApp.name ?? c.phoneApp;

/**
 * The one line that says which app saves and fills. `who` is in charge of the page, which can differ from the choice until
 * its next load. Null when Maglev is in charge and can't save here: the line would not be true.
 */
export function chargeLine(s: Pick<PasswordsStatus, 'phoneApp' | 'canSave'>, who: Charge): string | null {
  if (who === 'phone') return c.charge.line(phoneAppName(s));
  return s.canSave ? c.charge.line(c.charge.maglev) : null;
}

/** Save's answer, or null while the form had no name and nothing was picked or typed. */
export function offerAnswer(offer: PasswordOffer, name: string, picked: string | null): OfferAnswer | null {
  if (picked) return { answer: 'save', entryId: picked };
  if (offer.accounts.length && !name.trim()) return null;
  return { answer: 'save', username: name };
}

export const importCount = (p: ImportPreview, differs: Differs) => p.new + (differs === 'replace' ? p.differsCount : 0);
export const leftOutTotal = (p: ImportPreview) => Object.values(p.leftOutCounts).reduce((a, b) => a + b, 0);
export const fileTotal = (p: ImportPreview) => p.new + p.same + p.differsCount + leftOutTotal(p) + p.repeated;

/** One line per reason. A reason this build doesn't know is counted too, so the numbers add up. */
export function leftOutLines(counts: Record<string, number>): string[] {
  return Object.entries(counts).filter(([, count]) => count > 0).map(([why, count]) => {
    const [one, many] = c.import.why[why] ?? c.import.why.other;
    return count === 1 ? one : `${count.toLocaleString('en-US')} ${many}`;
  });
}

/** What else the person should know before deleting the file. */
export function importFacts(p: ImportPreview): string[] {
  const lines = Object.entries(p.alsoHas).filter(([kind, count]) => count > 0 && c.import.also[kind]).map(([kind, count]) => c.import.also[kind](count));
  if (p.repeated) lines.push(c.import.repeated(p.repeated));
  if (p.cut) lines.unshift(c.import.cut);
  return lines;
}
