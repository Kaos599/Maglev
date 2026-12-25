import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Keyboard, ScrollView, StyleSheet, Text, View, findNodeHandle, useWindowDimensions } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import type { FoundItem } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { ThemeColors, spacing, type, touch } from '../../constants/theme';
import { haptic } from '../../constants/haptics';
import { empty, foundTray, notices } from '../../constants/copy';
import { updateBrowserPrefs, useBrowserPrefs } from '../../utils/prefs/browser';
import { getFilesView, subscribeFilesView, updateFilesView } from '../../utils/browser/tabData';
import { debugActionsOn } from '../../utils/debug/uiTrace';
import { PixelIcon } from '../PixelIcon';
import { Button, ButtonPair, EmptyBlock, IconButton, PressableScale, Sheet, TextField } from '../ui';
import { LoadingDots } from '../ui/Button';
import { ConnectionTestPanel } from './ConnectionTestPanel';
import { FoundChips, FoundLine, type FoundLineProps } from './FoundChips';
import { FoundFilterSheet } from './FoundFilterSheet';
import { FoundRows, TransferMatches } from './FoundRows';
import { allSelected, canSelect, toggleSelected } from './foundBatch';
import { tooTight } from './foundRoom';
import { NO_FILTERS, availableFormats, filterCount, isFiltered, keptFormats, noMatchText, orderText, selectMore, selectedText, type FileFilters, type FileType } from './foundList';
import { NONE_PLAYING } from './nowPlaying';
import { useFoundList } from './useFoundList';

/** "Looking for files" gives way to the empty list after this long. */
const LOOKING_MS = 3000;
/** The hint's line at the default text size. It keeps this height when longer words are drawn smaller, so the rows stay where they are. */
const HINT_LINE_DP = 17;

const NO_TRANSFERS: ReadonlyMap<string, string> = new Map();

export interface FoundTrayProps {
  visible: boolean;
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
  /** Empties the list. */
  onClear: () => void;
  /** Forgets the list and scans the page again. */
  onScanAgain: () => void;
  /** The picked rows go to the batch sheet. */
  onDownloadSelected: (items: FoundItem[]) => void;
  /** A row tagged "In Transfers" was tapped. */
  onOpenTransfer?: (downloadId: string) => void;
  /** Set for a few seconds after Remove or Clear all: the line under the chips offers Undo. */
  undo?: { message: string } | null;
  onUndo?: () => void;
  /** The user agent the page used. Sent with size requests, like a download. */
  userAgent?: string;
  /** Ids of the rows whose file plays on the page now. */
  playingIds?: ReadonlySet<string>;
}

function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardDidShow', () => setUp(true)), Keyboard.addListener('keyboardDidHide', () => setUp(false))];
    return () => subs.forEach((s) => s.remove());
  }, []);
  return up;
}

/** The files the page loaded or links to: search, filter and sort them, tap one to download it, or select several. */
export function FoundTray({ visible, tab, items, playingIds = NONE_PLAYING, refused, onClose, onPick, onPickStream, onRemove, onClear, onScanAgain, onDownloadSelected, undo = null, onUndo, onOpenTransfer, userAgent = '' }: FoundTrayProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useEngineActions();
  const { height, fontScale } = useWindowDimensions();
  const keyboardUp = useKeyboardUp();
  const [prefs] = useBrowserPrefs();
  const view = useSyncExternalStore(subscribeFilesView, () => getFilesView(tab), () => getFilesView(tab));
  const { filters, asked } = view;
  const [transfers, setTransfers] = useState(NO_TRANSFERS);
  const list = useFoundList({ visible, items, view, transfers, userAgent });
  const [filterOpen, setFilterOpen] = useState(false);
  // Pull request builds only: the row's connection test, shown in place of the list.
  const testOn = useMemo(() => debugActionsOn(), []);
  const [testing, setTesting] = useState<FoundItem | null>(null);
  // Another page, or Scan again: what was open over the old list closes.
  useEffect(() => {
    setFilterOpen(false);
    setTesting(null);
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
    setFilterOpen(true);
  };
  const close = () => {
    typeAtOnce.current = false;
    setFilterOpen(false);
    setTesting(null);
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
    setLooking(true);
  };

  // ---- screen reader focus: a control that goes away hands it to the next one that makes sense ----
  const rowNodes = useRef(new Map<string, unknown>());
  const undoNode = useRef<any>(null);
  const lineNode = useRef<any>(null);
  const selectNode = useRef<any>(null);
  const searchNode = useRef<any>(null);
  const onNode = useCallback((id: string, node: unknown) => {
    if (node) rowNodes.current.set(id, node);
    else rowNodes.current.delete(id);
  }, []);
  const focusOn = (node: () => unknown) => {
    if (!list.reader) return;
    setTimeout(() => {
      const target = node();
      const handle = target ? findNodeHandle(target as never) : null;
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }, 150);
  };
  const wasListed = useRef<ReadonlySet<string>>(new Set());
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

  const copyLinks = async (files: readonly FoundItem[]) => {
    try {
      await Clipboard.setStringAsync(files.map((i) => i.url).join('\n'));
      haptic('done');
      showNotice({ message: files.length === 1 ? notices.browser.linkCopied : foundTray.linksCopied(files.length) }, 2500);
    } catch {
      haptic('fail');
      showNotice({ message: notices.browser.linkCopyFailed });
    }
  };

  // ---- rows: the handlers never change, so a row is drawn again only when it shows something new ----
  const act = {
    press: (item: FoundItem) => {
      if (picked) {
        if (!canSelect(item)) return;
        const next = toggleSelected(picked, item.id);
        // At the most files at once a tick does nothing: the line above says why.
        if (next === picked) haptic('fail');
        else setPicked(next);
        return;
      }
      const dl = transfers.get(item.id);
      if (dl && onOpenTransfer) onOpenTransfer(dl);
      else if (item.stream) onPickStream(item);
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
  const subtitle = !some || testing ? undefined
    : selecting ? selectedText(pickedItems, pickedHidden.length, list.sizeOf)
    : list.checking ? foundTray.checkingSizes(shownCount, total)
    : filtered ? foundTray.countOf(shownCount, total)
    : smallShown > 0 ? foundTray.countWithSmall(list.listed, smallShown)
    : foundTray.count(list.listed);

  const smallLink = list.hiding && smallShown === 0
    ? list.smallHidden > 0 ? { label: foundTray.showSmall(list.smallHidden), onPress: () => setShowSmall(true) } : null
    // Small files that turned out small while listed leave with a fresh sort; shown ones go back to being hidden.
    : smallShown > 0 ? { label: foundTray.hideShownSmall(smallShown), onPress: () => (list.hiding ? list.sortNow() : setShowSmall(false)) } : null;
  const resetFilters = () => updateFilesView(tab, { filters: NO_FILTERS, searching: false });
  const line: FoundLineProps | null = selecting
    ? {
        start: everything
          ? { label: foundTray.selectNone, onPress: () => setPicked(new Set()) }
          : { label: foundTray.selectAll, onPress: () => setPicked(selectMore(list.shown, picked ?? new Set(), list.skip)) },
        end: pickedItems.length > 0
          ? { label: pickedItems.length === 1 ? foundTray.copyLink : foundTray.copyLinks(pickedItems.length), onPress: () => void copyLinks(pickedItems) }
          : null,
      }
    : undo
      ? { text: undo.message, live: true, end: { label: foundTray.undo, onPress: undoNow, nodeRef: undoNode } }
      : some
        ? {
            text: orderText(list.sort, filters),
            // One file has nothing to sort: the words only hold the place.
            onText: !many ? undefined : { label: foundTray.sortAndFilter, spoken: `${orderText(list.sort, filters)}. ${foundTray.sortAndFilter}`, onPress: openFilters, nodeRef: lineNode },
            end: list.stale ? { label: list.fresh > 0 ? foundTray.showNew(list.fresh) : foundTray.sortAgain, onPress: list.sortNow }
              : filterCount(filters) > 0 || filters.types.size > 0 ? { label: foundTray.reset, spoken: foundTray.resetFilters, onPress: resetFilters }
              : smallLink,
          }
        : null;

  // ---- little room: the count or hint, the chips and the line scroll with the rows ----
  const [tight, setTight] = useState(false);
  const room = useRef({ body: 0, top: 0 });
  const measure = (part: Partial<typeof room.current>) => {
    Object.assign(room.current, part);
    const { body, top: above } = room.current;
    if (body > 0 && above > 0) setTight((was) => tooTight({ body, top: above, height, fontScale }, was));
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
        {line && !keyboardUp ? <FoundLine {...line} /> : null}
      </View>
    </View>
  );
  const scanRow = selecting ? undefined : (
    <PressableScale onPress={scanAgain} haptic="select" accessibilityRole="button" accessibilityLabel={foundTray.scanAgainLabel} style={styles.scanAgain}>
      <Text style={styles.missing}>{foundTray.missing}</Text>
      <PixelIcon name="retry" size={20} color={colors.accentText} />
      <Text style={styles.scanAgainText}>{foundTray.scanAgain}</Text>
    </PressableScale>
  );
  const selectable = many ? list.base.filter(canSelect).length : 0;
  const footer = !many || testing || keyboardUp ? undefined : (
    <View style={styles.footer}>
      {selecting ? (
        <ButtonPair hug>
          <Button label={foundTray.downloadN(pickedItems.length)} variant="primary" fullWidth disabled={pickedItems.length === 0} onPress={() => onDownloadSelected(pickedItems)} />
          <Button label={foundTray.cancelSelect} variant="ghost" fullWidth onPress={stopSelecting} />
        </ButtonPair>
      ) : (
        <ButtonPair hug>
          {selectable > 1 ? <Button label={foundTray.select} variant="secondary" fullWidth accessibilityLabel={foundTray.selectLabel} buttonRef={selectNode} disabled={!list.shown.some(canSelect)} onPress={() => setPicked(new Set())} /> : null}
          <Button label={foundTray.clearAll} variant="ghostDanger" fullWidth accessibilityLabel={foundTray.clearAllLabel(list.items.length)} onPress={clearAll} />
        </ButtonPair>
      )}
    </View>
  );

  const filtersOn = filterCount(filters);
  return (
    <>
      <Sheet
        visible={visible}
        onClose={close}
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
              <IconButton icon="close" accessibilityLabel={foundTray.closeSearch} onPress={closeSearch} />
            </View>
          ) : undefined
        }
        headerActions={
          <View style={styles.actions}>
            {many && !testing ? (
              <>
                <IconButton icon="search" accessibilityLabel={foundTray.searchButton} pressableRef={searchNode} onPress={openSearch} />
                <IconButton icon="filter" accessibilityLabel={foundTray.filtersOn(filtersOn)} badge={filtersOn} selected={filtersOn > 0} onPress={openFilters} />
              </>
            ) : null}
            <IconButton icon="close" accessibilityLabel={foundTray.close} onPress={close} />
          </View>
        }
      >
        <TransferMatches
          items={list.items}
          onChange={(matches, opened) => {
            setTransfers(matches);
            if (opened) list.sortNow();
          }}
        />
        {testing ? (
          <ConnectionTestPanel item={testing} userAgent={userAgent} onBack={() => setTesting(null)} />
        ) : !some ? (
          <>
            {undo ? top : null}
            {looking ? (
              <View style={styles.looking} accessibilityLiveRegion="polite">
                <Text style={styles.missing}>{foundTray.looking}</Text>
                <LoadingDots color={colors.textMuted} />
              </View>
            ) : (
              <EmptyBlock icon="file" title={empty.browser.noFiles.title} body={empty.browser.noFiles.body} primary={{ label: foundTray.scanAgain, onPress: scanAgain }} />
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
                sorted={list.settled}
                header={tight ? top : undefined}
                footer={scanRow}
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
              </ScrollView>
            )}
          </View>
        )}
      </Sheet>
      <FoundFilterSheet
        visible={visible && filterOpen}
        onClose={() => setFilterOpen(false)}
        sort={list.sort}
        onSort={(filesSort) => updateBrowserPrefs({ filesSort })}
        filters={filters}
        onFilters={setFilters}
        formats={[...new Set([...availableFormats(list.base, filters.types), ...filters.formats])]}
        hideSmall={prefs.hideSmallFiles}
        onHideSmall={(hideSmallFiles) => {
          updateBrowserPrefs({ hideSmallFiles });
          setShowSmall(false);
        }}
        shownCount={shownCount}
        totalCount={total}
      />
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { flexGrow: 1, flexShrink: 1 },
    top: { flexShrink: 0, gap: spacing.xs, paddingBottom: spacing.xs },
    above: { gap: spacing.xs },
    hintRow: { justifyContent: 'center', marginBottom: spacing.xs },
    hint: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    none: { flexGrow: 1, flexShrink: 1 },
    actions: { flexDirection: 'row' },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    searchField: { flex: 1, minWidth: 0 },
    looking: { minHeight: 160, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
    // Wraps, so with large text or on a narrow phone the button drops to its own line.
    scanAgain: { minHeight: touch.min, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
    missing: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    scanAgainText: { ...type.mono, fontSize: type.size.md, color: c.accentText },
    // The sheet's side padding is given back, so the line above the buttons runs from edge to edge.
    footer: { marginHorizontal: -spacing.xl, marginTop: -spacing.md, paddingHorizontal: spacing.xl, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: c.border },
  });
