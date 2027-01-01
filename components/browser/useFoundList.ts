import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { sanitizeFileName, type FoundItem } from 'maglev-engine';
import { useEngineActions, useEngineState } from '../../context/EngineContext';
import { foundTray } from '../../constants/copy';
import { useBrowserPrefs } from '../../utils/prefs/browser';
import { hasSizeFilter } from '../search/sizeRange';
import { useScreenReader } from '../ui/useScreenReader';
import { splitSmall } from './foundFilter';
import { fileTypeOf, keepParts, keepTicked, listFiles, lookupsLeft, nextLead, whyLeftOut, type FileList, type FilesView, type HeldOrder, type Lookup } from './foundList';
import { foundRowName } from './foundRowText';
import { lookUpSize, restLeft, sizeSettled, useAskRound, useKnownFiles } from './useFoundSize';

const NONE: ReadonlySet<string> = new Set();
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
export function useFoundList({ visible, items: live, playing = NONE, view, transfers, userAgent, undoIds, quiet }: {
  visible: boolean;
  items: readonly FoundItem[];
  /** The rows that play now. */
  playing?: ReadonlySet<string>;
  view: FilesView;
  /** Found item id to the download that has its link. */
  transfers: ReadonlyMap<string, string>;
  userAgent: string;
  /** Files that Undo would bring back: they are not new. */
  undoIds?: readonly string[];
  /** The sheet says itself what Scan again found. */
  quiet: boolean;
}) {
  const [prefs] = useBrowserPrefs();
  const { probeStream } = useEngineActions();
  const { onMeteredNetwork } = useEngineState();
  const reader = useScreenReader();
  // What the lookups learned counts too: a link that only looks like a video is small once its size or page answer is known.
  const learned = useKnownFiles();
  // A closed list does no work: files found and sizes learned meanwhile are read when it opens.
  const read = useRef(learned);
  if (visible) read.current = learned;
  const known = read.current;
  const last = useRef(live);
  const { filters, showSmall, started, asked, picked } = view;
  const items = useMemo(() => (visible ? keepTicked(last.current, live, picked) : last.current), [visible, live, picked]);
  last.current = items;
  const { filesSort: sort, hideSmallFiles, nameFilesAfterPage } = prefs;
  const hiding = hideSmallFiles && !showSmall;

  // Each opening and new page sorts afresh, and once more when the sizes are in or SETTLE_MS is over. That
  // is the only sort nobody asks for: it is dropped when the person does anything first, and later sizes only offer
  // "Sort again".
  const [round, setRound] = useState(0);
  const [settling, setSettling] = useState(false);
  // The files that are not new: what was there when the list settled, or at the last Scan again. Null until it settles.
  const [old, setOld] = useState<ReadonlySet<string> | null>(null);
  // New files Show has led to.
  const [shownNew, setShownNew] = useState<ReadonlySet<string>>(NONE);
  const opening = visible ? asked : null;
  const [opened, setOpened] = useState<typeof opening>(null);
  const [seen, setSeen] = useState(view);
  // This draw is thrown away for one with the new round.
  const restarting = opening !== null && opened !== opening;
  if (opened !== opening) {
    setOpened(opening);
    setSeen(view);
    setSettling(opening !== null);
    setOld(null);
    if (opening) setRound((r) => r + 1);
  } else if (seen !== view || (settling && reader)) {
    // A chip, a filter, the search or a tick; and with a screen reader on, moving rows would lose its place.
    setSeen(view);
    setSettling(false);
  } else if (visible && !settling && !old && items.length > 0) {
    setOld(new Set(items.map((i) => i.id)));
  }
  useEffect(() => {
    if (undoIds?.length) setOld((was) => was && new Set([...was, ...undoIds]));
  }, [undoIds]);

  // A row that moves while files are ticked, or under a screen reader, would put a tap on the wrong one.
  const led = useRef<ReadonlySet<string> | null>(null);
  if (visible) led.current = nextLead(restarting ? null : led.current, playing, reader || picked !== null);
  const lead = led.current ?? NONE;

  const nameOf = useMemo(() => {
    // By item, so new files leave the names of the others alone and those of files that left are not kept.
    const names = new WeakMap<FoundItem, string>();
    return (item: FoundItem) => {
      let name = names.get(item);
      if (name === undefined) names.set(item, (name = foundRowName(item, nameFilesAfterPage, sanitizeFileName)));
      return name;
    };
  }, [nameFilesAfterPage]);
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
  const lastList = useRef<FileList | null>(null);
  const list = useMemo(() => {
    if (restarting && lastList.current) return lastList.current;
    const next = listFiles({ items, tiny: small.hidden, filters, sort, hideSmall: hideSmallFiles, showSmall, ctx: { sizeOf: known.sizeOf, nameOf, inTransfers, lookup: lookupOf }, held: settled.held, lead });
    settled.held = next.held;
    return (lastList.current = keepParts(lastList.current, next));
    // `restarting` is left out: the draw after it has a new `settled`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, small, known, lookupOf, nameOf, inTransfers, items, filters, sort, hideSmallFiles, showSmall, lead]);
  // Small files that are hidden are not in `base`, so they are not called new.
  const newIds = useMemo<ReadonlySet<string>>(() => (old ? new Set(list.base.filter((i) => !old.has(i.id)).map((i) => i.id)) : NONE), [old, list.base]);
  // Still to be shown: neither led to by Show nor sorted in since.
  const { sorted } = list.held;
  const unseen = useMemo<ReadonlySet<string>>(() => new Set([...newIds].filter((id) => !shownNew.has(id) && !sorted.has(id))), [newIds, shownNew, sorted]);
  const outOfDate = list.held.stale || list.outside.size > 0;

  // ---- rows on screen ask for their own size (useFoundSize); this asks for the rest, a few at a time ----
  const askRound = useAskRound();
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
  }, [visible, items, asked, askRound, plan, userAgent, probeStream]);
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
  const news = visible && unseen.size > 0;
  const latest = useRef({ unseen, quiet });
  latest.current = { unseen, quiet };
  useEffect(() => {
    if (news && !latest.current.quiet) AccessibilityInfo.announceForAccessibility(foundTray.newFiles(latest.current.unseen.size));
  }, [news]);

  const whyLeft = useMemo(() => {
    const rules = { inTransfers, sizeOf: known.sizeOf, sizeLimited, outside: list.outside, small: hiding ? list.smallListed : undefined };
    return (i: FoundItem) => whyLeftOut(i, rules);
  }, [inTransfers, known, sizeLimited, hiding, list]);
  const skip = useCallback((i: FoundItem) => whyLeft(i) !== null, [whyLeft]);

  return {
    ...list,
    items, newIds, unseen, whyLeft,
    filterContext: { sizeOf: known.sizeOf, nameOf, inTransfers, lookup: lookupOf },
    /** The Files button's number: small files are left out of it even while they are listed. */
    listed: hideSmallFiles ? small.shown.length : items.length,
    sort, hiding, stale, checking, reader, skip, nameOf, noteTouch,
    sizeOf: known.sizeOf,
    /** Changes when the list is sorted afresh, so it can go back to the top. */
    settled,
    sortNow: useCallback(() => setRound((r) => r + 1), []),
    /** Show led to these. */
    noteShown: useCallback((ids: ReadonlySet<string>) => setShownNew((was) => new Set([...was, ...ids])), []),
    /** Scan again starts: what is listed now, or was removed before, is not new. An empty list starts over. */
    noteScan: useCallback(() => {
      const now = last.current.map((i) => i.id);
      if (now.length) return setOld((was) => new Set([...(was ?? []), ...now]));
      setOld(null);
      setSettling(true);
    }, []),
  };
}
