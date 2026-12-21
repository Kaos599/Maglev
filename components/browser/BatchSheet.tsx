import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { sanitizeFileName, type FoundItem } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineState } from '../../context/EngineContext';
import { useSettings } from '../../context/SettingsContext';
import { ThemeColors, spacing, touch, type } from '../../constants/theme';
import { formatBytes } from '../../constants/format';
import { banners, foundTray, mobileDataLine, queueCopy, sortByTypeCopy } from '../../constants/copy';
import { useDownloadAdmission } from '../../utils/useDownloadAdmission';
import { useBrowserPrefs } from '../../utils/prefs/browser';
import { NoSpaceBanner } from '../add/NoSpaceBanner';
import { friendlySavePath, rootFolderLeaf } from '../../utils/sortDestination';
import { PixelIcon } from '../PixelIcon';
import { Banner, Button, ButtonPair, PressableScale, TextField } from '../ui';
import { FloatingSheet, NoteRow, afterSheetCloses } from './FloatingSheet';
import { batchTotals, defaultBatchName, resolveBatchName } from './foundBatch';
import { isInstaller } from './foundFilter';
import { knownSizeOf } from './useFoundSize';

/**
 * The confirm step for several files. One free-space check covers the summed known sizes. Sizes that are not
 * known are counted and named, never guessed. Each file can be renamed inline, then goes through the single-download path.
 */
export function BatchSheet({
  items,
  page,
  onClose,
  onStart,
}: {
  items: FoundItem[] | null;
  page?: { url?: string; title?: string } | null;
  onClose: () => void;
  onStart: (items: FoundItem[], queued: boolean, names: Record<string, string>) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { onMeteredNetwork, defaultStoragePath, storageStatus } = useEngineState();
  const { settings } = useSettings();
  const [browserPrefs] = useBrowserPrefs();
  const rootLeaf = rootFolderLeaf(friendlySavePath(settings.downloadFolder?.displayName ?? storageStatus?.path ?? defaultStoragePath));
  const last = useRef<FoundItem[]>([]);
  if (items) last.current = items;
  const list = items ?? last.current;
  // Set synchronously on Start or Add to queue so a second tap in the same frame cannot start the batch twice; a reopened sheet starts fresh.
  const startedRef = useRef(false);
  const [customNames, setCustomNames] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => {
    if (items) {
      startedRef.current = false;
      setCustomNames({});
    }
    setEditingId(null);
  }, [items]);
  const defaults = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of list) {
      map[item.id] = defaultBatchName(item, page, browserPrefs.nameFilesAfterPage, sanitizeFileName);
    }
    return map;
  }, [list, page, browserPrefs.nameFilesAfterPage]);
  // `queued` adds every file paused: they wait on Transfers under Not started.
  const start = (queued: boolean) => {
    if (startedRef.current) return;
    startedRef.current = true;
    const finalNames: Record<string, string> = {};
    for (const item of list) {
      const raw = customNames[item.id]?.trim();
      if (!raw) continue;
      const defaultName = defaults[item.id] ?? item.name;
      const resolved = resolveBatchName(item, customNames, defaultName, sanitizeFileName);
      if (resolved && resolved !== defaultName) finalNames[item.id] = resolved;
    }
    try {
      onStart(list, queued, finalNames);
      onClose();
    } catch (e) {
      // A throw from the caller must not leave the buttons dead.
      startedRef.current = false;
      throw e;
    }
  };
  const totals = useMemo(() => batchTotals(list, knownSizeOf), [list]);
  const space = useDownloadAdmission(totals.knownBytes, items != null);
  const { doesntFit } = space;
  const installers = list.some((i) => isInstaller(i));
  const mobileNote = mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, totals.unknownCount > 0 ? null : totals.knownBytes);

  return (
    <FloatingSheet visible={items != null} onClose={onClose} title={foundTray.batchTitle(list.length)}>
      <View style={styles.body}>
        <Text style={styles.meta}>{totals.knownCount > 0 ? foundTray.batchKnown(formatBytes(totals.knownBytes)) : 'Size unknown'}</Text>
        {list.length > 0 ? (
          <ScrollView
            style={[styles.list, list.length > 4 && styles.listBounded]}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={list.length > 4}
          >
            {list.map((item, idx) => {
              const defaultName = defaults[item.id] ?? item.name;
              const rawCustom = customNames[item.id];
              const shownName = resolveBatchName(item, customNames, defaultName, sanitizeFileName) ?? defaultName;
              const size = knownSizeOf(item);
              const editing = editingId === item.id;
              return (
                <View key={item.id} style={[styles.row, idx > 0 && styles.rowBorder]}>
                  {editing ? (
                    <>
                      <View style={styles.editField}>
                        <TextField
                          onSurface
                          value={rawCustom ?? defaultName}
                          onChangeText={(text) => setCustomNames((prev) => ({ ...prev, [item.id]: text }))}
                          mono
                          size="md"
                          autoFocus
                          returnKeyType="done"
                          onSubmitEditing={() => setEditingId(null)}
                          accessibilityLabel="File name"
                        />
                      </View>
                      <PressableScale
                        style={styles.iconBtn}
                        feedback="sink"
                        accessibilityRole="button"
                        accessibilityLabel="Done renaming"
                        onPress={() => setEditingId(null)}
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
                        accessibilityLabel={`Rename ${shownName}`}
                        onPress={() => setEditingId(item.id)}
                      >
                        <PixelIcon name="pencil" size={20} color={colors.textMuted} />
                      </PressableScale>
                    </>
                  )}
                </View>
              );
            })}
          </ScrollView>
        ) : null}
        {settings.storage.sortByType.enabled ? <NoteRow text={sortByTypeCopy.preview.batchSaveTo(rootLeaf)} /> : null}
        {totals.unknownCount > 0 && totals.knownCount > 0 ? <NoteRow text={foundTray.unknownSizes(totals.unknownCount)} /> : null}
        {mobileNote ? <NoteRow text={mobileNote} /> : null}
        {installers ? <Banner tone="warning" title={banners.browser.installer.title} body={banners.browser.installer.body} /> : null}
        <NoSpaceBanner admission={space} leave={(go) => { onClose(); afterSheetCloses(go); }} />
        <View style={styles.actions}>
          {/* Its own row: three buttons side by side would not fit at large text sizes. It downloads nothing, so a full phone still allows it. */}
          <Button label={queueCopy.addToQueue} variant="secondary" fullWidth disabled={list.length === 0} onPress={() => start(true)} />
          <ButtonPair>
            <Button label="Start" fullWidth disabled={doesntFit || list.length === 0} onPress={() => start(false)} />
            <Button label="Cancel" variant="ghost" fullWidth onPress={onClose} />
          </ButtonPair>
        </View>
      </View>
    </FloatingSheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.sm },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    list: { marginTop: spacing.xs },
    listBounded: { maxHeight: 260 },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs, minHeight: touch.min },
    rowBorder: { borderTopWidth: 1, borderTopColor: c.border },
    rowText: { flex: 1, minWidth: 0, gap: 2 },
    fileName: { ...type.mono, fontSize: type.size.sm, color: c.text },
    fileSize: { ...type.mono, fontSize: type.size.xs, color: c.textMuted },
    editField: { flex: 1, minWidth: 0 },
    iconBtn: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    actions: { marginTop: spacing.md, gap: spacing.sm },
  });
