import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg } from '../utils/i18n/messages.ts';

// Each message adds one more item, so a language sets its own comma, spaces and word order.
const joinedList = defineCopy('joinedList', {
  next: msg<{ list: string; item: string }>('{{list}}, {{item}}'),
  orNext: msg<{ list: string; item: string }>('{{list}} or {{item}}'),
});

/** "Movies, Music, Books" */
export function joinList(items: readonly string[]): string {
  return items.length ? items.reduce((list, item) => joinedList.next({ list, item })) : '';
}

/** "videos or images" */
export function joinOr(items: readonly string[]): string {
  return items.length ? items.reduce((list, item) => joinedList.orNext({ list, item })) : '';
}
