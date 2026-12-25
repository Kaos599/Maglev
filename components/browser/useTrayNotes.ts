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
}

/**
 * Messages of the browser screen that belong to the Files list. A notice is drawn at the app's root, behind an open
 * sheet, so while the list is open they wait their turn in its own line instead.
 */
export function useTrayNotes(open: boolean) {
  const { showNotice } = useEngineActions();
  const [notes, setNotes] = useState<readonly TrayNote[]>([]);
  const isOpen = useRef(open);
  isOpen.current = open;
  const say = useCallback((note: TrayNote, ms: number) => {
    if (isOpen.current) setNotes((n) => [...n, note]);
    else if (!note.busy) showNotice(note, ms);
  }, [showNotice]);
  const end = useCallback((note: TrayNote) => setNotes((n) => n.filter((x) => x !== note)), []);
  const left = useRef(notes);
  left.current = notes;
  useEffect(() => {
    if (open || !left.current.length) return;
    const kept = left.current.filter((n) => n.keep);
    setNotes([]);
    if (kept.length) afterSheetCloses(() => kept.forEach((n) => showNotice(n, 8000)));
  }, [open, showNotice]);
  // What is still going on gives way to anything that is over.
  return { note: notes.find((n) => !n.busy) ?? notes[0] ?? null, say, end };
}
