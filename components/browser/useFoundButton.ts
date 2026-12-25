import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useEngineFact, type EngineTelemetryValue } from '../../context/EngineContext';
import { foundCounts, foundPageKey, foundPercent, type FoundCounts } from '../../utils/browser/foundButton';
import { foundMarks, foundMarksVersion, isFromPage, subscribeFoundMarks } from './foundButtonMarks';

/** One answer about the downloads started from a page. The caller draws again only when the answer changes. */
function usePageFact<T extends string | number>(pageUrl: string, pick: (mine: EngineTelemetryValue['downloads']) => T): T {
  const version = useSyncExternalStore(subscribeFoundMarks, foundMarksVersion, foundMarksVersion);
  const page = foundPageKey(pageUrl);
  return useEngineFact(
    useCallback(
      ({ downloads }: EngineTelemetryValue) => pick(page ? downloads.filter((d) => isFromPage(d.id, page)) : []),
      // `version`: what is remembered changed, so the same downloads can have another answer.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [page, pick, version],
    ),
  );
}

const countsText = (mine: EngineTelemetryValue['downloads']) => JSON.stringify(foundCounts(mine, foundMarks()));
const percentOrNone = (mine: EngineTelemetryValue['downloads']) => foundPercent(mine) ?? -1;

/** What the downloads of this page do, for the button's sign and its spoken label. */
export function useFoundCounts(pageUrl: string): FoundCounts {
  const text = usePageFact(pageUrl, countsText);
  return useMemo(() => JSON.parse(text) as FoundCounts, [text]);
}

/** Whole percent of what runs from this page, or null when it can't be known. */
export function useFoundPercent(pageUrl: string): number | null {
  const percent = usePageFact(pageUrl, percentOrNone);
  return percent < 0 ? null : percent;
}
