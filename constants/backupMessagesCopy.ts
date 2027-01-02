import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg, plural } from '../utils/i18n/messages.ts';

export const backupMessagesCopy = defineCopy('backupFile', {
  preview: {
    torrents: plural({ one: '{{count}} torrent', other: '{{count}} torrents' }),
    downloads: plural({ one: '{{count}} download', other: '{{count}} downloads' }),
    searchSources: plural({ one: '{{count}} search source', other: '{{count}} search sources' }),
    feeds: plural({ one: '{{count}} feed', other: '{{count}} feeds' }),
    bookmarks: plural({ one: '{{count}} bookmark', other: '{{count}} bookmarks' }),
    history: plural({ one: '{{count}} visited page', other: '{{count}} visited pages' }),
    settings: 'your settings',
    browser: 'browser preferences',
    schedule: 'your schedule',
    assistant: 'Assistant preferences',
    stats: 'stats',
    preferencesOnly: 'This backup has saved preferences.',
    empty: 'This backup is empty.',
    summary: msg<{ items: string }>('This backup has {{items}}.'),
    appendItem: msg<{ items: string; item: string }>('{{items}}, {{item}}'),
    appendLast: msg<{ items: string; last: string }>('{{items}} and {{last}}'),
  },
  read: {
    notBackup: "That isn't a Maglev backup.",
    tooNew: 'This backup is from a newer Maglev. Update the app and try again.',
  },
} as const);
