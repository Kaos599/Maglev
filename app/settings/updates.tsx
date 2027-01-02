import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { maglevEngine } from 'maglev-engine';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { Banner, Button, ButtonPair, Dialog, ListRow, LoadingDots, ProgressBar, RadioCard, SectionHeader, Sheet, Toggle, type BannerTone } from '../../components/ui';
import { Caption, Card, SettingsPage } from '../../components/settings/SettingsParts';
import { FocusAnchor, rowKey } from '../../components/settings/settingsFocus';
import { highlightCopy, listsCopy, updateCopy } from '../../constants/copy';
import { updateInfoOf, useHasUpdate } from '../../components/settings/updates/useHasUpdate';
import { androidName, isSigned, plainNotes } from '../../utils/update/check';
import { clockTime, dropsFind } from '../../utils/update/rules';
import { formatBytes } from '../../constants/format';
import type { UpdateState } from '../../utils/update/machine';
import {
  checkNow,
  checkUnsignedNow,
  dismissFailure,
  downloadNow,
  firstUpdateAsks,
  getBlockedBy,
  getFailure,
  getInstallStalled,
  getManagedBy,
  getManagedCheck,
  getUpdateState,
  installNow,
  isForeignBuild,
  openInstallPermission,
  recheckNow,
  RELEASES_PAGE_URL,
  skipThisVersion,
  syncUpdateSchedule,
  useCheckNote,
  recheckWifiWait,
  useRechecking,
  wifiOnlyIsOn,
} from '../../utils/update';
import { useUpdatePrefs } from '../../utils/prefs/update';
import { useListPrefs } from '../../utils/prefs/lists';
import { checkListsNow, setListsAutoCheck, useListsState } from '../../utils/lists';
import { newestUpdate, useFilterStatus } from '../../utils/filters';
import { adBusy, sourcesBusy, type AdState, type SourcesState } from '../../utils/lists/machine';
import { relativeTime } from '../../utils/feeds';
import type { PixelIconName } from '../../components/PixelIcon';


const MODE_ICONS: Record<'ask' | 'download' | 'auto', PixelIconName> = { ask: 'bell', download: 'download', auto: 'retry' };

/** The result line under the "Search sources and trackers" row, or null before any check. */
function sourcesResult(st: SourcesState): string | null {
  switch (st.kind) {
    case 'checking':
    case 'verifying':
      return listsCopy.checking;
    case 'unchanged':
      return listsCopy.values.upToDate;
    case 'applied':
      return st.changed > 0 ? listsCopy.values.updatedSources(st.changed) : listsCopy.values.updated;
    case 'rejected':
      return listsCopy.hints.rejected;
    case 'failed':
      return st.why === 'blocked' ? listsCopy.hints.blocked : listsCopy.values.failed;
    default:
      return null;
  }
}

/**
 * The result line under the "Filter lists" row, or null before any check or when the automatic check skipped it. A
 * Check now that found no browser to block for (Downloading, then Skipped with a reason) says why nothing was updated.
 */
function adResult(st: AdState): string | null {
  switch (st.kind) {
    case 'downloading':
      return listsCopy.checking;
    case 'notModified':
      return listsCopy.values.upToDate;
    case 'updated':
      return listsCopy.values.updated;
    case 'failed':
      return st.why === 'blocked' ? listsCopy.hints.blocked : st.why === 'invalid' ? listsCopy.hints.rejected : listsCopy.values.failed;
    case 'skipped':
      return st.reason === 'noBrowser' ? listsCopy.hints.noBrowser : null;
    default:
      return null;
  }
}

/** The Check row after a failed check: when GitHub said to wait, the time to try again; else the plain failure. */
function checkFailedText(): string {
  const f = getFailure();
  return f && f.code === 'RATE_LIMITED' ? updateCopy.check.busy(f.retryAt ? clockTime(f.retryAt) : null) : updateCopy.check.failed;
}

/** What went wrong, in plain English, from the engine code. */
function failureText(code: string): string {
  const n = updateCopy.notices;
  // Name the setting that holds the download, so people know what to change.
  if (code === 'BLOCKED') {
    const by = getBlockedBy();
    return by === 'wifiOnly' ? updateCopy.blockedBy.wifi : by === 'vpnOnly' ? updateCopy.blockedBy.vpn : n.blocked;
  }
  if (code === 'UPDATE_INVALID') return n.invalid;
  if (code === 'STORAGE_FULL') return n.storageFull;
  if (code === 'CANT_INSTALL_HERE') return n.cantInstallHere;
  if (code === 'UPDATE_PULLED' || code === 'UPDATE_SUPERSEDED') return n.notOffered;
  if (code === 'INSTALL_BLOCKED') return n.androidBlocked;
  if (code === 'CHECK_FIRST') {
    const at = getFailure()?.retryAt;
    return at ? n.checkFirstAt(clockTime(at)) : n.checkFirst;
  }
  return code === 'INSTALL_FAILED' || code === 'INSTALL_CANCELLED' ? n.installFailed : n.downloadFailed;
}

export default function UpdatesSettings() {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [cardOpen, setCardOpen] = useState(false);
  const [recheckNote, setRecheckNote] = useState<string | null>(null);
  // Back from Settings > Network with Wi-Fi only turned off: a download that waited on it starts.
  useFocusEffect(
    useCallback(() => {
      void recheckWifiWait();
    }, []),
  );
  const [unsignedAsk, setUnsignedAsk] = useState(false);
  const note = useCheckNote();
  const appVersion = Constants.expoConfig?.version ?? '—';
  const { update, managedCheck, info, newerManaged, hasUpdate } = useHasUpdate();
  // The sheet stays open on failures that dropped the find so the user sees why it failed and can act.
  const cardInfo = update.kind !== 'done' ? updateInfoOf(update) : null;
  useEffect(() => {
    if (cardOpen && cardInfo === null) setCardOpen(false);
  }, [cardOpen, cardInfo]);
  useEffect(() => {
    if (!cardOpen) setRecheckNote(null);
  }, [cardOpen]);
  const closeCard = () => {
    if ((update.kind === 'downloadFailed' || update.kind === 'installFailed') && dropsFind(update.code)) {
      dismissFailure();
    }
    setCardOpen(false);
  };
  const [prefs, setPrefs] = useUpdatePrefs();
  const managedBy = getManagedBy();
  // Signed with another key: no check, no modes, only the way to the release build. A debug build just says so.
  const foreign = !managedBy && (update.kind === 'foreignBuild' || isForeignBuild());
  const lists = useListsState();
  const [listPrefs] = useListPrefs();
  const filterStatus = useFilterStatus();

  // The filter lists' "Updated" line: the newest list in use, from native's status (it moves only when one goes live).
  const newestFilters = newestUpdate(filterStatus);
  const adLine = newestFilters != null ? listsCopy.adList.updated(relativeTime(newestFilters)) : null;
  // The time of the last check that got an answer wins: the file's own date only moves when a new file is published.
  const sourcesStamp = listPrefs.sourcesFile ? Date.parse(listPrefs.sourcesFile.generatedAt) || listPrefs.lastListCheckAt : null;
  const sourcesLine = listPrefs.lastSourcesOkAt
    ? listsCopy.sources.checked(relativeTime(listPrefs.lastSourcesOkAt))
    : listPrefs.appliedSerial > 0 && sourcesStamp
      ? listsCopy.sources.updated(relativeTime(sourcesStamp))
      : listsCopy.sources.builtIn;
  const sourcesLineIsUpdated = !listPrefs.lastSourcesOkAt && listPrefs.appliedSerial > 0 && !!sourcesStamp;
  // A bare "Updated" result under a line that already says "Updated 3 h ago" says the same thing twice.
  const lines = (line: string | null, result: string | null, lineIsUpdated: boolean) =>
    [line, lineIsUpdated && result === listsCopy.values.updated ? null : result].filter(Boolean).join('\n');

  const checking = update.kind === 'checking' || managedCheck.status === 'checking';

  const checkValue = checking
    ? updateCopy.check.checking
    : update.kind === 'upToDate' && note.reason === 'unverified'
      ? updateCopy.check.unverified
      : update.kind === 'upToDate' && note.reason === 'noKey'
        ? updateCopy.check.noKey
        : update.kind === 'upToDate' || managedCheck.status === 'upToDate'
          ? updateCopy.check.upToDate
          : update.kind === 'checkFailed' || managedCheck.status === 'failed'
            ? checkFailedText()
            : undefined;
  // The newest release needs a newer Android: say which version this phone stays on.
  const phoneApi = Platform.OS === 'android' && typeof Platform.Version === 'number' ? Platform.Version : null;
  const androidLine =
    note.newerAndroid && phoneApi !== null
      ? updateCopy.newerAndroid(note.newerAndroid.version, androidName(note.newerAndroid.minSdk), info?.version ?? appVersion, androidName(phoneApi))
      : undefined;

  const runUnsignedCheck = () => {
    setUnsignedAsk(false);
    void checkUnsignedNow().then((started) => {
      if (!started) return;
      const st = getUpdateState();
      if (updateInfoOf(st) && st.kind !== 'done') setCardOpen(true);
    });
  };

  // Only a check this tap started opens the card (a check that was already running, or an automatic one, doesn't).
  const runCheck = () => {
    void checkNow({ manual: true }).then((started) => {
      if (!started) return;
      const st = getUpdateState();
      if ((updateInfoOf(st) && st.kind !== 'done') || getManagedCheck().status === 'newer') setCardOpen(true);
    });
  };

  return (
    <SettingsPage title={settingsBCopy.updates.title}>
      <Stack.Screen options={{ headerShown: false }} />
      <SectionHeader title={settingsBCopy.updates.appSection} />
      <Card>
        <ListRow
          title={settingsBCopy.updates.appVersion}
          value={hasUpdate ? undefined : appVersion}
          accessory={
            hasUpdate ? (
              <View style={s.versionEnd}>
                <Text style={s.versionText}>{appVersion}</Text>
                <View style={s.badge} accessible accessibilityLabel={updateCopy.versionBadge}>
                  <Text style={s.badgeText}>{updateCopy.versionBadge}</Text>
                </View>
              </View>
            ) : undefined
          }
        />
        {foreign ? null : hasUpdate ? (
          <ListRow
            title={updateCopy.available((info?.version ?? newerManaged?.version) as string)}
            subtitle={managedBy ? updateCopy.managedBy(managedBy) : undefined}
            icon="download"
            onPress={() => (newerManaged ? void Linking.openURL(newerManaged.pageUrl) : setCardOpen(true))}
          />
        ) : (
          <ListRow
            title={updateCopy.check.title}
            subtitle={androidLine}
            icon="retry"
            value={checkValue}
            disabled={checking}
            onPress={runCheck}
          />
        )}
        {foreign || managedBy || hasUpdate ? null : (
          <ListRow
            title={updateCopy.unsigned.title}
            subtitle={updateCopy.unsigned.subtitle}
            disabled={checking}
            onPress={() => setUnsignedAsk(true)}
          />
        )}
        {managedBy ? (
          <ListRow title={updateCopy.updatesRow.title} subtitle={updateCopy.managedBy(managedBy)} />
        ) : foreign ? (
          <>
            <ListRow title={updateCopy.updatesRow.title} subtitle={__DEV__ ? updateCopy.foreign.devBuild : updateCopy.foreign.body} />
            {__DEV__ ? null : (
              <View style={s.block}>
                <Button label={updateCopy.foreign.button} variant="secondary" icon="github" onPress={() => void Linking.openURL(RELEASES_PAGE_URL)} />
              </View>
            )}
          </>
        ) : (
          <>
            <FocusAnchor anchorKey={rowKey(settingsBCopy.updates.whenFound)}>
              <View style={s.block} accessibilityRole="radiogroup" accessibilityLabel={updateCopy.updatesRow.title}>
                <Text style={s.label}>{settingsBCopy.updates.whenFound}</Text>
                {updateCopy.modes.map((m) => (
                  <RadioCard
                    key={m.value}
                    title={m.title}
                    icon={MODE_ICONS[m.value]}
                    description={m.description}
                    selected={prefs.updateMode === m.value}
                    onPress={() => {
                      if (prefs.updateMode === m.value) return;
                      setPrefs({ updateMode: m.value });
                      void syncUpdateSchedule();
                    }}
                    accessibilityLabel={`${m.title}. ${m.description}`}
                  />
                ))}
              </View>
            </FocusAnchor>
            <ListRow
              title={updateCopy.updatesRow.autoCheck}
              subtitle={updateCopy.updatesRow.autoCheckHint}
              accessory={
                <Toggle
                  value={prefs.updateAutoCheck}
                  onValueChange={(updateAutoCheck) => {
                    setPrefs({ updateAutoCheck });
                    void syncUpdateSchedule();
                  }}
                  accessibilityLabel={updateCopy.updatesRow.autoCheck}
                />
              }
            />
          </>
        )}
        <ListRow
          title={highlightCopy.settingTitle}
          subtitle={highlightCopy.settingSubtitle}
          accessory={
            <Toggle
              value={prefs.showHighlights}
              onValueChange={(showHighlights) => setPrefs({ showHighlights })}
              accessibilityLabel={highlightCopy.settingTitle}
            />
          }
        />
      </Card>
      <SectionHeader title={settingsBCopy.updates.listsSection} />
      <Caption>{settingsBCopy.updates.listCaption}</Caption>
      <Card>
        <ListRow
          title={listsCopy.autoUpdate}
          subtitle={listsCopy.hints.autoUpdateSubtitle}
          accessory={
            <Toggle
              value={listPrefs.listsAutoCheck}
              onValueChange={setListsAutoCheck}
              accessibilityLabel={listsCopy.autoUpdate}
            />
          }
        />
        <ListRow
          title={listsCopy.adList.title}
          subtitle={lines(adLine, adResult(lists.ad), adLine !== null)}
          accessory={
            <View style={s.checkNow}>
              <Button
                fullWidth
                // Dots only while it checks: the row's own line already says Checking, and the label would wrap beside the dots.
                label={adBusy(lists) ? '' : listsCopy.checkNow}
                variant="secondary"
                loading={adBusy(lists)}
                onPress={() => void checkListsNow('ad')}
                accessibilityLabel={`${listsCopy.checkNow}: ${listsCopy.adList.title}`}
              />
            </View>
          }
        />
        <ListRow
          title={listsCopy.sources.title}
          subtitle={lines(sourcesLine, sourcesResult(lists.sources), sourcesLineIsUpdated)}
          accessory={
            <View style={s.checkNow}>
              <Button
                fullWidth
                label={sourcesBusy(lists) ? '' : listsCopy.checkNow}
                variant="secondary"
                loading={sourcesBusy(lists)}
                onPress={() => void checkListsNow('sources')}
                accessibilityLabel={`${listsCopy.checkNow}: ${listsCopy.sources.title}`}
              />
            </View>
          }
        />
      </Card>
      <Sheet
        visible={cardOpen && cardInfo !== null}
        onClose={closeCard}
        title={cardInfo ? updateCopy.card.title(cardInfo.version) : ''}
        footer={
          cardInfo ? (
            <UpdateCardActions
              state={update}
              onClose={() => setCardOpen(false)}
              onRecheckNote={setRecheckNote}
            />
          ) : undefined
        }
      >
        {cardInfo ? <UpdateCard state={update} notes={cardInfo.notes} recheckNote={recheckNote} /> : null}
      </Sheet>
      <Dialog
        visible={unsignedAsk}
        onClose={() => setUnsignedAsk(false)}
        title={updateCopy.unsigned.dialogTitle}
        actions={
          <ButtonPair>
            <Button label={updateCopy.unsigned.confirm} fullWidth onPress={runUnsignedCheck} />
            <Button label={updateCopy.unsigned.cancel} variant="secondary" fullWidth onPress={() => setUnsignedAsk(false)} />
          </ButtonPair>
        }
      >
        <Text style={s.dialogBody}>{updateCopy.unsigned.dialogBody}</Text>
      </Dialog>
    </SettingsPage>
  );
}

function cardFlags(state: UpdateState) {
  // The rule holding a download: a failure for VPN only, or the wait for Wi-Fi that Wi-Fi only put it in.
  const blockedBy =
    (state.kind === 'downloadFailed' && state.code === 'BLOCKED') || state.kind === 'waitingForWifi' ? getBlockedBy() : null;
  // From the setting as it is now: turned off, the wait is no longer about the rule.
  const waitingOnRule = state.kind === 'waitingForWifi' && blockedBy === 'wifiOnly' && wifiOnlyIsOn();
  const failed = state.kind === 'downloadFailed' || state.kind === 'installFailed';
  const canInstall =
    state.kind === 'ready' || state.kind === 'readyAsk' || (state.kind === 'installFailed' && !dropsFind(state.code)) || state.kind === 'needsUser' || state.kind === 'needsPermission';
  // While Wi-Fi only holds the wait, Download would only wait again: the way out is the setting.
  const canDownload = (state.kind === 'available' || state.kind === 'waiting' || state.kind === 'waitingForWifi') && !waitingOnRule;
  const info = 'info' in state ? state.info : null;
  const signed = info ? isSigned(info) : false;
  // Something found without a signed manifest wrote nothing that sticks, so it has no Skip.
  const canSkip = (canDownload || canInstall) && signed;
  // A find nothing is happening to yet can be checked again: the same check the app runs once a day while it waits.
  const canRecheck = state.kind === 'available' || state.kind === 'waiting' || state.kind === 'waitingForWifi' || state.kind === 'readyAsk';
  return { blockedBy, waitingOnRule, failed, canInstall, canDownload, info, signed, canSkip, canRecheck };
}

function UpdateCard({ state, notes, recheckNote }: { state: UpdateState; notes: string; recheckNote: string | null }) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const text = plainNotes(notes);
  const c = updateCopy.card;
  // The "tap the notice" line is true only where the install notice shows and can be tapped: Android 10+ with
  // notifications allowed. Anywhere else it would promise a way back that isn't there, so it is left out.
  const [noticeTappable, setNoticeTappable] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android' || Number(Platform.Version) < 29) return;
    let alive = true;
    maglevEngine.getPermissionStatus().then(
      (p) => alive && setNoticeTappable(p.notifications === 'granted'),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);

  const failed = state.kind === 'downloadFailed' || state.kind === 'installFailed';
  const { waitingOnRule, canInstall, info, signed, canRecheck } = cardFlags(state);
  // Unknown reasons show nothing extra.
  const refusalReason = failed ? state.reason : undefined;
  const refusalLine = refusalReason ? updateCopy.refusals[refusalReason] ?? null : null;
  const refusalDetail =
    failed && (state.code === 'UPDATE_INVALID' || state.code === 'CANT_INSTALL_HERE') && refusalLine ? refusalLine : null;

  const downloadStatus =
    state.kind === 'downloading'
      ? (() => {
          const pct = state.total > 0 ? Math.min(100, Math.floor((state.bytes / state.total) * 100)) : null;
          return pct === null ? c.downloading : settingsBCopy.updates.progress({ action: c.downloading, percent: pct });
        })()
      : null;

  const banner: { tone: BannerTone; title: string; body?: string } | null = (() => {
    switch (state.kind) {
      case 'waitingForWifi': {
        const msg = waitingOnRule ? c.waitingForWifiRule : c.waitingForWifi;
        return { tone: 'warning', title: c.waitingForWifi, body: waitingOnRule ? msg : undefined };
      }
      case 'needsUser':
        return { tone: 'info', title: c.confirmTitle, body: c.confirm };
      case 'downloadFailed':
      case 'installFailed': {
        const message = failureText(state.code);
        return {
          tone: 'danger',
          title: state.kind === 'installFailed' ? c.installFailedTitle : c.downloadFailedTitle,
          body: refusalDetail ? `${message} ${refusalDetail}` : message,
        };
      }
      case 'needsPermission':
        return { tone: 'warning', title: c.needsPermissionTitle, body: updateCopy.notices.needsPermission };
      case 'readyAsk': {
        const stalled = getInstallStalled() ? updateCopy.notices.installDidntFinish : null;
        return stalled ? { tone: 'warning', title: c.installStalledTitle, body: stalled } : null;
      }
      default:
        return null;
    }
  })();

  return (
    <View style={s.cardBody}>
      {/* The size is shown before the tap, so a download on mobile data never starts unseen. */}
      {info && info.size > 0 ? <Caption>{formatBytes(info.size)}</Caption> : null}
      <Text style={s.label}>{c.whatsNew}</Text>
      <Text style={s.notesText}>{text || c.noNotes}</Text>
      {state.kind === 'downloading' && downloadStatus ? (
        <View style={s.progressBlock}>
          <ProgressBar
            progress={state.total > 0 ? Math.min(1, state.bytes / state.total) : 0}
            indeterminate={state.total <= 0}
            tone="download"
            accessibilityLabel={c.downloading}
          />
          <Text style={s.progressText}>{downloadStatus}</Text>
        </View>
      ) : null}
      {state.kind === 'installing' ? (
        <View style={s.installingRow} accessibilityLiveRegion="polite">
          <LoadingDots color={colors.textMuted} />
          <Text style={s.status}>{c.installing}</Text>
        </View>
      ) : null}
      {banner ? <Banner tone={banner.tone} title={banner.title} body={banner.body} /> : null}
      {(canInstall || state.kind === 'installing') && noticeTappable ? <Caption>{updateCopy.notices.restartWarning}</Caption> : null}
      {canInstall && firstUpdateAsks() ? <Caption>{updateCopy.hints.firstUpdate}</Caption> : null}
      {info && !signed ? <Caption>{c.unsigned}</Caption> : null}
      {recheckNote && canRecheck ? <Caption>{recheckNote}</Caption> : null}
    </View>
  );
}

function UpdateCardActions({
  state,
  onClose,
  onRecheckNote,
}: {
  state: UpdateState;
  onClose: () => void;
  onRecheckNote: (note: string | null) => void;
}) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const c = updateCopy.card;
  const rechecking = useRechecking();
  const router = useRouter();
  const failed = state.kind === 'downloadFailed' || state.kind === 'installFailed';
  const { blockedBy, waitingOnRule, canInstall, canDownload, canSkip, canRecheck } = cardFlags(state);

  // Reuses the settings-search focus param so the row that holds the download is scrolled to and highlighted.
  const openNetwork = () => {
    onClose();
    router.push({
      pathname: '/settings/network' as never,
      params: { focus: blockedBy === 'vpnOnly' ? 'network-vpn-only' : 'network-wifi-only' },
    });
  };
  const recheck = () => {
    onRecheckNote(null);
    void recheckNow().then((r) => {
      if (r === 'same') onRecheckNote(c.stillNewest);
      else if (r === 'failed') onRecheckNote(c.checkAgainFailed);
    });
  };
  const onLater = () => {
    if (failed) dismissFailure();
    onClose();
  };

  const primaryAction =
    state.kind === 'needsPermission' ? (
      <Button label={c.allowInstalls} fullWidth onPress={() => void openInstallPermission()} />
    ) : canInstall ? (
      <Button label={state.kind === 'installFailed' ? c.retry : c.install} fullWidth onPress={() => void installNow()} />
    ) : canDownload ? (
      <Button label={c.download} fullWidth onPress={() => void downloadNow()} />
    ) : state.kind === 'downloadFailed' && !dropsFind(state.code) ? (
      <Button label={c.retry} fullWidth onPress={() => void downloadNow()} />
    ) : failed && dropsFind(state.code) ? (
      <Button
        label={c.checkAgain}
        fullWidth
        onPress={() => {
          dismissFailure();
          onClose();
          void checkNow({ manual: true });
        }}
      />
    ) : waitingOnRule ? (
      <Button label={c.openNetwork} fullWidth onPress={openNetwork} />
    ) : null;

  return (
    <View style={s.actions}>
      {state.kind === 'needsPermission' && canInstall ? <Button label={c.install} variant="secondary" onPress={() => void installNow()} /> : null}
      {blockedBy && !waitingOnRule ? <Button label={c.openNetwork} variant="secondary" onPress={openNetwork} /> : null}
      {canRecheck ? (
        <Button label={c.checkAgain} variant="secondary" loading={rechecking} disabled={rechecking} onPress={recheck} />
      ) : null}
      {canSkip ? (
        <Button
          label={c.skip}
          variant="secondary"
          onPress={() => {
            skipThisVersion();
            onClose();
          }}
        />
      ) : null}
      {/* One main button, the one that moves this state on, with Later on its left; standalone Later when busy. */}
      {primaryAction ? (
        <ButtonPair>
          {primaryAction}
          <Button
            label={c.later}
            variant="secondary"
            fullWidth
            onPress={onLater}
          />
        </ButtonPair>
      ) : (
        <Button
          label={c.later}
          variant="secondary"
          fullWidth
          onPress={onLater}
        />
      )}
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    // A fixed width, so the button keeps its size (and the row text its width) while it shows the loading dots.
    checkNow: { width: touch.min * 3 },
    block: { padding: spacing.lg, gap: spacing.sm },
    label: { ...type.bodyStrong, fontSize: type.size.base, color: c.text },
    versionEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    versionText: { ...type.body, fontSize: type.size.base, color: c.textMuted },
    badge: { backgroundColor: c.accent, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
    badgeText: { ...type.bodyStrong, fontSize: type.size.sm, color: c.onAccent },
    cardBody: { gap: spacing.md },
    notesText: { ...type.body, fontSize: type.size.base, color: c.textMuted },
    progressBlock: { gap: spacing.sm },
    progressText: { ...type.mono, fontSize: type.size.md, color: c.text },
    installingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    status: { ...type.body, fontSize: type.size.base, color: c.text },
    actions: { gap: spacing.sm },
    dialogBody: { ...type.body, color: c.textMuted },
  });
