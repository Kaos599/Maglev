import { signInCopy } from '../constants/copy.ts';
import { accountControlsCopy, formatAccountDate } from '../constants/accountControlsCopy.ts';
import type { SignInStatusWord } from '../modules/maglev-engine/src/MaglevEngine.types.ts';

/** Shown when a Settings call to the engine fails and there is no code worth turning into words. */
export const SIGN_IN_SETTINGS_FAILED = accountControlsCopy.signIn.settingsFailed;

/** The caption of Video sites' "Sites that use your account" row: "None yet", "youtube.com" or "youtube.com and 2 more". */
export function signInRowCaption(sites: readonly string[]): string {
  if (sites.length === 0) return signInCopy.settingsRowNone;
  if (sites.length === 1) return sites[0];
  return signInCopy.settingsRowMore(sites[0], sites.length - 1);
}

/** Up to three sites joined with commas and "and", then "and {n} more": "vimeo.com and nebula.tv", "a, b, c and 2 more". */
export function coveredList(sites: readonly string[]): string {
  if (sites.length < 2) return sites.join('');
  const [first, second, third] = sites;
  const words = accountControlsCopy.signIn;
  if (sites.length === 2) return words.coveredPair({ first, second });
  if (sites.length === 3) return words.coveredThree({ first, second, third });
  return words.coveredMore({ first, second, third, count: sites.length - 3 });
}

/** The short date the cookies-file row shows: `2 Dec`. */
export function shortDate(ms: number): string {
  return formatAccountDate(new Date(ms));
}

/** The line under the cookies-file button for an import the engine refused, by its code; never the engine's own text. */
export function importErrorLine(code: string | undefined): string {
  const lines = signInCopy.importErrors as Record<string, string>;
  return (code && lines[code]) || signInCopy.importErrors.SAVE_FAILED;
}

/** A site row is a warning when the status says the account can't be used yet. */
export function isSignInWarning(word: SignInStatusWord): boolean {
  return word === 'notSignedIn' || word === 'notSignedInYet' || word === 'private';
}
