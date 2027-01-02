import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { maglevEngine, type DetailFile, type PausedBy, type TorrentState } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { perTheme } from '../../constants/perTheme';
import { formatBytes } from '../../constants/format';
import { Banner, Button, ButtonPair, ListRow, Sheet } from '../ui';
import { engineText } from '../../utils/engineText';
import { inLanguageOf } from '../../utils/i18n/defineCopy';
import { opensInstaller, openLabel } from '../../utils/fileKind';
import { openWithHelp } from '../../utils/openFile';
import { fileName, isStreamable, streamReadiness } from './torrentLabels';
import { banners, notices } from '../../constants/copy';
import { REMOVE_FILES_QUESTION } from './removeFilesMachine';
import { entrySubtitle, type EntryMode } from '../subtitles/flow';
import { FIND_SUBTITLES } from '../../utils/subtitles/copy';
import { transfersCopy } from '../../constants/transfersCopy';

interface RemoveFilesSheetProps {
  visible: boolean;
  /** How many files will be removed. */
  count: number;
  /** Downloaded bytes of those files, which is what the phone gets back. */
  bytes: number;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

/** Confirm sheet for removing files' data from a torrent. There is no undo. */
export function RemoveFilesSheet({ visible, count, bytes, busy, error, onClose, onConfirm }: RemoveFilesSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const copy = transfersCopy.detail.fileRemoval;
  const body = count === 1 ? copy.bodyOne : copy.bodyMany;
  const say = <T,>(words: T): T => inLanguageOf(REMOVE_FILES_QUESTION, words);
  return (
    <Sheet visible={visible} onClose={onClose} title={copy.title(count)}>
      {error ? <Banner tone="danger" title={say(banners.detail.removeFailed).title} body={say(error)} /> : null}
      <Text style={styles.hint}>
        {body({ size: formatBytes(bytes) })}
      </Text>
      <View style={styles.stack}>
        <ButtonPair>
          <Button label={copy.remove} icon="trash" variant="dangerFilled" guardKey="remove-files" fullWidth loading={busy} onPress={onConfirm} />
          <Button label={copy.cancel} variant="secondary" fullWidth disabled={busy} onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

interface SavedTorrentSheetProps {
  /** The result of `exportTorrent`, or null when the sheet is closed. */
  saved: { path: string; name: string; folder: string } | null;
  onClose: () => void;
}

/** Shown after "Save .torrent file": where it went, and a Share button. */
export function SavedTorrentSheet({ saved, onClose }: SavedTorrentSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [saved]);

  const share = async () => {
    if (!saved) return;
    try {
      const res = await maglevEngine.shareExportedTorrent(saved.path);
      if (!res.ok) setError(engineText(res, notices.inline.shareFailed));
      else onClose();
    } catch {
      setError(notices.inline.shareFailed);
    }
  };

  return (
    <Sheet visible={!!saved} onClose={onClose} title={transfersCopy.detail.savedTorrent.title} subtitle={saved ? `${saved.folder}/${saved.name}` : undefined}>
      {error ? <Banner tone="danger" title={banners.detail.shareFailed.title} body={error} /> : null}
      <Text style={styles.hint}>{transfersCopy.fileActions.savedTrackers}</Text>
      <View style={styles.stack}>
        <ButtonPair>
          <Button label={transfersCopy.detail.savedTorrent.share} icon="share" fullWidth onPress={share} />
          <Button label={transfersCopy.detail.savedTorrent.done} variant="secondary" fullWidth onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

interface FileSheetProps {
  id: string;
  file: DetailFile | null;
  torrentState: TorrentState;
  pausedBy: PausedBy | null;
  /** Resumes the torrent; resolves true on success. */
  onResume: () => Promise<boolean>;
  onNotice: (text: string) => void;
  onClose: () => void;
  /** Find subtitles…: hidden, disabled with "When this file starts" (nothing on disk yet), or enabled. Default hidden. */
  subtitles?: EntryMode;
  onFindSubtitles?: (file: DetailFile) => void;
  /** The file health scan found this file deleted outside Maglev: nothing here can open, share or stream it. */
  missing?: boolean;
  /** Shows a danger "Remove file" button for a finished file. The caller closes this sheet and confirms. */
  onRemove?: () => void;
}

/** Open and Share for finished files; Stream for video and audio, finished or not. Remove file for a finished one. */
export function FileActionsSheet({ id, file, torrentState, pausedBy, onResume, onNotice, onClose, subtitles = 'hidden', onFindSubtitles, missing = false, onRemove }: FileSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [error, setError] = useState<string | null>(null);
  // The button under the error, when Open can say what to do next (Show folder, Pick folder again).
  const [errorAction, setErrorAction] = useState<{ label: string; run: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  // Open can take a while (the installer, a slow provider). Only close if the same file is still the open sheet then.
  const openIndex = useRef<number | null>(null);
  openIndex.current = file ? file.index : null;

  useEffect(() => {
    setError(null);
    setErrorAction(null);
    setBusy(false);
  }, [file]);

  // A deleted file still counts as downloaded to the engine until it is resolved, so missing wins over done.
  const done = !missing && !!file && file.length > 0 && file.progressBytes >= file.length;
  const streamable = !missing && !!file && isStreamable(file.path);
  const skipped = !!file && file.priority === 'skip';
  const moving = torrentState === 'MOVING';
  const readiness = file ? streamReadiness(file) : null;

  const run = async (call: Promise<{ ok: boolean; debugMessage?: string }>, fallback: string) => {
    try {
      const res = await call;
      if (!res.ok) setError(engineText(res, fallback));
      else onClose();
    } catch {
      setError(fallback);
    }
  };

  const stream = async () => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const userPaused = torrentState === 'PAUSED' && pausedBy === 'user';
      if (userPaused && !(await onResume())) {
        setError(notices.inline.resumeFailed);
        return;
      }
      const url = await maglevEngine.streamUrl(id, file.index);
      if (!url.ok) {
        setError(engineText(url, notices.inline.streamFailed));
        return;
      }
      const res = await maglevEngine.openStream(url.url, url.mime, fileName(file.path));
      if (!res.ok) {
        setError(engineText(res, notices.inline.noPlayer));
        return;
      }
      if (userPaused) onNotice(notices.detail.resumedToStream);
      onClose();
    } catch {
      setError(notices.inline.streamFailed);
    } finally {
      setBusy(false);
    }
  };

  const streamSubtitle = skipped
    ? transfersCopy.fileActions.skippedStream
    : moving
      ? transfersCopy.fileActions.movingStream
      : readiness?.ready
        ? transfersCopy.fileActions.streamReady
        : transfersCopy.fileActions.streamBuffer({ percent: readiness?.percent ?? 0 });

  return (
    <Sheet visible={!!file} onClose={onClose} title={file ? fileName(file.path) : transfersCopy.fileActions.file}>
      {error ? <Banner tone="danger" title={banners.detail.actionFailed.title} body={error} actionLabel={errorAction?.label} onAction={errorAction?.run} /> : null}
      {file && done ? (
        <>
          <ListRow
            title={openLabel(file.path)}
            icon={opensInstaller(file.path) ? 'file-app' : 'file'}
            onPress={() => void openWithHelp(() => maglevEngine.openFile(id, file.index), { showNotice: (n) => {
                  setError(n.message);
                  setErrorAction(n.actionLabel && n.onAction ? { label: n.actionLabel, run: n.onAction } : null);
                }, showFolder: () => maglevEngine.openFolder(id) }).then((ok) => ok && openIndex.current === file.index && onClose())}
          />
          <ListRow title={transfersCopy.fileActions.share} icon="share" onPress={() => run(maglevEngine.shareFile(id, file.index), transfersCopy.sharing.failed)} />
        </>
      ) : null}
      {file && streamable ? (
        <ListRow title={transfersCopy.fileActions.stream} subtitle={streamSubtitle} icon="stream" disabled={skipped || moving || busy} onPress={stream} />
      ) : null}
      {file && subtitles !== 'hidden' ? (
        <ListRow
          title={FIND_SUBTITLES}
          subtitle={entrySubtitle(subtitles)}
          icon="file-doc"
          disabled={subtitles !== 'enabled'}
          onPress={() => onFindSubtitles?.(file)}
        />
      ) : null}
      {file && missing ? <Text style={styles.hint}>{transfersCopy.fileActions.deletedOutside}</Text> : null}
      {file && !missing && !done && !streamable ? <Text style={styles.hint}>{transfersCopy.fileActions.available}</Text> : null}
      {file && done && onRemove ? (
        <View style={styles.remove}>
          <Button label={transfersCopy.fileActions.remove} icon="trash" variant="danger" fullWidth onPress={onRemove} />
        </View>
      ) : null}
    </Sheet>
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    stack: { gap: spacing.sm, marginTop: spacing.sm },
    remove: { marginTop: spacing.md },
    hint: { ...type.body, fontSize: type.size.md, color: c.textMuted, paddingVertical: spacing.md },
  }),
);
