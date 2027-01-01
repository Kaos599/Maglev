import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { TorrentState } from 'maglev-engine';
import { IconActionRow, ListRow, Sheet, Toggle } from '../ui';
import { spacing } from '../../constants/theme';
import { entrySubtitle, type EntryMode } from '../subtitles/flow';
import { FIND_SUBTITLES } from '../../utils/subtitles/copy';
import { filesMissingCopy, notificationsCopy } from '../../constants/copy';
import { transfersCopy } from '../../constants/transfersCopy';

interface Props {
  visible: boolean;
  onClose: () => void;
  state: TorrentState;
  privateDiscovery?: boolean;
  onCopyMagnet: () => void;
  onShareMagnet: () => void;
  onSaveTorrent: () => void;
  onSpeedLimit: () => void;
  onMove: () => void;
  /** Short summary of the per-torrent limit, or undefined when none is set. */
  limitSummary?: string;
  onDelete: () => void;
  /** Opens the Fix problems sheet (the caller closes this menu first). */
  onFixProblems: () => void;
  /** Find subtitles…: finished with exactly one video. Default hidden. */
  subtitles?: EntryMode;
  onFindSubtitles?: () => void;
  /** Show in notifications: left out unless the torrent is unfinished. */
  follow?: { on: boolean; onChange: (on: boolean) => void };
  /** "Stop when done" for this torrent: `on` is what applies to it, `own` is true when it differs from Settings. */
  stopWhenDone?: { on: boolean; own: boolean; onChange: (on: boolean) => void };
  /** The ⋮ button that opened this sheet: TalkBack focus goes back to it on close. */
  returnFocusRef?: React.RefObject<any>;
}

/** Detail overflow: three quick actions (Open folder and the file's Share are the page's own buttons; Share magnet sends the link, so it works mid-download), then the settings-like rows, then Fix problems. */
export const TorrentMoreSheet = React.memo(function TorrentMoreSheet({
  visible,
  onClose,
  returnFocusRef,
  state,
  privateDiscovery,
  onCopyMagnet,
  onShareMagnet,
  onSaveTorrent,
  onSpeedLimit,
  onMove,
  limitSummary,
  onDelete,
  onFixProblems,
  subtitles = 'hidden',
  onFindSubtitles,
  follow,
  stopWhenDone,
}: Props) {
  const busy = state === 'CHECKING' || state === 'INITIALIZING' || state === 'MOVING';
  const styles = useMemo(() => makeStyles(), []);
  return (
    <Sheet visible={visible} onClose={onClose} title={transfersCopy.torrentMenu.title} returnFocusRef={returnFocusRef}>
      <IconActionRow
        actions={[
          ...(privateDiscovery ? [] : [
            { key: 'share', icon: 'share', label: transfersCopy.torrentMenu.shareMagnet, onPress: onShareMagnet },
            { key: 'copy', icon: 'magnet', label: transfersCopy.torrentMenu.copyMagnet, onPress: onCopyMagnet },
          ] as const),
          { key: 'delete', icon: 'trash', label: transfersCopy.torrentMenu.delete, destructive: true, onPress: onDelete },
        ]}
      />
      <ListRow title={transfersCopy.torrentMenu.speedLimit} value={limitSummary ?? transfersCopy.torrentMenu.noLimit} icon="speed-limit" onPress={onSpeedLimit} />
      {follow ? (
        <ListRow
          title={notificationsCopy.followTitle}
          subtitle={notificationsCopy.followBody}
          icon="bell"
          accessory={<Toggle value={follow.on} onValueChange={follow.onChange} accessibilityLabel={notificationsCopy.followTitle} />}
        />
      ) : null}
      {stopWhenDone ? (
        <ListRow
          title={transfersCopy.torrentMenu.stopWhenDone}
          subtitle={stopWhenDone.own ? transfersCopy.torrentMenu.onlyTorrent : transfersCopy.torrentMenu.sameSettings}
          icon="upload"
          accessory={<Toggle value={stopWhenDone.on} onValueChange={stopWhenDone.onChange} accessibilityLabel={transfersCopy.torrentMenu.stopWhenDone} />}
        />
      ) : null}
      <ListRow
        title={transfersCopy.torrentMenu.move}
        subtitle={state === 'MOVING' ? transfersCopy.torrentMenu.moving : busy ? transfersCopy.torrentMenu.wait : undefined}
        icon="move"
        disabled={busy}
        onPress={onMove}
      />
      {subtitles !== 'hidden' ? (
        <ListRow
          title={FIND_SUBTITLES}
          subtitle={entrySubtitle(subtitles)}
          icon="file-doc"
          disabled={subtitles !== 'enabled'}
          onPress={onFindSubtitles}
        />
      ) : null}
      <ListRow
        title={transfersCopy.torrentMenu.saveTorrent}
        subtitle={privateDiscovery ? transfersCopy.torrentMenu.privateTracker : state === 'INITIALIZING' ? transfersCopy.torrentMenu.detailsWait : undefined}
        icon="file"
        disabled={privateDiscovery || state === 'INITIALIZING' || state === 'MOVING'}
        onPress={onSaveTorrent}
      />
      <View style={styles.gap} />
      <ListRow title={transfersCopy.torrentMenu.fixProblemsMore} icon="recheck" onPress={onFixProblems} />
    </Sheet>
  );
}, (before, next) => !before.visible && !next.visible);

interface FixProps {
  visible: boolean;
  onClose: () => void;
  state: TorrentState;
  /** Whole seconds until "Find more peers" is allowed again, or 0. */
  retryInSecs: number;
  onRecheck: () => void;
  onReannounce: () => void;
  /** The SD card is gone, so Recheck is off. */
  storageGone?: boolean;
  /** Files were deleted outside Maglev: a recheck downloads them again, and the row says so. */
  filesMissing?: boolean;
}

/** Second sheet of the torrent menu: Recheck files and Find more peers. */
export const FixProblemsSheet = React.memo(function FixProblemsSheet({ visible, onClose, state, retryInSecs, onRecheck, onReannounce, storageGone = false, filesMissing = false }: FixProps) {
  const canReannounce = state === 'DOWNLOADING' || state === 'SEEDING';
  const waiting = canReannounce && retryInSecs > 0;
  const peersSubtitle = waiting
    ? transfersCopy.torrentMenu.retryIn({ seconds: retryInSecs })
    : canReannounce
      ? transfersCopy.torrentMenu.asksAgain
      : transfersCopy.torrentMenu.peerAvailability;
  return (
    <Sheet visible={visible} onClose={onClose} title={transfersCopy.torrentMenu.fixProblems} subtitle={transfersCopy.torrentMenu.fixDescription}>
      <ListRow
        title={transfersCopy.torrentMenu.recheck}
        subtitle={storageGone ? transfersCopy.torrentMenu.storageGone : filesMissing ? filesMissingCopy.recheckHint : transfersCopy.torrentMenu.checkPieces}
        icon="recheck"
        disabled={state === 'INITIALIZING' || state === 'CHECKING' || state === 'MOVING' || storageGone}
        onPress={onRecheck}
      />
      <ListRow title={transfersCopy.torrentMenu.findPeers} subtitle={peersSubtitle} icon="reannounce" disabled={!canReannounce || waiting} onPress={onReannounce} />
    </Sheet>
  );
}, (before, next) => !before.visible && !next.visible);

const makeStyles = () => StyleSheet.create({ gap: { height: spacing.sm } });
