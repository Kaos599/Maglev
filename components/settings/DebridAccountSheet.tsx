import { afterSheetCloses } from '../browser/FloatingSheet';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import { maglevEngine } from 'maglev-engine';
import type { DebridAccount, DebridConnectStart, DebridService, DebridSignInId, EngineErrorCode } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { haptic } from '../../constants/haptics';
import { debridSettingsCopy as settingsCopy, debridSheetCopy as copy } from '../../constants/debridSettingsCopy';
import { accountCheckCopy, DEBRID_NAMES, debridErrorCopy } from '../../utils/debridCopy';
import { activeJobCount, isFreeTorBox, planText } from '../../utils/debridAccounts';
import { Banner, Button, ButtonPair, Sheet, TextField } from '../ui';
import { useCopied } from '../motion';
import { copiedCopy } from '../../constants/copy';
import { decisionCopy } from '../../constants/decisionCopy';

type View_ = 'start' | 'code' | 'key' | 'connected';
type SignInAttempt = { service: DebridService; id: DebridSignInId };

type Problem = 'expired' | 'denied' | 'network' | 'refused' | null;

const DEFAULT_POLL_SEC = 5;

/**
 * Services with no sign-in to offer from here, only a pasted API key: Offcloud has none on its website for apps, and
 * Premiumize's OAuth device code needs a registered client id, and Debrid-Link uses a personal API key.
 */
const KEY_ONLY: ReadonlySet<DebridService> = new Set<DebridService>(['offcloud', 'premiumize', 'debridlink']);

/** Active sheet instances so a deferred disconnect notice never appears under a newly opened sheet. */
const openSheetTokens = new Set<object>();

/**
 * One debrid account: connect (sign in on the service's site with a short code or PIN, or paste a key), see the account,
 * and disconnect. The key is never held here except while a pasted one is on its way to `debridSaveKey`; a sign-in
 * answers with a name only, the service's key goes straight to the key store.
 * Closing the sheet drops a sign-in in progress. Disconnect asks first, and says how many transfers stop.
 */
export function DebridAccountSheet({
  visible,
  service,
  account,
  vpnOnly,
  onClose,
  onChanged,
}: {
  visible: boolean;
  service: DebridService;
  /** What the page knows about this service; `null` before it has loaded. */
  account: DebridAccount | null;
  /** "Only download over a VPN" is on: a service that refuses this network needs other words. */
  vpnOnly: boolean;
  onClose: () => void;
  /** The account changed (connected or disconnected): the page reloads. */
  onChanged: () => void;
}) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useEngineActions();
  const name = DEBRID_NAMES[service];
  const [codeCopied, flashCode] = useCopied();
  const word = copy.codeWord[service];

  const limits = service === 'premiumize' ? copy.limits(account?.limitUsed, account?.boosterPoints) : '';
  const checking = !!account?.connected && account.state === 'checking';
  // The user chose to sign in again instead of waiting for the check of the saved key.
  const [replacing, setReplacing] = useState(false);
  // Every open starts on the check again, not on a sign-in left behind.
  useEffect(() => setReplacing(false), [visible]);
  const sheetToken = useRef({});
  const noticeEpoch = useRef(0);
  useEffect(() => {
    const token = sheetToken.current;
    if (visible) {
      noticeEpoch.current++;
      openSheetTokens.add(token);
    } else {
      openSheetTokens.delete(token);
    }
    return () => {
      openSheetTokens.delete(token);
    };
  }, [visible]);
  const [asking, setAsking] = useState(false);
  const askInFlight = useRef(false);
  // An account Maglev is still checking is not signed out: the sheet shows it, and Disconnect works.
  const connected = !!account?.connected && account.state !== 'sign_in' && !(checking && replacing);
  const checkProblem = checking && account.checkError ? accountCheckCopy(account.checkError, service, { vpnOnly }) : null;
  const [view, setView] = useState<View_>('start');
  const [session, setSession] = useState<(DebridConnectStart & { attempt: SignInAttempt }) | null>(null);
  const [attempt, setAttempt] = useState<SignInAttempt | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [problemText, setProblemText] = useState<string | null>(null);
  const [connectedBanner, setConnectedBanner] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [disconnectError, setDisconnectError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setRenderedKey] = useState('');
  const keyDraft = useRef('');
  const setKey = useCallback((value: string) => {
    keyDraft.current = value;
    setRenderedKey(value);
  }, []);
  const [moving, setMoving] = useState(false);
  const handoff = useRef<object | null>(null);
  const [confirm, setConfirm] = useState<{ jobs: number } | null>(null);
  const disconnectInFlight = useRef(false);
  // A sign-in that is open. Closing the sheet, or a new start, ends the previous one.
  const live = useRef<SignInAttempt | null>(null);
  const generation = useRef(0);
  const opening = useMemo(() => ({ visible, confirm, service, attempt, view, connected }),
    [visible, confirm, service, attempt, view, connected]);
  const committedOpening = useRef<typeof opening | null>(null);
  const ownsOpening = () => committedOpening.current === opening && !handoff.current;

  const cancelSession = useCallback(() => {
    const current = live.current;
    if (current && current.service !== service) return;
    generation.current++;
    live.current = null;
    if (current) void maglevEngine.debridConnectCancel(current.service, current.id);
  }, [service]);

  // Queued actions belong to the modal that displayed them until a replacement commits.
  useLayoutEffect(() => {
    if (!opening.visible) return;
    committedOpening.current = opening;
    return () => { committedOpening.current = null; };
  }, [opening]);

  useLayoutEffect(() => {
    setMoving(false);
    setConnectedBanner(false);
    setCodeError(null);
    setDisconnectError(null);
    return () => { handoff.current = null; };
  }, [visible, service]);
  const moveToConfirm = (next: typeof confirm) => {
    if (!ownsOpening() || handoff.current) return;
    setDisconnectError(null);
    const ticket = {};
    handoff.current = ticket;
    setMoving(true);
    afterSheetCloses(() => {
      if (handoff.current !== ticket) return;
      handoff.current = null;
      if (ownsOpening()) setConfirm(next);
      setMoving(false);
    });
  };

  const close = () => {
    if (!ownsOpening() || confirm) return;
    committedOpening.current = null;
    cancelSession();
    onClose();
  };

  useEffect(() => () => cancelSession(), [cancelSession]);

  // Every open starts on the right view; closing drops the sign-in and forgets a half-typed key.
  useEffect(() => {
    if (visible) {
      setView(connected ? 'connected' : 'start');
      setProblem(null);
      setProblemText(null);
      setSession(null);
      setKey('');
      setBusy(false);
      setConfirm(null);
    } else {
      cancelSession();
      setKey('');
    }
    // `connected` is read once per open; a later change is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // An account update can arrive while a different sign-in is still awaiting validation.
  useLayoutEffect(() => {
    if (!visible) return;
    if (connected && view !== 'connected') {
      if (live.current) {
        cancelSession();
        setBusy(false);
      }
      setSession(null);
      setKey('');
      setProblem(null);
      setProblemText(null);
      setCodeError(null);
      setView('connected');
    } else if (!connected && view === 'connected') {
      setConnectedBanner(false);
      setView('start');
    }
  }, [connected, view, visible, cancelSession, setKey]);

  const fail = useCallback(
    (code: EngineErrorCode | string) => {
      setCodeError(null);
      if (code === 'DEBRID_CONFIRM' || code === 'DEBRID_NETWORK_REFUSED' || code === 'DEBRID_ACCOUNT_CLOSED') {
        const c = code === 'DEBRID_NETWORK_REFUSED' ? accountCheckCopy(code, service, { vpnOnly }) : debridErrorCopy(code, service);
        setProblem('refused');
        setProblemText(`${c.title}. ${c.body}`);
      } else {
        setProblem('network');
        setProblemText(null);
      }
    },
    [service, vpnOnly],
  );

  const start = async () => {
    if (!ownsOpening() || confirm || connected) return;
    haptic('tap');
    cancelSession();
    const current = { service, id: randomUUID() };
    live.current = current;
    setAttempt(current);
    setSession(null);
    setBusy(true);
    setProblem(null);
    setCodeError(null);
    const res = await maglevEngine.debridConnectStart(service, current.id);
    if (live.current !== current) return;
    setBusy(false);
    if (!res.ok) {
      live.current = null;
      return fail(res.code);
    }
    setSession({ ...res, attempt: current });
    setView('code');
  };

  // Poll at the service's interval while the code is on screen. A poll answers one of four states; nothing is saved
  // until the service gives a key, and the key stays in native code.
  useEffect(() => {
    if (!visible || view !== 'code' || !session || problem) return;
    const current = session.attempt;
    if (current.service !== service) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (stop || live.current !== current) return;
      const res = await maglevEngine.debridConnectPoll(current.service, current.id);
      if (stop || live.current !== current) return;
      if (!res.ok) {
        live.current = null;
        return fail(res.code);
      }
      if (res.state === 'connected') {
        live.current = null;
        setCodeError(null);
        setConnectedBanner(true);
        onChanged();
        return;
      }
      if (res.state === 'expired' || res.state === 'denied') {
        live.current = null;
        setCodeError(null);
        setProblem(res.state);
        return;
      }
      timer = setTimeout(() => void tick(), Math.max(1, session.intervalSec || DEFAULT_POLL_SEC) * 1000);
    };
    timer = setTimeout(() => void tick(), Math.max(1, session.intervalSec || DEFAULT_POLL_SEC) * 1000);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [visible, view, session, problem, service, onChanged, fail]);

  const copyCode = async () => {
    if (!session) return;
    setCodeError(null);
    try {
      await Clipboard.setStringAsync(session.userCode);
      haptic('done');
      // The button turns into a check, so there is no toast.
      flashCode(copiedCopy.code(word));
    } catch {
      setCodeError(copy.copyFailed);
    }
  };
  const openService = () => {
    if (!session) return;
    setCodeError(null);
    haptic('tap');
    Linking.openURL(session.verifyUrl).catch(() => setCodeError(copy.openFailed(name)));
  };

  const saveKey = async () => {
    if (!ownsOpening() || confirm || connected || keyDraft.current !== key) return;
    const k = key.trim();
    if (!k || busy || live.current) return;
    generation.current++;
    const current = { service, id: randomUUID() };
    live.current = current;
    setAttempt(current);
    haptic('commit');
    setBusy(true);
    setProblem(null);
    const res = await maglevEngine.debridSaveKey(service, k, current.id);
    if (live.current !== current) return;
    live.current = null;
    setBusy(false);
    if (!res.ok) {
      if (res.code === 'CANCELLED') return;
      haptic('fail');
      if (res.code === 'DEBRID_SIGN_IN') {
        setProblem('refused');
        setProblemText(copy.keyRefused(name));
      } else fail(res.code);
      return;
    }
    setKey('');
    setConnectedBanner(true);
    onChanged();
  };

  const checkAgain = async () => {
    if (!ownsOpening() || confirm || askInFlight.current) return;
    haptic('tap');
    setConnectedBanner(false);
    askInFlight.current = true;
    setAsking(true);
    await maglevEngine.debridRefreshAccount(service);
    askInFlight.current = false;
    setAsking(false);
    onChanged();
  };
  const signInAgain = () => {
    if (!ownsOpening() || confirm) return;
    haptic('tap');
    setConnectedBanner(false);
    setReplacing(true);
  };

  const askDisconnect = async () => {
    if (!ownsOpening() || confirm) return;
    haptic('warn');
    setConnectedBanner(false);
    const ticket = generation.current;
    const jobs = await activeJobCount(service);
    if (ownsOpening() && ticket === generation.current) moveToConfirm({ jobs });
  };
  const disconnect = async () => {
    if (!ownsOpening() || !confirm || busy || disconnectInFlight.current) return;
    disconnectInFlight.current = true;
    cancelSession();
    const ticket = generation.current;
    const epoch = noticeEpoch.current;
    const jobs = confirm.jobs;
    setDisconnectError(null);
    setBusy(true);
    const res = await maglevEngine.debridDisconnect(service);
    disconnectInFlight.current = false;
    if (ticket !== generation.current) return;
    committedOpening.current = null;
    setBusy(false);
    if (!res.ok) {
      setConfirm({ jobs });
      if (res.code === 'CANCELLED') return;
      haptic('fail');
      setDisconnectError(copy.disconnectFailed);
      return;
    }
    setConfirm(null);
    onChanged();
    onClose();
    const message = jobs > 0 ? copy.stopped(jobs, name) : copy.disconnected(name);
    afterSheetCloses(() => {
      if (noticeEpoch.current !== epoch || openSheetTokens.size > 0) return;
      showNotice({ message }, 4000);
    });
  };

  const onBack = () => {
    if (!ownsOpening() || confirm) return;
    cancelSession();
    setBusy(false);
    setKey('');
    setProblem(null);
    setCodeError(null);
    setSession(null);
    setView('start');
  };

  const showKey = () => {
    if (!ownsOpening() || confirm || connected || busy || live.current) return;
    setProblem(null);
    setView('key');
  };

  const closeConfirm = () => {
    if (!ownsOpening() || !confirm || busy || disconnectInFlight.current) return;
    moveToConfirm(null);
  };

  const problemLine =
    problem === 'expired'
      ? copy.expired(word)
      : problem === 'denied'
        ? copy.denied(name)
        : problem === 'network'
          ? copy.noNetwork(name)
          : problem === 'refused'
            ? problemText
            : null;

  const title = view === 'connected' ? name : copy.connectTitle(name);
  const signedOut = !!account?.connected && account.state === 'sign_in';

  return (
    <>
      <Sheet visible={visible && !moving && !confirm} onClose={close} title={title}>
        <View style={s.body}>
          {view === 'start' ? (
            <>
              <Text style={s.text}>
                {signedOut ? copy.signedOutBody(name) : KEY_ONLY.has(service) ? copy.connectBodyKeyOnly(name) : copy.connectBody(name)}
              </Text>
              {problemLine ? <Text style={s.problem} accessibilityLiveRegion="polite">{problemLine}</Text> : null}
              {signedOut ? <Button label={copy.disconnect} variant="danger" onPress={() => void askDisconnect()} /> : null}
              {KEY_ONLY.has(service) ? (
                <ButtonPair>
                  <Button label={copy.pasteKeyButton} fullWidth onPress={showKey} disabled={busy} />
                  <Button label={copy.cancel} variant="secondary" fullWidth onPress={close} />
                </ButtonPair>
              ) : (
                <>
                  <Button label={copy.pasteKeyButton} variant="secondary" onPress={showKey} disabled={busy} />
                  <ButtonPair>
                    <Button label={copy.signInButton(name)} fullWidth onPress={() => void start()} loading={busy} />
                    <Button label={copy.cancel} variant="secondary" fullWidth onPress={close} />
                  </ButtonPair>
                </>
              )}
            </>
          ) : null}

          {view === 'code' && session ? (
            <>
              {codeError ? <Banner tone="danger" title={codeError} /> : null}
              <Text style={s.text}>{copy.openBody(name, word)}</Text>
              <Text selectable style={s.code} accessibilityLabel={`${word} ${session.userCode.split('').join(' ')}`}>
                {session.userCode}
              </Text>
              {problemLine ? (
                <>
                  <Text style={s.problem} accessibilityLiveRegion="polite">{problemLine}</Text>
                  <ButtonPair>
                    <Button label={problem === 'expired' ? copy.newCode(word) : copy.tryAgain} fullWidth onPress={() => void start()} loading={busy} />
                    <Button label={copy.back} variant="secondary" fullWidth onPress={onBack} />
                  </ButtonPair>
                </>
              ) : (
                <>
                  <Text style={s.muted}>
                    {word === 'PIN' ? copy.footerPin : copy.footer(Math.max(1, Math.round((session.expiresInSec || 600) / 60)))}
                  </Text>
                  <Button label={copy.copyButton(word)} icon={codeCopied ? 'check' : 'copy'} variant="secondary" onPress={() => void copyCode()} />
                  <ButtonPair>
                    <Button label={copy.openButton(name)} icon="external" fullWidth onPress={openService} />
                    <Button label={copy.back} variant="secondary" fullWidth onPress={onBack} />
                  </ButtonPair>
                </>
              )}
            </>
          ) : null}

          {view === 'key' ? (
            <>
              <TextField
                label={copy.keyLabel}
                help={copy.keyHelp[service]}
                error={problem === 'refused' || problem === 'network' ? (problemLine ?? undefined) : undefined}
                value={key}
                editable={!busy}
                onChangeText={(t) => {
                  if (!ownsOpening() || busy || live.current) return;
                  setKey(t);
                  if (problem) setProblem(null);
                }}
                mono
                onSurface
                secureTextEntry
                onSubmitEditing={() => void saveKey()}
                returnKeyType="done"
              />
              <ButtonPair>
                <Button label={copy.connect} fullWidth onPress={() => void saveKey()} loading={busy} disabled={!key.trim()} />
                <Button label={copy.back} variant="secondary" fullWidth onPress={onBack} disabled={busy} />
              </ButtonPair>
            </>
          ) : null}

          {view === 'connected' && account ? (
            <>
              {connectedBanner ? <Banner tone="success" title={copy.connected(name)} /> : null}
              {checkProblem ? (
                <>
                  <Text style={s.problem} accessibilityLiveRegion="polite">{checkProblem.title}</Text>
                  <Text style={s.text}>{checkProblem.body}</Text>
                </>
              ) : checking ? (
                <Text style={s.text}>{copy.checkingBody(name)}</Text>
              ) : null}
              <View style={s.lines}>
                {account.name ? <Text style={s.text}>{copy.linesName(account.name)}</Text> : null}
                {limits ? <Text style={s.text}>{limits}</Text> : null}
                {planText(account) ? <Text style={s.text}>{planText(account)}</Text> : null}
              </View>
              {isFreeTorBox(account) ? <Text style={s.text}>{settingsCopy.torboxFreeNote}</Text> : null}
              <Button label={copy.disconnect} variant="danger" onPress={() => void askDisconnect()} />
              {checking ? (
                <>
                  <Button label={copy.signInAgain} variant="secondary" onPress={signInAgain} />
                  <ButtonPair>
                    <Button label={copy.checkAgain} fullWidth onPress={() => void checkAgain()} loading={asking} />
                    <Button label={copy.close} variant="secondary" fullWidth onPress={close} />
                  </ButtonPair>
                </>
              ) : null}
            </>
          ) : null}
        </View>
      </Sheet>

      <Sheet visible={visible && !moving && !!confirm} onClose={closeConfirm} title={copy.disconnectTitle(name)}>
        <View style={s.body}>
          {disconnectError ? <Banner tone="danger" title={disconnectError} /> : null}
          <Text style={s.text}>{copy.disconnectBody(name)}</Text>
          {confirm && confirm.jobs > 0 ? <Text style={s.text}>{copy.disconnectJobs(confirm.jobs, name)}</Text> : null}
          <ButtonPair>
            <Button
              label={decisionCopy.confirm.debridAccount}
              variant="dangerFilled"
              fullWidth
              guardKey={confirm ? `${service}:${confirm.jobs}` : undefined}
              onPress={() => void disconnect()}
              loading={busy}
            />
            <Button label={decisionCopy.cancel.debridAccount} variant="secondary" fullWidth onPress={closeConfirm} disabled={busy} />
          </ButtonPair>
        </View>
      </Sheet>
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.md, paddingBottom: spacing.lg },
    lines: { gap: spacing.xs },
    text: { ...type.body, fontSize: type.size.base, color: c.text },
    muted: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    problem: { ...type.body, fontSize: type.size.base, color: c.danger },
    code: {
      ...type.mono,
      fontSize: type.size.display,
      color: c.text,
      letterSpacing: 4,
      textAlign: 'center',
      minHeight: touch.min,
      paddingVertical: spacing.md,
      backgroundColor: c.surface,
      borderColor: c.border,
      borderWidth: 1,
      borderRadius: radius.md,
    },
  });
