// Saves the one current Assistant conversation so it survives the system ending the process. Pure: storage is
// injected (the hook passes the expo-sqlite kv-store), so Node tests run it with a fake. No React, no expo.
//
// What is saved is exactly the chat items the screen shows, plus whether a turn was running. No API key, no raw
// tool JSON and no model history is saved. After a restore the controller rebuilds the model's history from the
// user and assistant text items only.
import { CARD_EXPIRED_CAPTION } from '../assistant/cardMachine.ts';
import type { ChatItem } from '../assistant/runtime.ts';

export const CHAT_STORE_KEY = 'assistant.chat.v1';
/** The newest items kept. Older ones are dropped first. */
export const MAX_SAVED_ITEMS = 200;
/** Size limit of the saved JSON (characters, close enough to bytes for this text). */
const MAX_SAVED_BYTES = 512 * 1024;

export interface ChatStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SavedChat {
  /** A turn was running when this was saved. If the process then died, the turn was interrupted. */
  busy: boolean;
  items: ChatItem[];
}

export interface ChatStore {
  /** The saved chat, or null when nothing (usable) is saved. */
  load(): SavedChat | null;
  /** Writes the newest items within the caps. Empty items clear the store. */
  save(items: readonly ChatItem[], busy: boolean): void;
  clear(): void;
}

/** The newest items within MAX_SAVED_ITEMS and MAX_SAVED_BYTES. The newest item is always kept. */
export function capItems(items: readonly ChatItem[]): ChatItem[] {
  let out = items.length > MAX_SAVED_ITEMS ? items.slice(items.length - MAX_SAVED_ITEMS) : [...items];
  // Drop the oldest until the JSON fits. Sizes are measured per item so this stays linear.
  let total = out.reduce((n, i) => n + JSON.stringify(i).length + 1, 0);
  let from = 0;
  while (total > MAX_SAVED_BYTES && from < out.length - 1) {
    total -= JSON.stringify(out[from]).length + 1;
    from++;
  }
  if (from > 0) out = out.slice(from);
  return out;
}

type RecordValue = Record<string, unknown>;

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasText(record: RecordValue, ...fields: string[]): boolean {
  return fields.every((field) => typeof record[field] === 'string');
}

function optionalText(record: RecordValue, ...fields: string[]): boolean {
  return fields.every((field) => record[field] === undefined || typeof record[field] === 'string');
}

function textList(value: unknown): boolean {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function validResult(result: unknown): boolean {
  if (!isRecord(result) || !hasText(result, 'handle', 'title', 'sizeText', 'sharingText', 'sourcesText', 'fit', 'fitText') ||
      !optionalText(result, 'label', 'riskyWarning') || !textList(result.reasons) || !Array.isArray(result.chips) ||
      !result.chips.every((chip) => isRecord(chip) && hasText(chip, 'key', 'label'))) return false;
  if (result.safety !== undefined && !(isRecord(result.safety) && hasText(result.safety, 'text', 'level'))) return false;
  const details = result.details;
  return details === undefined || (isRecord(details) && typeof details.fileCount === 'number' &&
    hasText(details, 'totalText', 'moreText') && isRecord(details.kinds) && Array.isArray(details.files) &&
    details.files.every((file) => isRecord(file) && hasText(file, 'name', 'kind', 'sizeText')));
}

const CARD_STATES = ['proposed', 'confirming', 'executing', 'done', 'failed', 'expired', 'dismissed'];

function validItem(item: unknown): item is ChatItem {
  if (!isRecord(item) || typeof item.id !== 'string') return false;
  switch (item.kind) {
    case 'user':
    case 'assistant':
    case 'note':
      return hasText(item, 'text');
    case 'error':
      return hasText(item, 'message') && (item.action === undefined || item.action === 'retry' || item.action === 'settings');
    case 'progress':
      return Array.isArray(item.steps) && item.steps.every((step) => isRecord(step) &&
        hasText(step, 'callId', 'text') && optionalText(step, 'tool', 'detail') &&
        (step.state === 'running' || step.state === 'done' || step.state === 'failed'));
    case 'results':
      return Array.isArray(item.results) && item.results.every(validResult);
    case 'card': {
      const { view, state } = item;
      return isRecord(view) && hasText(view, 'tool', 'title', 'confirmLabel', 'dismissLabel') &&
        optionalText(view, 'sourceName', 'reason') && textList(view.facts) &&
        (view.steps === undefined || textList(view.steps)) && view.cardId === item.id &&
        isRecord(state) && state.cardId === item.id && typeof state.kind === 'string' && CARD_STATES.includes(state.kind) &&
        optionalText(state, 'reason', 'summary', 'error', 'caption');
    }
    case 'question':
      return hasText(item, 'question') && textList(item.options) && optionalText(item, 'answered');
    case 'link': {
      const { target } = item;
      if (!hasText(item, 'label') || !isRecord(target)) return false;
      switch (target.screen) {
        case 'transfer': return hasText(target, 'id');
        case 'search': return optionalText(target, 'query');
        case 'transfers': return optionalText(target, 'filter');
        case 'settings': return optionalText(target, 'section');
        case 'add_download': return true;
        default: return false;
      }
    }
    default:
      return false;
  }
}

/**
 * Makes saved items safe to show in a new process. Nothing is running any more, and every handle (r1, t1) and
 * card id belonged to the old session:
 *  - a card that was still open (proposed, confirming, executing, failed) becomes expired,
 *  - result cards are marked expired (their handles no longer resolve),
 *  - a running progress step becomes failed,
 *  - streaming text stops streaming.
 */
export function restoreItems(items: readonly ChatItem[]): ChatItem[] {
  const savedIds = new Set(items.map((item) => item.id));
  const seenIds = new Set<string>();
  let duplicateId = 0;
  return items.map((i): ChatItem => {
    // Older chats could reuse identifiers after Retry. Every row needs its own list key.
    if (seenIds.has(i.id)) {
      let id: string;
      do {
        id = `saved-${++duplicateId}`;
      } while (savedIds.has(id));
      i = i.kind === 'card' ? { ...i, id, view: { ...i.view, cardId: id }, state: { ...i.state, cardId: id } } : { ...i, id };
    }
    seenIds.add(i.id);
    switch (i.kind) {
      case 'card': {
        const k = i.state.kind;
        if (k === 'proposed' || k === 'confirming' || k === 'executing' || k === 'failed') {
          return { ...i, state: { kind: 'expired', cardId: i.state.cardId, caption: CARD_EXPIRED_CAPTION } };
        }
        return i;
      }
      case 'results':
        return { ...i, results: i.results.map((r) => ({ ...r, expired: true })) };
      case 'progress':
        return { ...i, steps: i.steps.map((s) => (s.state === 'running' ? { ...s, state: 'failed' as const } : s)) };
      case 'assistant':
        return i.streaming ? { ...i, streaming: false } : i;
      default:
        return i;
    }
  });
}

export function createChatStore(storage: ChatStorage): ChatStore {
  return {
    load() {
      try {
        const raw = storage.getItem(CHAT_STORE_KEY);
        if (!raw) return null;
        const v = JSON.parse(raw) as { v?: unknown; busy?: unknown; items?: unknown };
        if (v?.v !== 1 || !Array.isArray(v.items)) return null;
        const items: ChatItem[] = [];
        let canRetry = false;
        for (const row of v.items) {
          const valid = validItem(row);
          if (isRecord(row) && row.kind === 'user') canRetry = valid;
          if (!valid) continue;
          if (row.kind === 'error' && row.action === 'retry' && !canRetry) {
            items.push({ kind: 'error', id: row.id, message: row.message });
          } else items.push(row);
        }
        return items.length > 0 ? { busy: v.busy === true && canRetry, items } : null;
      } catch {
        return null;
      }
    },
    save(items, busy) {
      try {
        if (items.length === 0) {
          storage.setItem(CHAT_STORE_KEY, '');
          return;
        }
        storage.setItem(CHAT_STORE_KEY, JSON.stringify({ v: 1, busy, items: capItems(items) }));
      } catch {
        // A failed write must never break the chat.
      }
    },
    clear() {
      try {
        storage.setItem(CHAT_STORE_KEY, '');
      } catch {
        // nothing to do
      }
    },
  };
}
