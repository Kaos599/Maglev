import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { PasswordBox, finishPhoneSignIn, type BrowserHttpAuthEvent, type MaglevBrowserRef } from 'maglev-engine';
import { useRouter } from 'expo-router';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { failure } from '../../utils/passwords/errors';
import { accountLine, chargeName, hostText, splitNames } from '../../utils/passwords/logic';
import type { FillName, PasswordBrowser, PasswordFailure } from '../../utils/passwords/types';
import { usePasswordsStatus } from '../../utils/passwords/usePasswords';
import { NameField, PasswordField } from '../passwords/PasswordField';
import { useTell } from '../passwords/useTell';
import { Button, ButtonPair, Dialog, ListRow, Toggle } from '../ui';

type Challenge = Exclude<BrowserHttpAuthEvent, { cancelled: true }>;

/** `alert` is spoken when it appears. `lines` caps text the site wrote. */
function Note({ children, alert = false, lines }: { children: React.ReactNode; alert?: boolean; lines?: number }) {
  const { colors } = useTheme();
  return (
    <Text
      numberOfLines={lines}
      accessibilityRole={alert ? 'alert' : undefined}
      accessibilityLiveRegion={alert ? 'assertive' : 'none'}
      style={{ ...type.body, fontSize: type.size.md, color: colors.textMuted }}
    >
      {children}
    </Text>
  );
}

/**
 * A site that asks for a name and password in a small box (HTTP sign-in). It follows who is in charge: the phone's app is
 * told the site and Maglev offers nothing, or Maglev shows its saved names and can save. A saved one is answered by Kotlin
 * after an unlock and never comes through here.
 */
export function HttpAuthDialog({ visible, request, browser, close }: {
  /** False while Maglev is behind another app. The typed text stays. */
  visible: boolean;
  request: Challenge;
  browser: React.RefObject<MaglevBrowserRef | null>;
  close(): void;
}) {
  const { origin, realm } = request;
  const phoneFills = request.inCharge === 'phone';
  const router = useRouter();
  const { showNotice } = useEngineActions();
  const tell = useTell();
  const { data: status } = usePasswordsStatus();
  const [names, setNames] = useState<FillName[]>([]);
  const [canSave, setCanSave] = useState(false);
  const [username, setUsername] = useState('');
  const [typed, setTyped] = useState('');
  const [readable, setReadable] = useState(false);
  const [keep, setKeep] = useState(false);
  // An answer is on its way: the box is out of sight, and comes back when nothing was sent after all.
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [firstLine, setFirstLine] = useState(false);
  const invalid = username.includes(':');
  const secure = origin.startsWith('https://');
  const view = () => browser.current as unknown as PasswordBrowser | null;

  useEffect(() => {
    if (phoneFills) return;
    let live = true;
    void api.passwordsForSite(origin).then((r) => {
      if (!live || !r.ok) return;
      // The same area first: it is part of what makes an account.
      setNames(splitNames([...r.names].sort((a, b) => Number(b.realm === realm) - Number(a.realm === realm))));
      setCanSave(r.canSave);
    });
    return () => { live = false; };
  }, [origin, realm, phoneFills]);
  useEffect(() => {
    if (!status?.firstLine || firstLine) return;
    setFirstLine(true);
    void api.passwordsLineShown();
  }, [status?.firstLine, firstLine]);

  /** True when the box is done with. A prompt that was closed, or a store that didn't open, sent nothing: the box stays. */
  const settled = (reply: Awaited<ReturnType<PasswordBrowser['answerHttpAuth']>> | undefined, wanted: boolean) => {
    if (reply && typeof reply === 'object' && 'code' in reply) {
      setWaiting(false);
      setError(failure(reply as PasswordFailure)?.text ?? '');
      return false;
    }
    if (wanted && reply && typeof reply === 'object' && reply.accepted) {
      if (reply.saved) showNotice({ message: reply.saved === 'updated' ? c.offer.updated : reply.saved === 'same' ? c.offer.same : c.offer.saved }, 3000);
      else if (reply.saveCode) tell({ ok: false, code: reply.saveCode });
      else showNotice({ message: c.box.notSaved }, 5000);
    }
    close();
    return true;
  };
  const signIn = async () => {
    if (waiting) return;
    setWaiting(true);
    setError('');
    const wanted = keep && canSave && !request.privateMode;
    const reply = await view()?.answerHttpAuth(request.id, username, typed, wanted);
    if (phoneFills) await finishPhoneSignIn(reply === true || (typeof reply === 'object' && 'accepted' in reply && reply.accepted));
    settled(reply, wanted);
  };
  const signInSaved = async (entryId: string) => {
    if (waiting) return;
    setWaiting(true);
    setError('');
    settled(await view()?.answerHttpAuthSaved(request.id, entryId), false);
  };
  const cancel = () => {
    void view()?.answerHttpAuth(request.id, null, '', false).catch(() => {});
    if (phoneFills) void finishPhoneSignIn(false);
    close();
  };

  return (
    <Dialog
      visible={visible && !waiting}
      // The box opens by itself, so there is no control to go back to.
      returnFocusRef={null}
      title={c.box.title(hostText(origin))}
      onClose={cancel}
      actions={
        <ButtonPair>
          <Button fullWidth label={c.box.signIn} disabled={waiting || !username || invalid} onPress={() => void signIn()} />
          <Button fullWidth label={c.cancel} variant="secondary" disabled={waiting} onPress={cancel} />
        </ButtonPair>
      }
    >
      <PasswordBox secure={readable} site={phoneFills ? origin : undefined} style={{ gap: spacing.sm }}>
        {realm ? <Note lines={2}>{c.area(realm)}</Note> : null}
        {!secure ? <Note>{c.box.notSecure}</Note> : null}
        {!request.reuse ? <Note alert>{c.box.refused}</Note> : null}
        {firstLine && status ? (
          <View style={{ gap: spacing.xs }}>
            <Note>{c.charge.line(chargeName(status))}</Note>
            <Button label={c.charge.change} variant="ghost" onPress={() => { cancel(); router.push('/settings/passwords' as never); }} />
          </View>
        ) : null}
        {phoneFills ? null : names.map((x) => (
          <ListRow key={x.id} icon="lock" title={accountLine(x)} subtitle={x.lost ? c.list.erased : c.box.saved} disabled={x.lost || waiting} onPress={() => void signInSaved(x.id)} />
        ))}
        <NameField onSurface phoneFills={phoneFills} value={username} onChangeText={setUsername} error={invalid ? c.box.colon : undefined} />
        <PasswordField onSurface phoneFills={phoneFills} value={typed} onChangeText={setTyped} onReadable={setReadable} />
        {!phoneFills && canSave && !request.privateMode ? (
          <ListRow title={c.box.save} subtitle={names.length ? c.box.saveLine : undefined} accessory={<Toggle value={keep} onValueChange={setKeep} accessibilityLabel={c.box.save} />} />
        ) : null}
        {error ? <Note alert>{error}</Note> : null}
      </PasswordBox>
    </Dialog>
  );
}
