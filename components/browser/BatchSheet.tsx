import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { FoundItem } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineState } from '../../context/EngineContext';
import { useSettings } from '../../context/SettingsContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { formatBytes } from '../../constants/format';
import { banners, foundTray, mobileDataLine, queueCopy, saveToCard } from '../../constants/copy';
import { saveOptions } from '../../utils/saveChoice';
import { SaveToCard, blockedFolderName } from '../add/SaveToCard';
import { useSaveTo } from '../add/useSaveTo';
import { useDownloadAdmission } from '../../utils/useDownloadAdmission';
import { NoSpaceBanner } from '../add/NoSpaceBanner';
import { Banner, Button, ButtonPair } from '../ui';
import { FloatingSheet, NoteRow, afterSheetCloses } from './FloatingSheet';
import { batchTotals, pinnedReason } from './foundBatch';
import { isInstaller } from './foundFilter';
import { knownSizeOf } from './useFoundSize';

/**
 * The confirm step for several files. One free-space check covers the summed known sizes. Sizes that are not
 * known are counted and named, never guessed. Each file then goes through the single-download path.
 */
export function BatchSheet({ items, onClose, onStart }: {
  items: FoundItem[] | null;
  onClose: () => void;
  /** `accepted` remembers the chosen folder: call it once an add worked. */
  onStart: (items: FoundItem[], queued: boolean, to: ReturnType<typeof saveOptions>, accepted: () => void) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { onMeteredNetwork } = useEngineState();
  const { settings } = useSettings();
  // Where the whole batch goes. A pick is for this batch only.
  const save = useSaveTo({ batch: true });
  const saveRef = useRef(save);
  saveRef.current = save;
  const last = useRef<FoundItem[]>([]);
  if (items) last.current = items;
  const list = items ?? last.current;
  // Set synchronously on Start or Add to queue so a second tap in the same frame cannot start the batch twice; a reopened sheet starts fresh.
  const startedRef = useRef(false);
  useEffect(() => {
    if (!items) return;
    startedRef.current = false;
    saveRef.current.select(null);
  }, [items]);
  // `queued` adds every file paused: they wait on Transfers under Not started.
  const start = (queued: boolean) => {
    if (startedRef.current) return;
    startedRef.current = true;
    try {
      onStart(list, queued, saveOptions(save.target), save.remember);
      onClose();
    } catch (e) {
      // A throw from the caller must not leave the buttons dead.
      startedRef.current = false;
      throw e;
    }
  };
  const totals = useMemo(() => batchTotals(list, knownSizeOf), [list]);
  const space = useDownloadAdmission(totals.knownBytes, items != null, { folder: save.target.folder });
  const { doesntFit } = space;
  const installers = list.some((i) => isInstaller(i));
  const mobileNote = mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, totals.unknownCount > 0 ? null : totals.knownBytes);

  const pinned = pinnedReason({ blocked: save.blocked, doesntFit, installers, mobile: !!mobileNote });
  // The banners with buttons (Pick again, Free up space) stay in the list; here they are named in one line.
  const pinnedText =
    pinned === 'folder' ? saveToCard.missingTitle(blockedFolderName(save))
    : pinned === 'space' ? banners.addDownload.notEnoughSpace.title
    : pinned === 'installer' ? `${banners.browser.installer.title}. ${banners.browser.installer.body}`
    : pinned === 'mobile' ? mobileNote
    : null;

  const actions = (
    <View style={styles.actions}>
      {pinnedText ? <NoteRow warn={pinned !== 'mobile'} text={pinnedText} /> : null}
      {/* Its own row: three buttons side by side would not fit at large text sizes. It downloads nothing, so a full phone still allows it. */}
      <Button label={queueCopy.addToQueue} variant="secondary" fullWidth disabled={list.length === 0 || save.blocked} onPress={() => start(true)} />
      <ButtonPair>
        <Button label="Start" fullWidth disabled={doesntFit || list.length === 0 || save.blocked} onPress={() => start(false)} />
        <Button label="Cancel" variant="ghost" fullWidth onPress={onClose} />
      </ButtonPair>
    </View>
  );

  return (
    <FloatingSheet visible={items != null} onClose={onClose} title={foundTray.batchTitle(list.length)} footer={actions}>
      <View style={styles.body}>
        <Text style={styles.meta}>{totals.knownCount > 0 ? foundTray.batchKnown(formatBytes(totals.knownBytes)) : 'Size unknown'}</Text>
        <SaveToCard save={save} />
        {totals.unknownCount > 0 && totals.knownCount > 0 ? <NoteRow text={foundTray.unknownSizes(totals.unknownCount)} /> : null}
        {mobileNote && pinned !== 'mobile' ? <NoteRow text={mobileNote} /> : null}
        {installers && pinned !== 'installer' ? <Banner tone="warning" title={banners.browser.installer.title} body={banners.browser.installer.body} /> : null}
        <NoSpaceBanner admission={space} leave={(go) => { onClose(); afterSheetCloses(go); }} />
      </View>
    </FloatingSheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.sm },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    actions: { gap: spacing.sm },
  });
