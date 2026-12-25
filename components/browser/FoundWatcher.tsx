import { useEffect, useLayoutEffect } from 'react';
import { useEngineFact, type EngineTelemetryValue } from '../../context/EngineContext';
import { sameDownloads } from '../../utils/browser/foundButton';
import { foundListOpened, hear } from './foundButtonMarks';

let heard: EngineTelemetryValue['allDownloads'] = [];
let news = 0;

/** A number that changes when a download comes, goes or changes phase, never on a plain tick. */
function newsCount({ allDownloads }: EngineTelemetryValue): number {
  if (!sameDownloads(heard, allDownloads)) news++;
  heard = allDownloads;
  return news;
}

/**
 * Keeps what the Found button remembers (specs/found-button). Draws nothing. It is there as long as the browser is, also
 * on a blank tab and with the button turned off, so a download that fails while no button shows still warns later.
 * Nothing is heard while no browser screen is there or Maglev is in the background.
 */
export function FoundWatcher({ pageUrl, listOpen }: { pageUrl: string | undefined; listOpen: boolean }) {
  const count = useEngineFact(newsCount);
  // Before the paint: the button must not show a finished download as nothing for a frame.
  useLayoutEffect(() => hear(heard), [count]);
  // The button, the page menu, a notice and the media menu all open the list. A failure after that warns again.
  useEffect(() => {
    if (listOpen) foundListOpened(pageUrl);
  }, [listOpen, pageUrl]);
  return null;
}
