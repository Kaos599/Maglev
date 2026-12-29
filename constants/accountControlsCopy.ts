import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg } from '../utils/i18n/messages.ts';

export const accountControlsCopy = defineCopy('accountControls', {
  restoreBlocking: msg<{ host: string }>('Turn blocking back on for {{host}}'),
  searchEngine: {
    nameEmpty: 'Give the search engine a name.',
    nameLong: msg<{ limit: number }>('Use {{limit}} letters or fewer.'),
    addressEmpty: 'Enter the search address.',
    noPlaceholder: msg<{ marker: string; example: string }>('Add {{marker}} where the search words go, like {{example}}'),
    notHttps: msg<{ scheme: string }>('The address must start with {{scheme}}'),
    invalid: 'That is not a web address that works. Check it and try again.',
    tooLong: 'That address is too long.',
  },
  calendar: {
    months: {
      january: 'Jan',
      february: 'Feb',
      march: 'Mar',
      april: 'Apr',
      may: 'May',
      june: 'Jun',
      july: 'Jul',
      august: 'Aug',
      september: 'Sep',
      october: 'Oct',
      november: 'Nov',
      december: 'Dec',
    },
    short: msg<{ day: number; month: string }>('{{day}} {{month}}'),
    withYear: msg<{ day: number; month: string; year: number }>('{{day}} {{month}} {{year}}'),
  },
  passwordFailure: {
    labels: {
      open: 'Open it',
      import: 'Import',
      pickFile: 'Pick a file',
      pickAnother: 'Pick another file',
      pickFolder: 'Pick folder',
    },
    unlockFailed: "Couldn't check that it's you.",
    unlockLocked: 'Too many tries. Lock your phone, unlock it, and try again.',
    usePin: 'Use your PIN, pattern or password this time.',
    storeUnreadable: "Maglev can't read your saved passwords.",
    writeFailed: "Couldn't save. Your phone may be full. Nothing was changed.",
    clearPartial: "Passwords were removed, but clearing isn't finished. Try again.",
    clearChanged: 'Your saved passwords changed. Check them before clearing again.',
    gone: "This password isn't saved any more.",
    exists: 'That name is already saved for this site.',
    badAddress: msg<{ example: string }>('Type a website address, like {{example}}.'),
    notSecure: "This address isn't secure, so Maglev won't save or fill a password for it.",
    empty: 'Type a password.',
    tooLong: "That's too long to save.",
    pickAccount: 'Choose which account this is for.',
    pageChanged: 'The page changed, so nothing was filled in. Tap the box again.',
    offerGone: 'There is nothing left to save.',
    importGone: 'Pick the file again.',
    fileUnreadable: "Maglev couldn't read that file.",
    fileEmpty: 'There are no passwords in that file.',
    fileTooBig: 'That file is too big.',
    fileLocked: 'That file is locked with a password. Export it again without one.',
    fileNotPasswords: 'That file has no address, name and password columns.',
    undoGone: "This import can't be undone any more.",
    exportFailed: "Couldn't write the file. Pick another folder.",
    needsAndroid: 'Saved passwords need the Android app.',
  },
  signIn: {
    browserAction: "Open in Maglev's browser",
    unknownSite: 'this site',
    postNeedsAccount: 'This post needs your account',
    postRefused: "Your account can't see this",
    settingsFailed: "That didn't work. Try again.",
    coveredPair: msg<{ first: string; second: string }>('{{first}} and {{second}}'),
    coveredThree: msg<{ first: string; second: string; third: string }>('{{first}}, {{second}} and {{third}}'),
    coveredMore: msg<{ first: string; second: string; third: string; count: number }>('{{first}}, {{second}}, {{third}} and {{count}} more'),
  },
  trackers: {
    reasons: {
      empty: 'it is empty',
      tooLong: 'it is too long',
      whitespace: 'it has spaces in it',
      missingScheme: 'it must start with http://, https:// or udp://',
      unsupportedScheme: 'only http://, https:// and udp:// trackers work',
      missingHost: 'it has no host name',
      credentials: 'it must not contain a user name or password',
      unclosedIpv6: 'its IPv6 address is not closed with ]',
      invalidIpv6: 'its IPv6 address is not valid',
      invalidPort: 'its port is not valid',
      invalidHost: 'its host name is not valid',
      invalidIpv4: 'its IPv4 address is not valid',
      missingUdpPort: 'a udp:// tracker needs a port',
    },
    limit: msg<{ limit: number }>('Add up to {{limit}} trackers at a time'),
    invalid: msg<{ address: string; reason: string }>(`"{{address}}" isn't a tracker address: {{reason}}`),
    empty: 'Enter at least one tracker address',
  },
} as const);

const MONTHS = Object.values(accountControlsCopy.calendar.months);

/** Display a date with the account screens' short month names. */
export function formatAccountDate(date: Date, withYear = false): string {
  const day = date.getDate();
  const month = String(MONTHS[date.getMonth()]);
  return withYear
    ? accountControlsCopy.calendar.withYear({ day, month, year: date.getFullYear() })
    : accountControlsCopy.calendar.short({ day, month });
}
