import { useEffect } from 'react';
import { sheetName, uiTrace, uiTraceOn } from './debug/uiTrace';

/** Trace visible sheets, dialogs and cards in debug builds. */
export function useOverlayTracking(visible: boolean, kind: 'sheet' | 'dialog' | 'card' = 'sheet', testID?: string): void {
  useEffect(() => {
    if (!visible) return;
    const untrace = uiTraceOn() ? uiTrace().openSheet(sheetName(kind, testID)) : undefined;
    return () => { untrace?.(); };
  }, [visible, kind, testID]);
}
