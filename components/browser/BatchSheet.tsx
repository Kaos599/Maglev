import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, FlatList, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { sanitizeFileName, type FoundItem } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions, useEngineState } from '../../context/EngineContext';
import { useSettings } from '../../context/SettingsContext';
import { ThemeColors, spacing, touch, type } from '../../constants/theme';
import { formatBytes } from '../../constants/format';
import { banners, foundTray, mobileDataLine, queueCopy, saveToCard } from '../../constants/copy';
import { CARD_TOO_BIG_TITLE } from '../../utils/downloadCopy';
import { noticeLine } from '../../utils/addErrorNotice';
import { saveOptions } from '../../utils/saveChoice';
import { SaveToCard, blockedFolderName } from '../add/SaveToCard';
import { useSaveTo } from '../add/useSaveTo';
import { useDownloadAdmission } from '../../utils/useDownloadAdmission';
import { useBrowserPrefs } from '../../utils/prefs/browser';
import { NoSpaceBanner } from '../add/NoSpaceBanner';
import { PixelIcon } from '../PixelIcon';
import { Banner, Button, ButtonPair, PressableScale, TextField, useNarrowText } from '../ui';
import { MIN_PINNED_HEIGHT } from '../ui/Screen';
import { FloatingSheet, NoteRow, afterSheetCloses } from './FloatingSheet';
import { CHECK_LIMIT_MS, askServer, batchGate, batchTotals, filesToAsk, namesToSend, pinnedReason, savedBatchName, type ServerFile } from './foundBatch';
import { downloadHeaders } from './FoundDownload';
import { isInstaller, warnsInstaller } from './foundFilter';
import { returnFocusTo } from '../../utils/lastPressed';
import { knownSizeOf } from './useFoundSize';
import { browserCopy as bc } from '../../constants/browserCopy';

/** With more files than this the sheet says that they don't all start together. */
const BIG_BATCH = 25;

/**
 * The confirm step for several files. One free-space check covers the summed known sizes. Sizes that are not
 * known are counted and named, never guessed. Each file can be renamed inline, then goes through the single-download path.
 */
export function BatchSheet({
  items,
  page,
  onClose,
  onStart,
  names,
}: {
  items: FoundItem[] | null;
  page?: { url?: string; title?: string; userAgent?: string } | null;
  onClose: () => void;
  /** `accepted` remembers the chosen folder: call it once an add worked. */
  onStart: (items: FoundItem[], queued: boolean, names: Record<string, string>, to: ReturnType<typeof saveOptions>, accepted: () => void) => void;
  /** Names typed before, when the sheet opens again for a Retry. */
  names?: Record<string, string>;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { onMeteredNetwork } = useEngineState();
  const { settings } = useSettings();
  const [browserPrefs] = useBrowserPrefs();
  // Where the whole batch goes. A pick is for this batch only.
  const save = useSaveTo({ batch: true });
  const saveRef = useRef(save);
  saveRef.current = save;
  const last = useRef<FoundItem[]>([]);
  if (items) last.current = items;
  const list = items ?? last.current;
  // Set synchronously on Start or Add to queue so a second tap in the same frame cannot start the batch twice; a reopened sheet starts fresh.
  const startedRef = useRef(false);
  const [customNames, setCustomNames] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const { height } = useWindowDimensions();
  const narrow = useNarrowText();
  const pinActions = editingId === null && !narrow && height >= MIN_PINNED_HEIGHT;
  const rows = useRef<FlatList<FoundItem>>(null);
  const editingIndex = editingId === null ? -1 : list.findIndex((item) => item.id === editingId);
  // The edited row is mounted, since editing starts from its own button. Recenter it when the IME resizes the list.
  const centerEditor = () => {
    if (editingIndex >= 0) rows.current?.scrollToIndex({ index: editingIndex, viewPosition: 0.5, animated: false });
  };

  // The field and its Done button leave the row, so a screen reader goes on from the row's rename button.
  const renameNodes = useRef(new Map<string, unknown>());
  const doneRenaming = (id: string) => {
    setEditingId(null);
    returnFocusTo({ get current() { return renameNodes.current.get(id) ?? null; } });
  };
  const [server, setServer] = useState<Record<string, ServerFile | null>>({});
  const open = useRef(false);
  const [waitedMs, setWaitedMs] = useState(0);
  const { probeUrl } = useEngineActions();
  useEffect(() => {
    setEditingId(null);
    if (!items) return;
    startedRef.current = false;
    saveRef.current.select(null);
    setCustomNames(names ?? {});
    setServer({});
    setWaitedMs(0);
    const limit = setTimeout(() => setWaitedMs(CHECK_LIMIT_MS), CHECK_LIMIT_MS);
    // The queue names each file from what the server says, so the rows ask the same question, a few at a time.
    let live = true;
    let came: Record<string, ServerFile | null> = {};
    let draw: ReturnType<typeof setTimeout> | undefined;
    open.current = true;
    void askServer(
      filesToAsk(items),
      (item) => downloadHeaders({ url: item.url, pageUrl: item.pageUrl || page?.url || '', referer: item.referer, noReferer: item.noReferer, isPrivate: item.private === true, session: item.session, userAgent: item.userAgent || page?.userAgent || '' }),
      probeUrl,
      () => live && open.current,
      (id, file) => {
        // Answers that come close together are drawn once.
        came[id] = file;
        draw ??= setTimeout(() => {
          draw = undefined;
          const batch = came;
          came = {};
          setServer((prev) => ({ ...prev, ...batch }));
        }, 100);
      },
    );
    return () => {
      live = false;
      clearTimeout(limit);
      clearTimeout(draw);
    };
    // The page is read once, when the sheet opens: it must not ask again each time the page reports something new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, probeUrl]);
  const shown = (item: FoundItem, names: Record<string, string> = customNames) =>
    savedBatchName(item, server[item.id], names, page, browserPrefs.nameFilesAfterPage, sanitizeFileName);
  // `queued` adds every file paused: they wait on Transfers under Not started.
  const start = (queued: boolean) => {
    if (startedRef.current) return;
    startedRef.current = true;
    open.current = false;
    // Each row is sent as it reads on screen.
    const finalNames = namesToSend(list, customNames, (item) => shown(item));
    try {
      onClose();
      onStart(list, queued, finalNames, saveOptions(save.target), save.remember);
    } catch (e) {
      // A throw from the caller must not leave the buttons dead.
      startedRef.current = false;
      throw e;
    }
  };
  const totals = useMemo(() => batchTotals(list, knownSizeOf), [list]);
  // The FAT32 card limit is per file: the biggest known one, not the batch's total.
  const largestFile = useMemo(() => list.reduce<number | null>((m, i) => {
    const s = knownSizeOf(i);
    return typeof s === 'number' && (m === null || s > m) ? s : m;
  }, null), [list]);
  const space = useDownloadAdmission(totals.knownBytes, items != null, { largestFile, folder: save.target.folder });
  const { doesntFit } = space;
  // Only the server may know that a file of unknown type is an installer, so Start waits a short while for those.
  // A typed name doesn't say what the file is, so the row's own name is judged.
  const gate = batchGate(list, (i) => shown(i, {}), server, waitedMs);
  const wasHeld = useRef(false);
  useEffect(() => {
    if (items && wasHeld.current && !gate.held && !doesntFit && !save.blocked) AccessibilityInfo.announceForAccessibility(foundTray.startReady);
    wasHeld.current = !!items && gate.held;
  }, [items, gate.held, doesntFit, save.blocked]);
  const installers = list.some((i) => warnsInstaller(isInstaller(i) || isInstaller({ ext: null, name: '', mime: server[i.id]?.contentType }), [server[i.id]?.name, shown(i)]));
  const mobileNote = mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, totals.unknownCount > 0 ? null : totals.knownBytes);

  const pinned = pinnedReason({ blocked: save.blocked, doesntFit, held: gate.held, installers, unchecked: gate.unchecked, mobile: !!mobileNote });
  // The banners with buttons (Pick again, Free up space) stay in the list; here they are named in one line.
  const pinnedText =
    pinned === 'folder' ? saveToCard.missingTitle(blockedFolderName(save))
    : pinned === 'space' ? (space.tooBigForCard ? CARD_TOO_BIG_TITLE : banners.addDownload.notEnoughSpace.title)
    : pinned === 'checking' ? foundTray.checking
    : pinned === 'installer' ? noticeLine(banners.browser.installer.title, banners.browser.installer.body)
    : pinned === 'unchecked' ? foundTray.unchecked(gate.unchecked)
    : pinned === 'mobile' ? mobileNote
    : null;

  const renderRow = ({ item, index }: { item: FoundItem; index: number }) => {
    const rawCustom = customNames[item.id];
    const shownName = shown(item);
    const size = knownSizeOf(item);
    const editing = editingId === item.id;
    return (
      <View style={[styles.row, index > 0 && styles.rowBorder]}>
        {editing ? (
          <>
            <View style={styles.editField}>
              <TextField
                onSurface
                value={rawCustom ?? shown(item, {})}
                onChangeText={(text) => setCustomNames((prev) => ({ ...prev, [item.id]: text }))}
                mono
                size="md"
                autoFocus
                onFocus={centerEditor}
                returnKeyType="done"
                onSubmitEditing={() => doneRenaming(item.id)}
                accessibilityLabel={foundTray.nameField(item.name)}
              />
            </View>
            <PressableScale
              style={styles.iconBtn}
              feedback="sink"
              accessibilityRole="button"
              accessibilityLabel={foundTray.doneRenaming}
              onPress={() => doneRenaming(item.id)}
            >
              <PixelIcon name="check" size={20} color={colors.accentText} />
            </PressableScale>
          </>
        ) : (
          <>
            <View style={styles.rowText}>
              <Text style={styles.fileName} numberOfLines={2}>{shownName}</Text>
              {size != null ? <Text style={styles.fileSize}>{formatBytes(size)}</Text> : null}
            </View>
            <PressableScale
              style={styles.iconBtn}
              feedback="sink"
              accessibilityRole="button"
              pressableRef={(node: unknown) => {
                if (node) renameNodes.current.set(item.id, node);
                else renameNodes.current.delete(item.id);
              }}
              accessibilityLabel={foundTray.renameFile(shownName)}
              onPress={() => setEditingId(item.id)}
            >
              <PixelIcon name="pencil" size={20} color={colors.textMuted} />
            </PressableScale>
          </>
        )}
      </View>
    );
  };

  const actions = (
    <View style={styles.actions}>
      {pinnedText ? <NoteRow warn={pinned === 'folder' || pinned === 'space' || pinned === 'installer'} text={pinnedText} /> : null}
      {/* Its own row: three buttons side by side would not fit at large text sizes. It downloads nothing, so a full phone still allows it. */}
      <Button label={queueCopy.addToQueue} variant="secondary" fullWidth disabled={list.length === 0 || gate.held || save.blocked} onPress={() => start(true)} />
      <ButtonPair>
        <Button label={bc.batch.start} fullWidth disabled={doesntFit || list.length === 0 || gate.held || save.blocked} onPress={() => start(false)} />
        <Button label={bc.batch.cancel} variant="secondary" fullWidth onPress={onClose} />
      </ButtonPair>
    </View>
  );

  return (
    <FloatingSheet visible={items != null} onClose={onClose} title={foundTray.batchTitle(list.length)} footer={pinActions ? actions : undefined} scroll={false}>
      {/* Only the rows near the screen are drawn: a batch can have hundreds. */}
      <FlatList
        ref={rows}
        data={list}
        onLayout={centerEditor}
        onScrollToIndexFailed={({ averageItemLength, index }) => {
          rows.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
        }}
        renderItem={renderRow}
        keyExtractor={(i) => i.id}
        style={styles.list}
        initialNumToRender={8}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={styles.head}>
            <Text style={styles.meta}>{totals.knownCount > 0 ? foundTray.batchKnown(formatBytes(totals.knownBytes)) : bc.batch.sizeUnknown}</Text>
            {installers && pinned !== 'installer' ? <Banner tone="warning" title={banners.browser.installer.title} body={banners.browser.installer.body} /> : null}
          </View>
        }
        ListFooterComponent={
          <View style={styles.body}>
            <SaveToCard save={save} />
            {list.length > BIG_BATCH ? <NoteRow text={foundTray.batchPace} /> : null}
            {totals.unknownCount > 0 && totals.knownCount > 0 ? <NoteRow text={foundTray.unknownSizes(totals.unknownCount)} /> : null}
            {mobileNote && pinned !== 'mobile' ? <NoteRow text={mobileNote} /> : null}
            {gate.held && pinned !== 'checking' ? <NoteRow text={foundTray.checking} /> : null}
            {gate.unchecked > 0 && pinned !== 'unchecked' ? <NoteRow text={foundTray.unchecked(gate.unchecked)} /> : null}
            <NoSpaceBanner admission={space} leave={(go) => { onClose(); afterSheetCloses(go); }} />
            {pinActions ? null : actions}
          </View>
        }
      />
    </FloatingSheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.sm },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    head: { gap: spacing.sm, paddingBottom: spacing.xs },
    list: { flexGrow: 0, flexShrink: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs, minHeight: touch.min },
    rowBorder: { borderTopWidth: 1, borderTopColor: c.border },
    rowText: { flex: 1, minWidth: 0, gap: 2 },
    fileName: { ...type.mono, fontSize: type.size.sm, color: c.text },
    fileSize: { ...type.mono, fontSize: type.size.xs, color: c.textMuted },
    editField: { flex: 1, minWidth: 0 },
    iconBtn: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    actions: { gap: spacing.sm },
  });
