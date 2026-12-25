import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { sanitizeFileName, type FoundItem } from 'maglev-engine';
import { useEngineActions, useEngineState } from '../../context/EngineContext';
import { foundTray } from '../../constants/copy';
import { useBrowserPrefs } from '../../utils/prefs/browser';
import { hasSizeFilter } from '../search/sizeRange';
import { useScreenReader } from '../ui/useScreenReader';
import { splitSmall } from './foundFilter';
import { fileTypeOf, listFiles, lookupsLeft, notForSelectAll, type FilesView, type HeldOrder, type Lookup } from './foundList';
import { foundRowName } from './foundRowText';
import { lookUpSize, restLeft, sizeSettled, useKnownFiles } from './useFoundSize';

/** How long the first sizes get before the list is sorted by them. */
const SETTLE_MS = 1500;
/** Rows that fit on a tall screen: their sizes are worth waiting for. */
const FIRST_SCREEN = 10;
/** Background lookups at once. The prober runs as many, so a row that comes on screen waits for one answer at most. */
const BACKGROUND = 3;
/** A pause in typing before the new count is read aloud. */
const SPEAK_MS = 800;

/**
 * The rows of the Files list, in order, with everything the sheet says about them. A row that has been listed keeps its
 * place, and stays, until the person changes a filter, the order or the search, or opens the list again.
 */
export function useFoundList({ visible, items: live, view, transfers, userAgent }: {
  visible: boolean;
  items: readonly FoundItem[];
  view: FilesView;
  /** Found item id to the download that has its link. */
  transfers: ReadonlyMap<string, string>;
  userAgent: string;
}) {
  const [prefs] = useBrowserPrefs();
  const { probeStream } = useEngineActions();
  const { onMeteredNetwork } = useEngineState();
  const reader = useScreenReader();
  // What the lookups learned counts too: a link that only looks like a video is small once its size or page answer is known.
  const known = useKnownFiles();
  // A closed list does no work: files found meanwhile are read when it opens.
  const last = useRef(live);
  if (visible) last.current = live;
  const items = last.current;
  const { filters, showSmall, started, asked } = view;
  const { filesSort: sort, hideSmallFiles, nameFilesAfterPage } = prefs;
  const hiding = hideSmallFiles && !showSmall;

  // Each opening, new page and Scan again sorts afresh, and once more when the sizes are in or SETTLE_MS is over. That
  // is the only sort nobody asks for: it is dropped when the person does anything first, and later sizes only offer
  // "Sort again".
  const [round, setRound] = useState(0);
  const [settling, setSettling] = useState(false);
  const opening = visible ? asked : null;
  const [opened, setOpened] = useState<typeof opening>(null);
  const [seen, setSeen] = useState(view);
  if (opened !== opening) {
    setOpened(opening);
    setSeen(view);
    setSettling(opening !== null);
    if (opening) setRound((r) => r + 1);
  } else if (seen !== view || (settling && reader)) {
    // A chip, a filter, the search or a tick; and with a screen reader on, moving rows would lose its place.
    setSeen(view);
    setSettling(false);
  }

  const nameOf = useMemo(() => {
    const names = new Map<FoundItem, string>();
    return (item: FoundItem) => {
      let name = names.get(item);
      if (name === undefined) names.set(item, (name = foundRowName(item, nameFilesAfterPage, sanitizeFileName)));
      return name;
    };
    // New names for new items, so names of files that left are not kept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, nameFilesAfterPage]);
  const inTransfers = useCallback((i: FoundItem) => transfers.has(i.id) || started.has(i.id), [transfers, started]);
  const small = useMemo(() => splitSmall(items, known.sizeOf, known.pageOf), [items, known]);

  // ---- the sizes to ask for, the likely largest first ----
  const sizeLimited = hasSizeFilter(filters.size);
  const plan = useMemo(() => ({ sort, sizeLimited, types: filters.types, metered: onMeteredNetwork }), [sort, sizeLimited, filters.types, onMeteredNetwork]);
  // Read again with each batch of answers (`known`), so an answer and the end of its wait are seen together.
  const { planned, lookupOf } = useMemo(() => {
    const planned = new Set(known && lookupsLeft(items, sizeSettled, asked, plan).map((i) => i.id));
    return { planned, lookupOf: (i: FoundItem): Lookup => (sizeSettled(i) ? 'done' : planned.has(i.id) ? 'asking' : 'later') };
  }, [items, known, asked, plan]);

  // One of these per sort: it holds the rows placed since.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const settled = useMemo<{ held: HeldOrder | null }>(() => ({ held: null }), [round, filters, sort, hiding]);
  const list = useMemo(() => {
    const next = listFiles({ items, tiny: small.hidden, filters, sort, hideSmall: hideSmallFiles, showSmall, ctx: { sizeOf: known.sizeOf, nameOf, inTransfers, lookup: lookupOf }, held: settled.held });
    settled.held = next.held;
    return next;
  }, [settled, small, known, lookupOf, nameOf, inTransfers, items, filters, sort, hideSmallFiles, showSmall]);
  const outOfDate = list.held.stale || list.outside.size > 0;

  // ---- rows on screen ask for their own size (useFoundSize); this asks for the rest, a few at a time ----
  useEffect(() => {
    if (!visible) return;
    let on = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const askAll = async () => {
      const queue = lookupsLeft(items, sizeSettled, asked, plan);
      const work = async () => {
        for (let item = queue.shift(); on && item; item = queue.shift()) {
          const { id } = item;
          await lookUpSize(item, userAgent, probeStream, () => {
            if (on) asked.add(id);
            return on;
          });
        }
      };
      await Promise.all(Array.from({ length: BACKGROUND }, work));
      // A server that asked for a break is asked again when it is over.
      const waits = on ? items.map(restLeft).filter((ms) => ms > 0) : [];
      if (waits.length) timer = setTimeout(() => void askAll(), Math.min(...waits));
    };
    void askAll();
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [visible, items, asked, plan, userAgent, probeStream]);
  // Sizes a limit still waits for.
  const checking = visible && sizeLimited && items.some((i) => (!filters.types.size || filters.types.has(fileTypeOf(i))) && !sizeSettled(i));

  // ---- the one timed sort. A list that opens empty waits for its first files. ----
  const noteTouch = useCallback(() => setSettling(false), []);
  const waiting = settling && items.length > 0;
  const sizesIn = waiting && planned.size === 0 && list.shown.slice(0, FIRST_SCREEN).every((i) => lookupOf(i) === 'done');
  const sortDue = useRef(outOfDate);
  sortDue.current = outOfDate;
  useEffect(() => {
    if (!waiting) return;
    const settle = () => {
      setSettling(false);
      if (sortDue.current) setRound((r) => r + 1);
    };
    if (sizesIn) return settle();
    const t = setTimeout(settle, SETTLE_MS);
    return () => clearTimeout(t);
  }, [waiting, sizesIn]);
  // While that sort is still to come, the list needs no button.
  const stale = outOfDate && !settling;

  // ---- read aloud: the count after the person changed something, and new files once ----
  const count = useRef({ shown: 0, total: 0 });
  count.current = { shown: list.shown.length, total: list.base.length };
  const said = useRef({ filters, asked });
  useEffect(() => {
    const samePage = said.current.asked === asked;
    const changed = said.current.filters !== filters;
    said.current = { filters, asked };
    if (!visible || !samePage || !changed) return;
    const t = setTimeout(() => AccessibilityInfo.announceForAccessibility(foundTray.countOf(count.current.shown, count.current.total)), SPEAK_MS);
    return () => clearTimeout(t);
  }, [visible, filters, asked]);
  const news = visible && stale && list.held.fresh > 0;
  const fresh = useRef(list.held.fresh);
  fresh.current = list.held.fresh;
  useEffect(() => {
    if (news) AccessibilityInfo.announceForAccessibility(foundTray.newFiles(fresh.current));
  }, [news]);

  const skip = useMemo(() => {
    const left = notForSelectAll(inTransfers, known.sizeOf, sizeLimited);
    return (i: FoundItem) => left(i) || list.outside.has(i.id) || (hiding && list.smallListed.has(i.id));
  }, [inTransfers, known, sizeLimited, hiding, list]);

  return {
    ...list,
    fresh: list.held.fresh,
    items,
    /** The Files button's number: small files are left out of it even while they are listed. */
    listed: hideSmallFiles ? small.shown.length : items.length,
    sort, hiding, stale, checking, reader, skip, nameOf, noteTouch,
    sizeOf: known.sizeOf,
    /** Changes when the list is sorted afresh, so it can go back to the top. */
    settled,
    sortNow: useCallback(() => setRound((r) => r + 1), []),
  };
}
