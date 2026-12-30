import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';

let pending: { from: string; url: string; expires: number } | undefined;

/** One deliberate result tap opens the existing anonymous quality reader. */
export function openMediaLabDownload(url: string): boolean {
  pending = undefined;
  if (!/^https:\/\/(?:www\.youtube\.com\/watch\?v=[\w-]{11}|soundcloud\.com\/[\w-]+\/[\w-]+|www\.bilibili\.com\/video\/(?:av\d+|BV\w+)\/?)$/.test(url)) return false;
  const from = 'media-lab-' + randomUUID();
  pending = { url, from, expires: Date.now() + 30000 };
  router.push({ pathname: '/add-download', params: { url, from } });
  return true;
}

/** An external route alone must never start a network read. */
export function takeMediaLabPick(from: unknown, url: unknown): boolean {
  if (!pending || pending.from !== from) return false;
  const ticket = pending;
  pending = undefined;
  return ticket.url === url && Date.now() <= ticket.expires;
}
