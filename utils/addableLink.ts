import { joinLinks } from '../modules/maglev-engine/src/linkText.ts';

/**
 * What the clipboard chip and the Paste link button accept: a magnet link or any http(s) link.
 * A link to a .torrent file goes to the torrent flow and any other web link to the link-download
 * flow; the add screen decides which (utils/addSource). Pure: no React.
 */
export function isAddableLink(text: string): boolean {
  const t = text.trim();
  if (/^magnet:\?xt=/i.test(t)) return true;
  // One link with a host. A raw space that belongs to the link is no gap; any other one is words.
  return /^https?:\/\/[^\s/?#]+\S*$/i.test(joinLinks(t));
}
