import { useEffect, useLayoutEffect } from 'react';
import { useEngineFact, type EngineTelemetryValue } from '../../context/EngineContext';
import { foundPageKey, foundPhase, type FoundRowPhase } from '../../utils/browser/foundButton';
import { foundListOpened, hear } from './foundButtonMarks';

let last: { downloads: EngineTelemetryValue['downloads']; text: string } | null = null;

/** What the button remembers downloads by, as text: it changes when one comes, goes or changes phase, never on a plain tick. */
function phasesText({ downloads }: EngineTelemetryValue): string {
  // React asks more than once for the same list.
  if (last?.downloads !== downloads) {
    const rows = downloads.map((d): FoundRowPhase => ({ id: d.id, phase: foundPhase(d), addedAt: d.addedAt, page: foundPageKey(d.pageUrl) }));
    last = { downloads, text: JSON.stringify(rows) };
  }
  return last.text;
}

/**
 * Keeps what the Found button remembers (specs/found-button). Draws nothing. It is there as long as the browser is, also
 * on a blank tab and with the button turned off, so a download that fails while no button shows still warns later.
 */
export function FoundWatcher({ pageUrl, listOpen }: { pageUrl: string | undefined; listOpen: boolean }) {
  const text = useEngineFact(phasesText);
  // Before the paint: the button must not show a finished download as nothing for a frame.
  useLayoutEffect(() => hear(JSON.parse(text) as FoundRowPhase[]), [text]);
  // The button, the page menu, a notice and the media menu all open the list. A failure after that warns again.
  useEffect(() => {
    if (listOpen) foundListOpened(pageUrl);
  }, [listOpen, pageUrl]);
  return null;
}
