import type { PixelIconName } from '../components/PixelIcon';
import { readoutCopy } from './readoutCopy.ts';

/**
 * New-feature highlight after an update. Only versions with a headline
 * feature have an entry. Keys are "major.minor".
 */
export interface Highlight {
  title: string;
  body: string;
  icon: PixelIconName;
  /** Where the primary button goes. */
  tryRoute: string;
  tryLabel: string;
  /** Shows the Experimental tag under the title. */
  experimental?: boolean;
  /** One muted line after the body text. */
  note?: string;
  /**
   * Short lines under the body, one per headline change, for a release with more than one. Each line is a few words:
   * the card names the changes, and the release notes explain them.
   */
  points?: readonly string[];
  /** Replaces "All release notes" on the third button, for a release whose notes hold much more than the card. */
  notesLabel?: string;
}

const copy = readoutCopy.highlights;

export const HIGHLIGHTS: Record<string, Highlight> = {
  '0.30': {
    title: copy.subtitles.title,
    body: copy.subtitles.body,
    icon: 'subtitles',
    tryRoute: '/settings/subtitles',
    tryLabel: copy.subtitles.tryLabel,
  },
  '1.0': {
    title: copy.anyLink.title,
    body: copy.anyLink.body,
    icon: 'link',
    tryRoute: '/add-torrent',
    tryLabel: copy.tryLink,
    note: copy.anyLink.note,
  },
  '1.3': {
    title: copy.moreVideo.title,
    body: copy.moreVideo.body,
    icon: 'play',
    tryRoute: '/add-torrent',
    tryLabel: copy.tryLink,
    points: Object.values(copy.moreVideo.points),
    note: copy.moreVideo.note,
    notesLabel: copy.seeEverything,
  },
  '1.4': {
    title: copy.blocking.title,
    body: copy.blocking.body,
    icon: 'shield',
    tryRoute: '/settings/browser-blocklists',
    tryLabel: copy.blocking.tryLabel,
    experimental: true,
    points: Object.values(copy.blocking.points),
    note: copy.blocking.note,
    notesLabel: copy.seeEverything,
  },
  '1.5': {
    title: copy.boost.title,
    body: copy.boost.body,
    icon: 'bandwidth',
    tryRoute: '/settings/speed',
    tryLabel: copy.boost.tryLabel,
    note: copy.boost.note,
    notesLabel: copy.seeEverything,
  },
  '1.8': {
    title: copy.browser.title,
    body: copy.browser.body,
    points: Object.values(copy.browser.points),
    icon: 'download',
    tryRoute: '/browser',
    tryLabel: copy.browser.tryLabel,
    notesLabel: copy.seeEverything,
  },
};
