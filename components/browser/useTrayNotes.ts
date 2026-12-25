import { useCallback, useEffect, useRef, useState } from 'react';
import { useEngineActions } from '../../context/EngineContext';
import { afterSheetCloses } from './FloatingSheet';

/** A message for the line under the chips of the Files list. */
export interface TrayNote {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  /** It needs an answer (Retry, Allow), so a list that closes hands it to the ordinary notice. */
  keep?: boolean;
  /** Work is still going on: it stays until `end` is called with it. */
  busy?: boolean;
  /** When its action stops working (ms since the epoch). A note still waiting in the list goes then. */
  expiresAt?: number;
}

/**
 * The same message as an ordinary notice. One that needs an answer goes as an error: that kind is never dropped, and
 * comes back for the rest of its time after another one took its place. `keep` of a notice means a swipe's Undo, which
 * the next one simply replaces, so of two failed batches only the last would be told.
 */
const asNotice = ({ message, actionLabel, onAction, keep }: TrayNote) => ({ message, actionLabel, onAction, ...(keep ? { error: true } : {}) });

/**
 * Messages of the browser screen that belong to the Files list. A notice is drawn at the app's root, behind an open
 * sheet, so while the list is open they wait their turn in its own line instead.
 */
export function useTrayNotes(open: boolean) {
  const { showNotice } = useEngineActions();
  const [notes, setNotes] = useState<readonly TrayNote[]>([]);
  const isOpen = useRef(open);
  isOpen.current = open;
  const end = useCallback((note: TrayNote) => setNotes((n) => n.filter((x) => x !== note)), []);
  const say = useCallback((note: TrayNote, ms: number) => {
    if (isOpen.current) {
      // A page can start any number of downloads: the same words are not told twice while they wait. One with a button is
      // never dropped, because each button does its own work.
      setNotes((n) => (!note.onAction && !note.busy && n.some((x) => !x.onAction && !x.busy && x.message === note.message) ? n : [...n, note]));
      if (note.expiresAt != null) setTimeout(() => end(note), Math.max(0, note.expiresAt - Date.now()));
    } else if (!note.busy) showNotice(asNotice(note), ms);
  }, [showNotice, end]);
  const left = useRef(notes);
  left.current = notes;
  const handOver = useCallback(() => {
    const kept = left.current.filter((n) => n.keep);
    left.current = [];
    if (kept.length) afterSheetCloses(() => kept.forEach((n) => showNotice(asNotice(n), 8000)));
  }, [showNotice]);
  useEffect(() => {
    if (open || !left.current.length) return;
    handOver();
    setNotes([]);
  }, [open, handOver]);
  // The browser can go away with the list open, while a batch is still being added: from then on there is no line.
  useEffect(() => () => {
    isOpen.current = false;
    handOver();
  }, [handOver]);
  // What is still going on gives way to anything that is over.
  return { note: notes.find((n) => !n.busy) ?? notes[0] ?? null, say, end };
}
