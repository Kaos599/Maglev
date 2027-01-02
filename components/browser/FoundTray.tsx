import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Keyboard, ScrollView, StyleSheet, Text, View, findNodeHandle, useWindowDimensions } from 'react-native';
import { cancelAnimation, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import * as Clipboard from 'expo-clipboard';
import type { FoundItem } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type, touch } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { haptic } from '../../constants/haptics';
import { mediaHelp } from '../../constants/mediaDiagnostics';
import { MediaDetails } from './MediaDetails';
import { empty, foundTray, queueCopy } from '../../constants/copy';
import { motion } from '../../constants/theme';
import { batchUndoWindowMs } from '../../utils/undoWindow';
import { updateBrowserPrefs, useBrowserPrefs } from '../../utils/prefs/browser';
import { getFilesView, subscribeFilesView, updateFilesView } from '../../utils/browser/tabData';
import { debugActionsOn } from '../../utils/debug/uiTrace';
import { Button, ButtonPair, EmptyBlock, IconButton, PressableScale, Sheet, TextField } from '../ui';
import { LoadingDots } from '../ui/Button';
import { useMotion } from '../ui/useMotion';
import { useNarrowText } from '../ui/useNarrowText';
import { ConnectionTestPanel } from './ConnectionTestPanel';
import { FoundChips, FoundLine, type FoundLineProps } from './FoundChips';
import { FoundFilterSheet } from './FoundFilterSheet';
import { FoundRows, TransferMatches } from './FoundRows';
import { allSelected, canSelect, toggleSelected } from './foundBatch';
import { queueFits, reasonsRoom, tooTight } from './foundRoom';
import { MAX_FOUND } from './foundFilter';
import { NO_FILTERS, availableFormats, clearHiding, filesReturnTarget, filterCount, isFiltered, keptFormats, leftOut, noMatchText, orderText, passes, selectMore, selectedText, type FileFilters, type FilesAnchor, type FileType } from './foundList';
import { sameMatches } from './foundTransfers';
import { NONE_PLAYING } from './nowPlaying';
import { useFoundList } from './useFoundList';
import { holdLookups } from './useFoundSize';
import type { TrayNote } from './useTrayNotes';

/** "Looking for files" gives way to the empty list after this long. */
const LOOKING_MS = 3000;
/** Scan again has its answer this long after the last new file came in. */
const FOUND_QUIET_MS = 700;
/** A screen reader hears how many files a search matches this long after the last letter. */
const SEARCH_SAID_MS = 700;
/** How long "Copied" stands in for "Copy links". */
const COPIED_MS = 2000;
/** The tint on new rows after Show: how long it holds before it fades, and how long it stays with reduced motion. */
const TINT_HOLD_MS = 1500;
const TINT_STILL_MS = 3000;
/** The hint's line at the default text size. It keeps this height when longer words are drawn smaller, so the rows stay where they are. */
const HINT_LINE_DP = 17;

const NO_TRANSFERS: ReadonlyMap<string, string> = new Map();

export interface FoundUndo {
  message: string;
  ids?: readonly string[];
}

export interface FoundTrayProps {
  visible: boolean;
  mediaDiagnostics?: boolean;
  /** The tab whose list this is: filters, search and ticks are kept with it (utils/browser/tabData.ts). */
  tab: string;
  items: readonly FoundItem[];
  /** Links a batch could not add because their device is not allowed yet, with the device's name. */
  refused?: Readonly<Record<string, string>>;
  onClose: () => void;
  /** A file row was tapped. */
  onPick: (item: FoundItem) => void;
  /** A stream row (HLS or DASH) was tapped. */
  onPickStream: (item: FoundItem) => void;
  /** Removes one file from the list. */
  onRemove: (item: FoundItem) => void;
  /** Removes the ticked files. */
  onRemoveMany: (items: readonly FoundItem[]) => void;
  /** Empties the list. */
  onClear: () => void;
  /** Scans the page again. Nothing listed goes away. */
  onScanAgain: () => void;
  /** "Show all images" for this tab, switched in the filters. */
  allImages?: boolean;
  onAllImages: (on: boolean) => void;
  /** The picked rows go to the batch sheet. */
  onDownloadSelected: (items: FoundItem[]) => void;
  /** The picked rows go straight to the queue, or to the batch sheet when something needs the person first. */
  onQueueSelected: (items: FoundItem[], nameOf: (item: FoundItem) => string) => void;
  /** A message of the browser screen, for the line under the chips. `onNoteEnd` takes it away. */
  note?: TrayNote | null;
  onNoteEnd: (note: TrayNote) => void;
  onNoteAction: (note: TrayNote) => void;
  /** The note is on screen. One that never was is told when the list closes. */
  onNoteSeen?: (note: TrayNote) => void;
  /** A row tagged "In Transfers" was tapped. */
  onOpenTransfer?: (downloadId: string) => void;
  /** Set for a few seconds after Remove or Clear all: the line under the chips offers Undo. */
  undo?: FoundUndo | null;
  onUndo?: () => void;
  onUndoDismiss?: (undo: FoundUndo) => void;
  onNoteDismiss?: (note: TrayNote) => void;
  /** The user agent the page used. Sent with size requests, like a download. */
  userAgent?: string;
  /** Ids of the rows whose file plays on the page now. */
  playingIds?: ReadonlySet<string>;
}

function subscribeKeyboard(notify: () => void) {
  const show = Keyboard.addListener('keyboardDidShow', notify);
  const hide = Keyboard.addListener('keyboardDidHide', notify);
  return () => { show.remove(); hide.remove(); };
}

const skipKeyboard = () => () => {};
const keyboardVisible = () => Keyboard.isVisible();
const keyboardHidden = () => false;

/** The files the page loaded or links to: search, filter and sort them, tap one to download it, or select several. */
export function FoundTray({ visible, mediaDiagnostics = false, tab, items, playingIds = NONE_PLAYING, refused, onClose, onPick, onPickStream, onRemove, onRemoveMany, onClear, onScanAgain, allImages = false, onAllImages, onDownloadSelected, onQueueSelected, note = null, onNoteEnd, onNoteAction, onNoteSeen, undo = null, onUndo, onUndoDismiss, onNoteDismiss, onOpenTransfer, userAgent = '' }: FoundTrayProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const narrow = useNarrowText();
  const { height, fontScale } = useWindowDimensions();
  const keyboardUp = useSyncExternalStore(visible ? subscribeKeyboard : skipKeyboard, visible ? keyboardVisible : keyboardHidden, keyboardHidden);
  const [prefs] = useBrowserPrefs();
  const view = useSyncExternalStore(subscribeFilesView, () => getFilesView(tab), () => getFilesView(tab));
  const { filters, asked } = view;
  const [transfers, setTransfers] = useState(NO_TRANSFERS);
  // Scan again: running, and then what it found.
  const [scanning, setScanning] = useState(false);
  const [said, setSaid] = useState<(TrayNote & { cleared?: boolean }) | null>(null);
  const list = useFoundList({ visible, items, playing: playingIds, view, transfers, userAgent, undoIds: undo?.ids, quiet: scanning || said !== null });
  // Size requests wait until the sheet is on screen. Set before the rows' own effects, which ask for them.
  const startLookups = useRef(() => {});
  useLayoutEffect(() => {
    if (!visible) return;
    startLookups.current = holdLookups();
    return () => startLookups.current();
  }, [visible]);
  const onOpened = useCallback(() => startLookups.current(), []);
  const firstVisible = useRef<string | undefined>(undefined);
  const [filterAnchor, setFilterAnchor] = useState<FilesAnchor | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  useEffect(() => {
    if (!visible) { setFilterOpen(false); setFilterAnchor(null); }
  }, [visible]);
  // Pull request builds only: the row's connection test, shown in place of the list.
  const testOn = useMemo(() => debugActionsOn(), []);
  const [testing, setTesting] = useState<FoundItem | null>(null);
  // Another page: what was open over the old list closes.
  useEffect(() => {
    setFilterOpen(false);
    setTesting(null);
    setScanning(false);
    setSaid(null);
  }, [asked]);

  const some = list.items.length > 0;
  const many = list.items.length > 1 || (some && isFiltered(filters));
  const selecting = some && view.picked !== null;
  const picked = selecting ? view.picked : null;
  const searching = many && view.searching;

  const setFilters = (change: Partial<FileFilters>) => updateFilesView(tab, { filters: { ...getFilesView(tab).filters, ...change } });
  const setTypes = (types: ReadonlySet<FileType>) => setFilters({ types, formats: keptFormats(filters.formats, types, list.base) });
  const setPicked = (next: ReadonlySet<string> | null) => updateFilesView(tab, { picked: next });
  const setShowSmall = (showSmall: boolean) => updateFilesView(tab, { showSmall });
  const closeSearch = () => {
    updateFilesView(tab, { searching: false });
    if (filters.query) setFilters({ query: '' });
    focusOn(() => searchNode.current);
  };
  // Only a tap on Search raises the keyboard. A search kept from before just shows its field.
  const typeAtOnce = useRef(false);
  const openSearch = () => {
    typeAtOnce.current = true;
    updateFilesView(tab, { searching: true });
  };
  const openFilters = () => {
    list.noteTouch();
    const id = firstVisible.current;
    setFilterAnchor(id && id !== list.shown[0]?.id ? { id, order: list.settled, alignTop: true } : null);
    setNewRow(null);
    typeAtOnce.current = false;
    Keyboard.dismiss();
    setFilterOpen(true);
  };
  const close = () => {
    typeAtOnce.current = false;
    setFilterOpen(false);
    setTesting(null);
    setScanning(false);
    setSaid(null);
    onClose();
  };

  // ---- Scan again ----
  const [looking, setLooking] = useState(false);
  useEffect(() => {
    if (!looking) return;
    const t = setTimeout(() => setLooking(false), LOOKING_MS);
    return () => clearTimeout(t);
  }, [looking]);
  useEffect(() => {
    if (some) setLooking(false);
  }, [some]);
  const scanAgain = () => {
    onScanAgain();
    list.noteScan();
    setSaid(null);
    setNewRow(null);
    if (some) setScanning(true);
    else setLooking(true);
  };
  const found = list.newIds.size;
  useEffect(() => {
    if (!scanning) return;
    const t = setTimeout(() => {
      setScanning(false);
      setSaid({ message: found > 0 ? foundTray.foundNew(found) : foundTray.nothingNew });
    }, found > 0 ? FOUND_QUIET_MS : LOOKING_MS);
    return () => clearTimeout(t);
  }, [scanning, found]);

  // ---- Show: to the first new file, with a tint on the new ones that fades once ----
  const tint = useSharedValue(0);
  const { disabled: still } = useMotion();
  const [newRow, setNewRow] = useState<{ id: string; ids: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    if (!newRow) return;
    tint.value = 1;
    const fade = motion.duration.base;
    if (!still) tint.value = withDelay(TINT_HOLD_MS, withTiming(0, { duration: fade }));
    const t = setTimeout(() => setNewRow(null), still ? TINT_STILL_MS : TINT_HOLD_MS + fade + 50);
    return () => {
      clearTimeout(t);
      cancelAnimation(tint);
    };
  }, [newRow, still, tint]);
  const showNew = () => {
    list.noteTouch();
    // After Scan again: what it found. Otherwise what came since the last Show.
    const ids = said || !list.unseen.size ? list.newIds : list.unseen;
    const inList = list.shown.find((i) => ids.has(i.id));
    const first = inList ?? list.base.find((i) => ids.has(i.id));
    list.noteShown(ids);
    if (!first) return setSaid(null);
    if (!inList) {
      const next = clearHiding(first, filters, list.filterContext);
      updateFilesView(tab, { filters: next, ...(next.query ? {} : { searching: false }) });
    }
    setSaid(inList ? null : { message: foundTray.shownCleared(list.base.filter((i) => ids.has(i.id)).length), cleared: true });
    setFilterAnchor(null);
    setNewRow({ id: first.id, ids });
    focusOn(() => rowNodes.current.get(first.id));
  };

  // ---- screen reader focus: a control that goes away hands it to the next one that makes sense ----
  const rowNodes = useRef(new Map<string, unknown>());
  const undoNode = useRef<any>(null);
  const closeNode = useRef<any>(null);
  const lineNode = useRef<any>(null);
  const selectNode = useRef<any>(null);
  const searchNode = useRef<any>(null);
  const onNode = useCallback((id: string, node: unknown) => {
    if (node) rowNodes.current.set(id, node);
    else rowNodes.current.delete(id);
  }, []);
  const focusOn = (node: () => unknown, tries = 4) => {
    if (!list.reader) return;
    setTimeout(() => {
      const target = node();
      // A row far down the list is drawn only once the list has scrolled there.
      if (!target && tries > 1) return focusOn(node, tries - 1);
      const handle = target ? findNodeHandle(target as never) : null;
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }, 150);
  };
  const wasListed = useRef<ReadonlySet<string>>(new Set());
  const lineVisible = visible && !filterOpen && !testing && !keyboardUp;
  const undoNow = () => {
    wasListed.current = new Set(list.shown.map((i) => i.id));
    onUndo?.();
    focusOn(() => [...rowNodes.current].find(([id]) => !wasListed.current.has(id))?.[1] ?? lineNode.current);
  };
  const clearAll = () => {
    list.noteTouch();
    onClear();
    focusOn(() => undoNode.current);
  };
  const stopSelecting = () => {
    setPicked(null);
    focusOn(() => selectNode.current);
  };

  // ---- select mode ----
  const pickedShown = picked ? list.shown.filter((i) => picked.has(i.id)) : [];
  // Ticked files that a filter hides are downloaded too, and the line says how many.
  const shownIds = picked ? new Set(list.shown.map((i) => i.id)) : null;
  const pickedHidden = picked ? list.items.filter((i) => picked.has(i.id) && !shownIds?.has(i.id)) : [];
  const pickedItems = [...pickedShown, ...pickedHidden];
  const everything = picked !== null && allSelected(picked, list.shown, list.skip);

  // The button says it itself for a moment: a notice would sit behind this sheet.
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);
  const copyLinks = async (files: readonly FoundItem[]) => {
    let ok = true;
    try {
      ok = (await Clipboard.setStringAsync(files.map((i) => i.url).join('\n'))) !== false;
    } catch {
      ok = false;
    }
    haptic(ok ? 'done' : 'fail');
    setCopied(ok ? foundTray.copied : foundTray.copyFailed);
    AccessibilityInfo.announceForAccessibility(ok ? foundTray.linksCopied(files.length) : foundTray.copyFailed);
  };
  const removeTicked = () => {
    onRemoveMany(pickedItems);
    setPicked(null);
    focusOn(() => undoNode.current);
  };
  // What Select all left out, once it has nothing more to take.
  const left = picked && everything ? leftOut(list.shown, picked, list.whyLeft) : null;
  const [whyOpen, setWhyOpen] = useState(false);
  useEffect(() => {
    if (!left?.total) setWhyOpen(false);
  }, [left?.total]);

  // ---- rows: the handlers never change, so a row is drawn again only when it shows something new ----
  const act = {
    press: (item: FoundItem) => {
      if (picked) {
        if (!canSelect(item)) return;
        setPicked(toggleSelected(picked, item.id));
        return;
      }
      const dl = transfers.get(item.id);
      if (item.stream) onPickStream(item);
      else if (dl && onOpenTransfer) onOpenTransfer(dl);
      else onPick(item);
    },
    hold: (item: FoundItem) => {
      if (!picked && canSelect(item)) setPicked(new Set([item.id]));
    },
    remove: (item: FoundItem) => {
      const at = list.shown.indexOf(item);
      const next = list.shown[at + 1] ?? list.shown[at - 1];
      onRemove(item);
      focusOn(() => (next ? rowNodes.current.get(next.id) : undoNode.current));
    },
  };
  const latest = useRef(act);
  latest.current = act;
  const onRowPress = useCallback((item: FoundItem) => latest.current.press(item), []);
  const onRowHold = useCallback((item: FoundItem) => latest.current.hold(item), []);
  const onRowRemove = useCallback((item: FoundItem) => latest.current.remove(item), []);

  // ---- what the sheet says ----
  const filtered = isFiltered(filters);
  const shownCount = list.shown.length;
  const total = list.base.length;
  const smallShown = list.smallListed.size;
  // The search box takes the place of the title and its count. A page that goes on adding files the search does not match
  // changes only the total, which is not worth saying again.
  const totalNow = useRef(total);
  totalNow.current = total;
  useEffect(() => {
    if (!visible || !searching || !filters.query || !list.reader) return;
    const t = setTimeout(() => AccessibilityInfo.announceForAccessibility(foundTray.countOf(shownCount, totalNow.current)), SEARCH_SAID_MS);
    return () => clearTimeout(t);
  }, [visible, searching, filters.query, list.reader, shownCount]);
  const subtitle = !some || testing ? undefined
    : selecting ? selectedText(pickedItems, pickedHidden.length, list.sizeOf)
    : list.checking ? foundTray.checkingSizes(shownCount, total)
    : filtered ? foundTray.countOf(shownCount, total)
    : smallShown > 0 ? foundTray.countWithSmall(list.listed, smallShown)
    : list.items.length >= MAX_FOUND ? foundTray.countFull(list.listed, MAX_FOUND)
    : foundTray.count(list.listed);

  const smallLink = list.hiding && smallShown === 0
    ? list.smallHidden > 0 ? { label: foundTray.showSmall(list.smallHidden), onPress: () => setShowSmall(true) } : null
    // Small files that turned out small while listed leave with a fresh sort; shown ones go back to being hidden.
    : smallShown > 0 ? { label: foundTray.hideShownSmall(smallShown), onPress: () => (list.hiding ? list.sortNow() : setShowSmall(false)) } : null;
  // One message at a time, Undo first. It is read out once and its time starts when it can be seen. Work that is still
  // going on can take minutes, so it gives way to everything else, what Scan again found too.
  const message = note && !note.busy ? note : said ?? (scanning ? null : note);
  const endMessage = useCallback((m: TrayNote) => {
    setSaid((s) => (s === m ? null : s));
    onNoteEnd(m);
  }, [onNoteEnd]);
  const told = useRef(new WeakSet<TrayNote>());
  const inView = lineVisible && !selecting && !undo ? message : null;
  useEffect(() => {
    if (!inView) return;
    if (!told.current.has(inView)) AccessibilityInfo.announceForAccessibility([inView.message, inView.actionLabel].filter(Boolean).join(' '));
    told.current.add(inView);
    onNoteSeen?.(inView);
    if (inView.busy) return;
    const t = setTimeout(() => endMessage(inView), batchUndoWindowMs());
    return () => clearTimeout(t);
  }, [inView, endMessage, onNoteSeen]);
  const noticeFocusOpen = useRef(false);
  noticeFocusOpen.current = lineVisible;
  const focusAfterNotice = () => {
    const target = closeNode.current;
    if (target) focusOn(() => noticeFocusOpen.current && closeNode.current === target ? target : null, 1);
  };
  const dismissMessage = (m: TrayNote) => {
    setSaid((s) => s === m ? null : s);
    (onNoteDismiss ?? onNoteEnd)(m);
  };
  const resetFilters = () => updateFilesView(tab, { filters: NO_FILTERS, searching: false });
  const usualEnd = list.unseen.size > 0 ? { label: foundTray.showNew(list.unseen.size), onPress: showNew }
    : list.stale ? { label: foundTray.sortAgain, onPress: list.sortNow }
    : filterCount(filters) > 0 || filters.types.size > 0 ? { label: foundTray.reset, spoken: foundTray.resetFilters, onPress: resetFilters }
    : smallLink;
  const line: FoundLineProps | null = selecting
    ? {
        start: everything
          ? { label: foundTray.selectNone, onPress: () => setPicked(new Set()) }
          : { label: foundTray.selectAll, onPress: () => setPicked(selectMore(list.shown, picked ?? new Set(), list.skip)) },
        end: pickedItems.length > 0
          ? { label: copied ?? (pickedItems.length === 1 ? foundTray.copyLink : foundTray.copyLinks), spoken: copied ?? (pickedItems.length === 1 ? foundTray.copyLink : foundTray.copyLinksSpoken(pickedItems.length)), onPress: () => void copyLinks(pickedItems) }
          : null,
        more: pickedItems.length > 0 ? { label: foundTray.removeTicked, spoken: foundTray.removeTickedSpoken(pickedItems.length), onPress: removeTicked } : null,
      }
    : undo
      ? {
          text: undo.message,
          live: true,
          end: { label: foundTray.undo, onPress: undoNow, nodeRef: undoNode },
          dismiss: lineVisible && onUndoDismiss ? {
            identity: undo,
            onDismiss: () => onUndoDismiss(undo),
            onAccessibilityDismiss: () => { onUndoDismiss(undo); focusAfterNotice(); },
          } : undefined,
        }
      : message
        ? {
            text: message.message,
            whole: true,
            dismiss: inView && !inView.busy ? {
              identity: inView,
              onDismiss: () => dismissMessage(inView),
              onAccessibilityDismiss: () => { dismissMessage(inView); focusAfterNotice(); },
            } : undefined,
            end: message === said && found > 0 && !said.cleared ? { label: foundTray.show, onPress: showNew }
              : message.actionLabel ? { label: message.actionLabel, onPress: () => onNoteAction(message) }
              : message.busy && some ? usualEnd : null,
          }
      : some && scanning
        ? { text: foundTray.looking }
      : some
        ? {
            text: orderText(list.sort, filters),
            // One file has nothing to sort: the words only hold the place.
            onText: !many ? undefined : { label: foundTray.sortAndFilter, spoken: `${orderText(list.sort, filters)}. ${foundTray.sortAndFilter}`, onPress: openFilters, nodeRef: lineNode },
            end: usualEnd,
          }
        : null;

  // ---- little room: the count or hint, the chips and the line scroll with the rows ----
  const [tight, setTight] = useState(false);
  // "Add to queue" on a row of its own, or as an icon in the header so the list loses no row.
  const [roomy, setRoomy] = useState(true);
  const queueRow = roomy && !tight;
  const room = useRef({ body: 0, top: 0 });
  const measure = (part: Partial<typeof room.current>) => {
    Object.assign(room.current, part);
    const { body, top: above } = room.current;
    if (body > 0 && above > 0) {
      setTight((was) => tooTight({ body, top: above, height, fontScale }, was));
      setRoomy(queueFits({ body, top: above, fontScale }, queueRow && selecting));
    }
  };
  const hint = tight && !searching ? (selecting && pickedItems.length === 0 ? foundTray.tapShort : subtitle) : undefined;
  const top = (
    <View style={styles.top}>
      {hint ? (
        <View style={[styles.hintRow, { minHeight: Math.ceil(HINT_LINE_DP * fontScale) }]}>
          <Text style={styles.hint} numberOfLines={1} adjustsFontSizeToFit>{hint}</Text>
        </View>
      ) : null}
      <View style={styles.above} onLayout={(e) => measure({ top: e.nativeEvent.layout.height })}>
        {some ? <FoundChips types={list.types} counts={list.counts} all={list.all} chosen={filters.types} onChange={setTypes} /> : null}
        {line && !keyboardUp ? <FoundLine {...line} covered={!lineVisible} /> : null}
      </View>
      {/* Not measured with the part above: opening the reasons must not move the buttons. */}
      {left && left.total > 0 && !keyboardUp ? (
        <View>
          <PressableScale onPress={() => setWhyOpen((o) => !o)} haptic="select" accessibilityRole="button" accessibilityState={{ expanded: whyOpen }} accessibilityLabel={foundTray.leftOut(left.total)} style={styles.leftOut}>
            <Text style={styles.leftOutText}>{whyOpen ? foundTray.leftOutOpen(left.total) : foundTray.leftOut(left.total)}</Text>
          </PressableScale>
          {whyOpen ? (
            // With little room everything here scrolls with the rows already.
            <ScrollView style={[styles.reasonsBox, tight ? null : { maxHeight: reasonsRoom({ ...room.current, fontScale }) }]} scrollEnabled={!tight}>
              <View accessibilityLiveRegion="polite" style={styles.reasons}>
                {left.reasons.map((r) => <Text key={r.why} style={styles.missing}>{foundTray.leftWhy[r.why](r.n)}</Text>)}
              </View>
            </ScrollView>
          ) : null}
        </View>
      ) : null}
    </View>
  );
  const queueTicked = () => onQueueSelected(pickedItems, list.nameOf);
  const selectable = many ? list.base.filter(canSelect).length : 0;
  const footer = !many || testing || keyboardUp ? undefined : (
    <View style={styles.footer}>
      {selecting && queueRow ? <Button label={queueCopy.addToQueue} variant="secondary" fullWidth disabled={pickedItems.length === 0} onPress={queueTicked} /> : null}
      {selecting ? (
        <ButtonPair hug>
          <Button label={foundTray.downloadN(pickedItems.length)} variant="primary" fullWidth disabled={pickedItems.length === 0} onPress={() => onDownloadSelected(pickedItems)} />
          <Button label={foundTray.cancelSelect} variant="secondary" fullWidth onPress={stopSelecting} />
        </ButtonPair>
      ) : (
        <ButtonPair hug>
          {selectable > 1 ? <Button label={foundTray.select} variant="secondary" fullWidth accessibilityLabel={foundTray.selectLabel} buttonRef={selectNode} disabled={!list.shown.some(canSelect)} onPress={() => setPicked(new Set())} /> : null}
          <Button label={foundTray.clearAll} variant="ghostDanger" fullWidth accessibilityLabel={foundTray.clearAllLabel(list.items.length)} onPress={clearAll} />
        </ButtonPair>
      )}
    </View>
  );

  const videoHelp = useMemo(() => {
    if (!visible || !mediaDiagnostics || scanning || looking || picked || testing || filterOpen) return undefined;
    const isVideo = (item: FoundItem) => item.kind === 'video' || !!item.stream;
    if (list.shown.some(isVideo)) return undefined;
    let detail: string = mediaHelp.none;
    for (const item of list.items) {
      if (item.private || item.session) return undefined;
      if (isVideo(item)) detail = mediaHelp.hidden;
    }
    return <MediaDetails label={mediaHelp.missing} detail={detail} />;
  }, [visible, mediaDiagnostics, scanning, looking, picked, testing, filterOpen, list.shown, list.items]);

  const filtersOn = filterCount(filters);
  const formats = useMemo(() => [...new Set([...availableFormats(list.base, filters.types), ...filters.formats])], [list.base, filters.types, filters.formats]);
  const tray = (
      <Sheet
        visible={visible}
        onClose={close}
        onOpened={onOpened}
        onBack={() => {
          if (testing) setTesting(null);
          else if (searching) closeSearch();
          else if (selecting) stopSelecting();
          else return false;
          return true;
        }}
        title={selecting ? foundTray.selectTitle : foundTray.title}
        subtitle={tight ? undefined : subtitle}
        scroll={false}
        fixedHeight
        steadyHeader
        wideSubtitle
        tight={tight}
        footer={footer}
        titleSlot={
          searching && !testing ? (
            <View style={styles.searchRow}>
              <View style={styles.searchField}>
                <TextField
                  value={filters.query}
                  onChangeText={(query) => setFilters({ query })}
                  autoFocus={typeAtOnce.current}
                  leadingIcon="search"
                  clearable
                  clearLabel={foundTray.searchClear}
                  onSurface
                  placeholder={foundTray.searchPlaceholder}
                  accessibilityLabel={foundTray.searchLabel}
                  autoCorrect={false}
                  autoCapitalize="none"
                  returnKeyType="search"
                />
              </View>
              <IconButton icon="close" accessibilityLabel={foundTray.closeSearch} pressableRef={closeNode} onPress={closeSearch} />
            </View>
          ) : undefined
        }
        stackHeaderActions={narrow}
        headerActions={
          <View style={[styles.actions, narrow && styles.actionsStacked]}>
            {testing ? null : !selecting ? (
              <IconButton icon="retry" accessibilityLabel={foundTray.scanAgainLabel} onPress={scanAgain} disabled={scanning} />
            ) : !queueRow ? (
              <IconButton icon="queue" accessibilityLabel={queueCopy.addToQueue} disabled={pickedItems.length === 0} onPress={queueTicked} />
            ) : null}
            {many && !testing ? (
              <>
                <IconButton icon="search" accessibilityLabel={foundTray.searchButton} pressableRef={searchNode} onPress={openSearch} />
                <IconButton icon="filter" accessibilityLabel={foundTray.filtersOn(filtersOn)} badge={filtersOn} selected={filtersOn > 0} onPress={openFilters} />
              </>
            ) : null}
            <IconButton icon="close" accessibilityLabel={foundTray.close} pressableRef={closeNode} onPress={close} />
          </View>
        }
      >
        {testing ? (
          <ConnectionTestPanel item={testing} userAgent={userAgent} onBack={() => setTesting(null)} />
        ) : !some ? (
          <>
            {undo || message ? top : null}
            {looking ? (
              <View style={styles.looking} accessibilityLiveRegion="polite">
                <Text style={styles.missing}>{foundTray.looking}</Text>
                <LoadingDots color={colors.textMuted} />
              </View>
            ) : (
              <ScrollView style={styles.none}>
                <EmptyBlock icon="file" title={empty.browser.noFiles.title} body={empty.browser.noFiles.body} primary={{ label: foundTray.scanAgain, onPress: scanAgain }} />
                {videoHelp}
              </ScrollView>
            )}
          </>
        ) : (
          <View style={styles.body} onTouchStart={list.noteTouch} onLayout={(e) => measure({ body: e.nativeEvent.layout.height })}>
            {tight ? null : top}
            {shownCount > 0 ? (
              <FoundRows
                shown={list.shown}
                nameOf={list.nameOf}
                transfers={transfers}
                playingIds={playingIds}
                refused={refused}
                picked={picked}
                userAgent={userAgent}
                smallIds={list.smallListed}
                outsideIds={list.outside}
                newIds={list.newIds}
                tinted={newRow?.ids ?? null}
                tint={tint}
                firstVisible={firstVisible}
                goTo={newRow ?? filesReturnTarget(filterAnchor, list.settled)}
                sorted={list.settled}
                header={tight ? top : undefined}
                footer={videoHelp}
                onTouch={list.noteTouch}
                onPress={onRowPress}
                onLongPress={onRowHold}
                onRemove={onRowRemove}
                onTest={testOn ? setTesting : undefined}
                onNode={onNode}
              />
            ) : (
              <ScrollView style={styles.none} keyboardShouldPersistTaps="handled">
                {tight ? top : null}
                {list.hiddenNamed > 0 ? (
                  <EmptyBlock
                    icon="file"
                    title={foundTray.noMatch}
                    body={noMatchText(filters, list.hiddenNamed)}
                    primary={{ label: foundTray.showHidden(list.hiddenNamed), onPress: () => updateFilesView(tab, { filters: { ...NO_FILTERS, query: filters.query }, showSmall: true }) }}
                  />
                ) : filtered ? (
                  <EmptyBlock icon="file" title={foundTray.noMatch} body={noMatchText(filters)} primary={{ label: foundTray.resetFilters, onPress: resetFilters }} />
                ) : (
                  <EmptyBlock icon="file" title={foundTray.noMatch} body={foundTray.onlySmall(list.smallHidden)} primary={{ label: foundTray.showSmall(list.smallHidden), onPress: () => setShowSmall(true) }} />
                )}
                {videoHelp}
              </ScrollView>
            )}
          </View>
        )}
      </Sheet>
  );
  return (
    <>
      {visible ? <TransferMatches
        items={list.items}
        onChange={(matches, opened) => {
          // The opening list was just sorted by these: a second sort would only hold back its first frame.
          if (sameMatches(matches, transfers)) return;
          setTransfers(matches);
          if (opened) list.sortNow();
        }}
      /> : null}
      <FoundFilterSheet
        tray={tray}
        visible={visible && filterOpen}
        onClose={() => setFilterOpen(false)}
        sort={list.sort}
        onSort={(filesSort) => updateBrowserPrefs({ filesSort })}
        filters={filters}
        onFilters={setFilters}
        formats={formats}
        hideSmall={prefs.hideSmallFiles}
        onHideSmall={(hideSmallFiles) => {
          updateBrowserPrefs({ hideSmallFiles });
          setShowSmall(false);
        }}
        allImages={allImages}
        onAllImages={onAllImages}
        shownCount={shownCount}
        totalCount={total}
      />
    </>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    body: { flexGrow: 1, flexShrink: 1 },
    top: { flexShrink: 0, gap: spacing.xs, paddingBottom: spacing.xs },
    above: { gap: spacing.xs },
    hintRow: { justifyContent: 'center', marginBottom: spacing.xs },
    hint: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    none: { flexGrow: 1, flexShrink: 1 },
    actions: { flexDirection: 'row' },
    actionsStacked: { flexWrap: 'wrap', justifyContent: 'flex-end' },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    searchField: { flex: 1, minWidth: 0 },
    looking: { minHeight: 160, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
    missing: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    leftOut: { minHeight: touch.min, justifyContent: 'center' },
    leftOutText: { ...type.mono, fontSize: type.size.sm, color: c.accentText },
    reasonsBox: { flexGrow: 0, flexShrink: 1 },
    reasons: { gap: spacing.xs, paddingBottom: spacing.xs },
    // The sheet's side padding is given back, so the line above the buttons runs from edge to edge.
    footer: { gap: spacing.sm, marginHorizontal: -spacing.xl, marginTop: -spacing.md, paddingHorizontal: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border },
  }));
