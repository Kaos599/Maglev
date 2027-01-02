import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { formatGroupedNumber } from '../utils/i18n/locale.ts';
import { msg, plural } from '../utils/i18n/messages.ts';

const bookmarkMessages = defineCopy('bookmarkMessages', {
  moreLabel: msg<{ title: string | number }>('Options for {{title}}'),
  importResult: {
    full: msg<{ cap: string }>('Bookmarks are full. Maglev keeps up to {{cap}}.'),
    alreadyThere: 'That bookmark was already there.',
    allThere: plural({ one: '{{count}} bookmark was already there.', other: 'All {{count}} bookmarks were already there.' }),
    fileTooLong: msg<{ limit: string }>(' Only the first {{limit}} links in the file were read.'),
    added: plural({ one: 'Added {{count}} bookmark.', other: 'Added {{count}} bookmarks.' }),
    duplicates: plural({ one: ' {{count}} was already there.', other: ' {{count}} were already there.' }),
    overCap: msg<{ cap: string }>(" The rest didn't fit: Maglev keeps up to {{cap}}."),
  },
  exportResult: {
    saved: plural({ one: 'Saved {{count}} bookmark.', other: 'Saved {{count}} bookmarks.' }),
  },
  folders: {
    pages: plural({ one: '{{count}} page', other: '{{count}} pages' }),
    moreLabel: msg<{ name: string }>('Options for folder {{name}}'),
    rowLabel: plural({ one: 'Folder {{name}}, {{count}} page', other: 'Folder {{name}}, {{count}} pages' }),
    deleted: msg<{ name: string }>('Deleted folder {{name}}.'),
  },
  select: {
    count: msg<{ count: string }>('{{count}} selected'),
    movedToFolder: plural({ one: 'Moved {{count}} bookmark to {{folder}}.', other: 'Moved {{count}} bookmarks to {{folder}}.' }),
    movedOutOfFolder: plural({ one: 'Moved {{count}} bookmark out of the folder.', other: 'Moved {{count}} bookmarks out of the folder.' }),
    removed: plural({ one: 'Removed {{count}} bookmark.', other: 'Removed {{count}} bookmarks.' }),
  },
  notices: {
    removed: msg<{ title: string }>('Removed {{title}}.'),
  },
} as const);

function countText(count: number): string {
  return formatGroupedNumber(Math.max(0, Math.floor(count)));
}

/** Copy for bookmarks and the browser start page. */
export const bookmarkCopy = defineCopy('bookmarks', {
  section: 'Bookmarks',
  sectionLabel: 'Bookmarks',
  frequent: 'Frequent sites',
  frequentLabel: 'Frequent sites',
  recent: 'Recent',
  recentLabel: 'Recent pages',
  seeAll: 'See all',
  seeAllLabel: 'See all history',
  seeAllBookmarksLabel: 'See all bookmarks',
  screenTitle: 'Bookmarks',
  menuRow: 'Bookmarks',
  searchPlaceholder: 'Search bookmarks',
  searchLabel: 'Search bookmarks',
  noResults: { title: 'No matches', body: 'Try another word or part of an address.' },
  moreLabel: (title: string | number) => bookmarkMessages.moreLabel({ title }),
  empty: { title: 'No bookmarks yet', body: 'Open a page, then choose Bookmark from the page menu.' },
  savedIndicator: 'Bookmarked',
  tileHint: 'Opens the page. Long press for more.',
  menu: { openNewTab: 'Open in new tab', moveToTop: 'Move to top', rename: 'Rename', remove: 'Remove bookmark' },
  sheet: {
    addTitle: 'Add bookmark',
    editTitle: 'Edit bookmark',
    nameLabel: 'Name',
    addressLabel: 'Address',
    save: 'Save',
    cancel: 'Cancel',
  },
  toggle: { add: 'Add bookmark', remove: 'Remove bookmark', addSubtitle: 'Keeps this page on the start page.', removeSubtitle: 'Saved on the start page.' },
  menuButtonLabel: 'Bookmark options',
  transfer: {
    importRow: 'Import bookmarks',
    importSubtitle: "From an HTML file or Safari's ZIP.",
    exportRow: 'Export all bookmarks',
    exportSubtitle: 'HTML file',
    importLabel: 'Import bookmarks',
  },
  /** One line after an import or export. Plain counts, no jargon. */
  importResult: {
    notBookmarks: "This isn't a bookmarks file. Export bookmarks as HTML from your other browser.",
    empty: 'No bookmarks in this file.',
    unreadable: "Maglev couldn't read that file.",
    tooBig: 'That file is too big to be a bookmarks file.',
    zipNoEntry: 'No bookmarks file in that ZIP. Export bookmarks as HTML from your other browser.',
    zipUnreadable: "Maglev couldn't open that ZIP.",
    importing: 'Importing bookmarks…',
    undoGone: 'Those bookmarks were already removed.',
    pickAnother: 'Pick another file',
    full: (cap: number) => bookmarkMessages.importResult.full({ cap: countText(cap) }),
    allThere: (n: number) => n === 1
      ? bookmarkMessages.importResult.alreadyThere
      : bookmarkMessages.importResult.allThere(n, { count: countText(n) }),
    fileTooLong: (limit: number) => bookmarkMessages.importResult.fileTooLong({ limit: countText(limit) }),
    added: (added: number, duplicates: number, overCap: number, cap: number, fileLimit: number = 0) => {
      const words = bookmarkMessages.importResult;
      const sentences = [words.added(added, { count: countText(added) })];
      if (duplicates > 0) sentences.push(words.duplicates(duplicates, { count: countText(duplicates) }));
      if (overCap > 0) sentences.push(words.overCap({ cap: countText(cap) }));
      if (fileLimit > 0) sentences.push(words.fileTooLong({ limit: countText(fileLimit) }));
      return sentences.join('');
    },
  },
  exportResult: {
    saved: (count: number) => bookmarkMessages.exportResult.saved(count, { count: countText(count) }),
    folder: "Couldn't save the file. Pick the folder again.",
    downloadRoot: "Android doesn't let apps save straight into Download. Pick or create a folder inside it, like Download/Maglev.",
    picker: "Maglev couldn't open the folder picker.",
    pickFolder: 'Pick folder again',
  },
  folders: {
    heading: 'Folder',
    none: 'No folder',
    newFolder: 'New folder',
    nameLabel: 'Folder name',
    create: 'Create folder',
    rename: 'Rename',
    renameTitle: 'Rename folder',
    remove: 'Delete folder',
    removeSubtitle: 'Bookmarks move to the main list.',
    exists: 'A folder with that name already exists.',
    full: "You can't add more folders. Delete one first.",
    pages: (n: number) => bookmarkMessages.folders.pages(n, { count: countText(n) }),
    moreLabel: (name: string) => bookmarkMessages.folders.moreLabel({ name }),
    rowLabel: (name: string, n: number) => bookmarkMessages.folders.rowLabel(n, { name, count: countText(n) }),
    empty: { title: 'This folder is empty', body: 'Long press a bookmark, then choose Move to.' },
    deleted: (name: string) => bookmarkMessages.folders.deleted({ name }),
  },
  select: {
    row: 'Select',
    hint: 'Opens the page. Long press to select.',
    count: (n: number) => bookmarkMessages.select.count({ count: countText(n) }),
    moveTo: 'Move to…',
    moveTitle: 'Move to',
    remove: 'Remove',
    moved: (n: number, folder: string) => folder
      ? bookmarkMessages.select.movedToFolder(n, { folder, count: countText(n) })
      : bookmarkMessages.select.movedOutOfFolder(n, { count: countText(n) }),
    removed: (n: number) => bookmarkMessages.select.removed(n, { count: countText(n) }),
  },
  notices: {
    chooseFolder: 'Choose folder',
    added: 'Bookmark added.',
    exists: 'Already in your bookmarks.',
    full: 'Bookmarks are full. Remove one first.',
    invalid: "Only web pages can be bookmarked.",
    removed: (title: string) => bookmarkMessages.notices.removed({ title }),
    undo: 'Undo',
  },
} as const);
