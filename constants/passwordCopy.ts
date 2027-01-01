import { defineCopy, inLanguageOf } from '../utils/i18n/defineCopy.ts';
import { formatGroupedNumber } from '../utils/i18n/locale.ts';
import { msg, plural } from '../utils/i18n/messages.ts';

const passwordMessages = defineCopy('passwordMessages', {
  area: msg<{ name: string }>('The site calls it {{name}}'),
  charge: {
    phoneNow: msg<{ app: string }>('{{app}} asks to save, not Maglev.'),
    line: msg<{ app: string }>('{{app}} saves and fills your passwords.'),
  },
  page: {
    savedCount: msg<{ count: number }>('{{count}} saved'),
    savedEmpty: 'Nothing saved yet',
    savedUnused: msg<{ count: number; app: string }>('{{count}} saved, not used while {{app}} is chosen'),
    neverCount: plural({ one: '{{count}} site', other: '{{count}} sites' }),
    neverEmpty: 'None',
    lost: {
      title: plural({ one: '{{count}} password was erased', other: '{{count}} passwords were erased' }),
      body: 'The screen lock was turned off. Type them again, or import them.',
      action: 'See them',
    },
    undoAdded: plural({ one: '{{count}} password added', other: '{{count}} passwords added' }),
    undoReplaced: plural({ one: '{{count}} password replaced', other: '{{count}} passwords replaced' }),
    undoAddedAndReplaced: plural({ one: '{{count}} password added, {{replaced}} replaced', other: '{{count}} passwords added, {{replaced}} replaced' }),
  },
  undoImport: {
    added: plural({
      one: "{{count}} imported password goes. You can't get the imported ones back without the file.",
      other: "{{count}} imported passwords go. You can't get the imported ones back without the file.",
    }),
    replaced: plural({
      one: "{{count}} replaced password goes back to the old one. You can't get the imported ones back without the file.",
      other: "{{count}} replaced passwords go back to the old ones. You can't get the imported ones back without the file.",
    }),
    // A message follows one count, so the number of replaced passwords picks the key.
    addedAndOneReplaced: plural({
      one: "{{count}} imported password goes, and {{replaced}} replaced one goes back to its old password. You can't get the imported ones back without the file.",
      other: "{{count}} imported passwords go, and {{replaced}} replaced one goes back to its old password. You can't get the imported ones back without the file.",
    }),
    addedAndSomeReplaced: plural({
      one: "{{count}} imported password goes, and {{replaced}} replaced ones go back to their old password. You can't get the imported ones back without the file.",
      other: "{{count}} imported passwords go, and {{replaced}} replaced ones go back to their old password. You can't get the imported ones back without the file.",
    }),
    doneKept: plural({ one: 'Import undone. {{count}} password changed since then stayed.', other: 'Import undone. {{count}} passwords changed since then stayed.' }),
  },
  entry: {
    usedOn: msg<{ origin: string }>('Saved for {{origin}}. Maglev asks before it fills it in anywhere else. Screenshots are off while a password shows.'),
    restoreWorked: 'The one saved now is kept too.',
    restoreUnchecked: "The one saved now hasn't worked yet. It is kept too.",
    deleteBody: msg<{ name: string; host: string }>("{{name}} on {{host}}. You can't undo this."),
    keptOldRenamed: 'Username saved. The password is still the old one.',
    keptOldUnchanged: 'Nothing changed. The password is still the old one.',
  },
  never: { remove: msg<{ host: string }>('Remove {{host}}') },
  offer: {
    forSite: msg<{ name: string; host: string }>('{{name}} on {{host}}'),
    announce: msg<{ title: string; line: string }>('{{title}} {{line}}. The question is below the page.'),
  },
  fill: {
    label: msg<{ name: string }>('Fill in {{name}}'),
    announce: plural({ one: '{{count}} saved sign-in above the keyboard', other: '{{count}} saved sign-ins above the keyboard' }),
    otherBody: msg<{ from: string; on: string }>('Saved for {{from}}. Fill it in on {{on}}?'),
  },
  box: { title: msg<{ host: string }>('Sign in to {{host}}') },
  import: {
    sources: {
      chrome: { title: 'Chrome, Edge, Brave or Google', line: 'In its password settings, choose Export passwords. Then pick the file.' },
      firefox: { title: 'Firefox', line: 'On a computer: Passwords, then Export. Then pick the file.' },
      bitwarden: { title: 'Bitwarden', line: 'Settings, then Export vault, without encryption. Then pick the file.' },
      '1password': { title: '1Password', line: 'Export as CSV on a computer. Then pick the file.' },
      other: { title: 'Another app', line: 'Any CSV file with an address, name and password.' },
    },
    inFile: plural({ one: '{{count}} password in this file', other: '{{count}} passwords in this file' }),
    more: msg<{ count: string }>('and {{count}} more'),
    forDiffers: plural({ one: '{{count}} password conflict', other: '{{count}} password conflicts' }),
    run: plural({ one: 'Import {{count}} password', other: 'Import {{count}} passwords' }),
    done: plural({ one: '{{count}} password imported', other: '{{count}} passwords imported' }),
    replaced: plural({
      one: '{{count}} password replaced. The old ones are kept as previous passwords.',
      other: '{{count}} passwords replaced. The old ones are kept as previous passwords.',
    }),
    deleteBody: msg<{ name: string }>('{{name}} is still on your phone. Anyone who opens it can read every password in it.'),
    keepBody: msg<{ name: string }>('Not everything in {{name}} is in Maglev, so keep it until you have moved the rest. Anyone who opens it can read every password in it.'),
    why: {
      app: plural({ one: '{{count}} belongs to an app, not a website.', other: '{{count}} belong to apps, not websites.' }),
      http: plural({ one: "{{count}} is for an address that isn't secure.", other: "{{count}} are for addresses that aren't secure." }),
      noAddress: plural({ one: '{{count}} has no address.', other: '{{count}} have no address.' }),
      noPassword: plural({ one: '{{count}} has no password.', other: '{{count}} have no password.' }),
      tooLong: plural({ one: '{{count}} is too long to save.', other: '{{count}} are too long to save.' }),
      unreadable: plural({ one: "{{count}} row can't be read for certain.", other: "{{count}} rows can't be read for certain." }),
      notSite: plural({ one: "{{count}} has an address that isn't a website.", other: "{{count}} have an address that isn't a website." }),
      notLogin: plural({ one: '{{count}} is a note, a card or an identity.', other: '{{count}} are notes, cards or identities.' }),
      other: plural({ one: "{{count}} can't be imported.", other: "{{count}} can't be imported." }),
    },
    line: msg<{ line: number }>('Line {{line}}'),
    also: {
      note: plural({ one: '{{count}} note stays in the file.', other: '{{count}} notes stay in the file.' }),
      code: plural({ one: '{{count}} one-time code key stays in the file.', other: '{{count}} one-time code keys stay in the file.' }),
      passkey: plural({ one: '{{count}} passkey stays in the file.', other: '{{count}} passkeys stay in the file.' }),
      address: plural({ one: '{{count}} more address stays in the file.', other: '{{count}} more addresses stay in the file.' }),
    },
    repeated: plural({ one: '{{count}} row says the same as another one.', other: '{{count}} rows say the same as another one.' }),
  },
  export: {
    lost: plural({ one: "{{count}} password erased with the screen lock can't be exported.", other: "{{count}} passwords erased with the screen lock can't be exported." }),
    done: plural({ one: 'Exported {{count}} password to {{name}}.', other: 'Exported {{count}} passwords to {{name}}.' }),
    unopened: plural({
      one: " {{count}} other isn't in the file. Your phone didn't open it.",
      other: " {{count}} others aren't in the file. Your phone didn't open them.",
    }),
  },
} as const, ['import.sources.firefox.title', 'import.sources.bitwarden.title', 'import.sources.1password.title']);

function grouped(count: number) {
  return { count: formatGroupedNumber(count) };
}

/** All words of saved passwords. The error lines are the ones in handbook/engine-boundary.md, "Saved passwords: errors". */
const passwordWords = defineCopy('passwords', {
  title: 'Passwords',
  menuRow: 'Passwords',
  hubSubtitle: 'Saved sign-ins, and which app keeps them',
  noName: 'No username',
  dots: '••••••••••••',
  hidden: 'Password, hidden',
  showLabel: 'Show password',
  hideLabel: 'Hide password',
  username: 'Username',
  password: 'Password',
  cancel: 'Cancel',
  save: 'Save',
  undo: 'Undo',
  loading: 'Loading',
  tryAgain: 'Try again',
  needsAndroid: 'Saved passwords need the Android app',
  unknownError: "That didn't work. Try again.",
  /** A second line that names the site's own area, for a sign-in from a small box. */
  area: (name: string) => passwordMessages.area({ name }),
  phoneApp: "Your phone's password app",

  charge: {
    section: 'Who saves and fills',
    phoneLine: 'The password app set on this phone.',
    noPhoneApp: 'No password app',
    noPhoneLine: "This phone has none set. You can choose one in Android's settings.",
    maglev: 'Maglev',
    maglevLine: 'Kept only on this phone, behind your fingerprint or screen lock.',
    phoneNow: (app: string) => passwordMessages.charge.phoneNow({ app }),
    maglevNow: "Maglev asks to save. It doesn't ask your phone's password app.",
    nextPage: 'Pages that are open follow after they load again.',
    /** The one quiet line in the browser. */
    line: (app: string) => passwordMessages.charge.line({ app }),
    change: 'Change',
  },

  page: {
    section: 'Saved in Maglev',
    asking: 'Ask to save passwords',
    askingLine: 'On every site. Filling in still works when this is off.',
    askingPhone: "Not used while your phone's password app is chosen.",
    saved: 'Saved passwords',
    savedCount: (count: number) => count ? passwordMessages.page.savedCount({ count }) : passwordMessages.page.savedEmpty,
    savedUnused: (count: number, app: string) => passwordMessages.page.savedUnused({ count, app }),
    import: 'Import passwords',
    importLine: 'From a browser or a password app.',
    export: 'Export passwords',
    exportLine: 'As a file anyone can read.',
    never: 'Sites that never ask',
    neverCount: (count: number) => count ? passwordMessages.page.neverCount(count, grouped(count)) : passwordMessages.page.neverEmpty,
    lockLine: 'Turning off your screen lock erases the saved passwords. Names and addresses stay.',
    noLock: { title: 'No screen lock', body: "Your phone has no screen lock, so Maglev can't keep passwords safe. Set one first.", action: 'Open settings' },
    oldWebView: { title: 'Update Android System WebView', body: 'Update Android System WebView to save and fill in passwords here.', action: 'Open settings' },
    lost: (count: number) => {
      const { title, body, action } = passwordMessages.page.lost;
      return { title: title(count), body, action };
    },
    busy: { title: "Couldn't open the passwords", body: "Your phone didn't open the passwords. Try again." },
    unreadable: {
      title: "Can't read your passwords",
      body: "Maglev can't save new ones until this works again. If trying again doesn't help, delete them and start over.",
      delete: 'Delete saved passwords',
      askTitle: 'Delete saved passwords?',
      askBody: "Maglev can't read them any more. This deletes them, and the list of sites that never ask. You can't undo this.",
      action: 'Delete',
      done: 'Saved passwords deleted.',
    },
    undoImport: 'Undo the last import',
    undoLine: (added: number, replaced: number) => {
      const words = passwordMessages.page;
      if (!added) return words.undoReplaced(replaced, grouped(replaced));
      return replaced ? words.undoAddedAndReplaced(added, { ...grouped(added), replaced }) : words.undoAdded(added, grouped(added));
    },
  },

  /** The question before an import is undone. */
  undoImport: {
    title: 'Undo the last import?',
    body: (added: number, replaced: number) => {
      const words = passwordMessages.undoImport;
      if (!added) return words.replaced(replaced, grouped(replaced));
      if (!replaced) return words.added(added, grouped(added));
      const both = replaced === 1 ? words.addedAndOneReplaced : words.addedAndSomeReplaced;
      return both(added, { ...grouped(added), replaced: formatGroupedNumber(replaced) });
    },
    action: 'Undo import',
    done: 'Import undone.',
    doneKept: (count: number) => passwordMessages.undoImport.doneKept(count, grouped(count)),
  },

  list: {
    title: 'Saved passwords',
    search: 'Search passwords',
    add: 'Add password',
    empty: { title: 'No saved passwords', body: 'Sign in to a site and Maglev offers to save it, or add one here.' },
    emptyPhone: { title: 'No saved passwords', body: "Your phone's password app is chosen. You can still add or import passwords here." },
    noMatch: { title: 'No matches', body: 'Try another word.' },
    erased: 'Password erased',
  },

  entry: {
    gone: { title: 'Not saved any more', body: 'This password was deleted.' },
    usedOn: (origin: string) => passwordMessages.entry.usedOn({ origin }),
    copyName: 'Copy username',
    copyPassword: 'Copy password',
    nameCopied: 'Username copied.',
    passwordCopied: 'Password copied.',
    edit: 'Edit',
    delete: 'Delete',
    restore: 'Use the previous password',
    restoreLine: (worked: boolean) => worked ? passwordMessages.entry.restoreWorked : passwordMessages.entry.restoreUnchecked,
    restored: 'The previous password is back.',
    lost: 'This password was erased when the screen lock was turned off. Type it again.',
    deleteTitle: 'Delete this password?',
    deleteBody: (name: string, host: string) => passwordMessages.entry.deleteBody({ name, host }),
    deleted: 'Password deleted.',
    saved: 'Saved.',
    editTitle: 'Edit password',
    editLine: 'This changes only what Maglev saved, not your password on the site.',
    unchanged: 'Leave empty to keep the saved one.',
    keptOld: (renamed: boolean) => renamed ? passwordMessages.entry.keptOldRenamed : passwordMessages.entry.keptOldUnchanged,
    cleared: 'Cleared when you left Maglev. Type it again, or leave it empty to keep the saved one.',
  },

  add: {
    title: 'Add password',
    address: 'Address',
    addressPlaceholder: 'example.com',
    addressHelp: 'Maglev asks before it fills it in anywhere else.',
    done: 'Password saved.',
  },

  never: {
    title: 'Sites that never ask',
    caption: 'Maglev never offers to save on these sites. Remove one to be asked again.',
    remove: (host: string) => passwordMessages.never.remove({ host }),
    removed: 'Maglev asks on this site again.',
    empty: { title: 'No sites', body: 'Tap Never for this site when Maglev offers to save, and it shows up here.' },
  },

  offer: {
    save: 'Save this password?',
    update: 'Update the saved password?',
    new: 'Save new password?',
    forSite: (host: string, name: string) => passwordMessages.offer.forSite({ host, name }),
    pick: 'Which account is this for?',
    otherHint: 'Or type another name',
    notNow: 'Not now',
    yes: 'Save',
    updateYes: 'Update',
    never: 'Never for this site',
    details: 'Details',
    fewer: 'Less',
    saved: 'Password saved.',
    updated: 'Password updated.',
    same: 'This password is already saved.',
    neverDone: 'Never asks on this site.',
    announce: (title: string, line: string) => passwordMessages.offer.announce({ title, line }),
  },

  fill: {
    all: 'All',
    allLabel: 'All saved passwords',
    label: (name: string) => passwordMessages.fill.label({ name }),
    announce: (count: number) => passwordMessages.fill.announce(count, grouped(count)),
    searchTitle: 'Fill in a password',
    otherTitle: 'Fill in on another address?',
    otherBody: (from: string, on: string) => passwordMessages.fill.otherBody({ from, on }),
    otherYes: 'Fill in',
  },

  box: {
    title: (host: string) => passwordMessages.box.title({ host }),
    notSecure: "This connection isn't secure. Others may see your password.",
    saved: 'Saved for this site. Tap to sign in.',
    refused: 'The site refused that name or password. Try again.',
    save: 'Save password',
    saveLine: 'If one is saved for this name, it is updated.',
    colon: 'Use a username without a colon.',
    signIn: 'Sign in',
    notSaved: "Signed in, but the password wasn't saved.",
  },

  /** A download whose site wants a sign-in. Its rows use `box.saved`. */
  download: {
    signingIn: 'Signing in',
    refused: 'The site refused that password. Check it in Saved passwords.',
    otherFile: 'The site has a different file there now.',
    /** The same after you gave the download another link: the download waits on for the right one. */
    wrongLink: 'That link is a different file. Paste a new link to the same file.',
  },

  import: {
    title: 'Import passwords',
    from: 'Where do they come from?',
    failed: "Couldn't import",
    reading: 'Reading the file',
    working: 'Importing',
    checkTitle: 'Check before import',
    inFile: (count: number) => passwordMessages.import.inFile(count, grouped(count)),
    new: 'New',
    same: 'Already in Maglev',
    differs: 'Different password in Maglev',
    leftOut: 'Left out',
    details: 'Details',
    fewer: 'Hide',
    more: (count: number) => passwordMessages.import.more(grouped(count)),
    forDiffers: (count: number) => passwordMessages.import.forDiffers(count, grouped(count)),
    keep: "Keep Maglev's",
    replace: "Use the file's",
    replaceLine: "Maglev's passwords are kept as the previous ones. This asks for your fingerprint or screen lock.",
    notKept: 'Notes, cards, codes and passkeys are not imported.',
    run: (count: number) => passwordMessages.import.run(count, grouped(count)),
    nothing: { title: 'Nothing to import', body: 'Everything Maglev can read in this file is already saved.' },
    changed: 'Your saved passwords changed. Check this again.',
    done: (count: number) => passwordMessages.import.done(count, grouped(count)),
    doneLine: 'They are locked in Maglev now.',
    replaced: (count: number) => passwordMessages.import.replaced(count, grouped(count)),
    deleteTitle: 'Delete the file?',
    deleteBody: (name: string) => passwordMessages.import.deleteBody({ name }),
    keepBody: (name: string) => passwordMessages.import.keepBody({ name }),
    lockLine: 'Turning off your screen lock erases the passwords in Maglev.',
    keepFile: 'Keep file',
    deleteFile: 'Delete file',
    fileResult: {
      deleted: { title: 'File deleted', body: 'Copies in a cloud folder or a bin may remain. Delete those too.' },
      notAllowed: { title: "Couldn't delete the file", body: "Its app doesn't let Maglev delete it. Delete it in your file manager." },
      failed: { title: "Couldn't delete the file", body: 'It may still be there. Look for it in your file manager.' },
      kept: { title: 'File kept', body: 'Delete it yourself when you no longer need it.' },
    },
    finish: 'Done',
    thisFile: 'The file',
    why: (reason: string, count: number) => {
      const messages = passwordMessages.import.why;
      const message = Object.prototype.hasOwnProperty.call(messages, reason) ? messages[reason as keyof typeof messages] : messages.other;
      return message(count, grouped(count));
    },
    line: (line: number) => passwordMessages.import.line({ line }),
    also: {
      note: (c: number) => passwordMessages.import.also.note(c, grouped(c)),
      code: (c: number) => passwordMessages.import.also.code(c, grouped(c)),
      passkey: (c: number) => passwordMessages.import.also.passkey(c, grouped(c)),
      address: (c: number) => passwordMessages.import.also.address(c, grouped(c)),
    } as Record<string, (c: number) => string>,
    cut: 'This file is cut short, so some passwords may be missing.',
    repeated: (count: number) => passwordMessages.import.repeated(count, grouped(count)),
  },

  export: {
    title: 'Export passwords?',
    half: "The export didn't finish",
    halfDone: 'I deleted it',
    body: 'Anyone who opens the file can read every password in it. Keep it off shared folders, and delete it when you are done.',
    spreadsheet: "Don't open the file in a spreadsheet app and save it. That can change passwords.",
    lost: (count: number) => passwordMessages.export.lost(count, grouped(count)),
    action: 'Export',
    /** `unopened`: the ones that didn't open while others did. Someone may delete everything in Maglev after an export. */
    done: (name: string, count: number, unopened: number) => {
      const words = passwordMessages.export;
      const result = words.done(count, { ...grouped(count), name });
      return unopened ? [result, words.unopened(unopened, grouped(unopened))].join('') : result;
    },
  },

  clear: {
    title: 'Passwords',
    line: "Every password saved in Maglev. You can't undo this.",
    unreadable: "Nothing was cleared, because Maglev can't read your saved passwords. Delete them in Settings → Browser → Passwords, or untick Passwords here.",
  },
} as const, ['dots', 'charge.maglev', 'add.addressPlaceholder']);

export const passwordCopy = {
  ...passwordWords,
  /** The words the save and delete questions share with the password pages, in the language of each question. */
  saveWords: inLanguageOf('passwords.offer.yes', passwordWords),
  deleteWords: inLanguageOf('decision.confirm.password', passwordWords),
  import: {
    ...passwordWords.import,
    sources: Object.entries(passwordMessages.import.sources).map(([id, text]) => ({ id, ...text })),
  },
} as const;
