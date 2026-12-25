import React, { useEffect, useState } from 'react';
import { Text, ToastAndroid, View } from 'react-native';
import { PasswordBox, finishPhoneSignIn, type BrowserHttpAuthEvent, type MaglevBrowserRef } from 'maglev-engine';
import { spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { canRemember, type Login } from '../../utils/browser/httpAuth';
import { savedSignIns as logins } from '../../utils/browser/savedSignIns';
import { Button, ButtonPair, Dialog, ListRow, TextField, Toggle } from '../ui';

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

function LoginForm({ visible = true, site, initial, warning, onClose, submit, remove }: {
  /** False while Maglev is behind another app. The typed text stays. */
  visible?: boolean;
  site: Login | Challenge;
  initial?: Login;
  warning?: string;
  onClose(): void;
  submit(login: Login, remember: boolean): Promise<void>;
  remove?(): Promise<void>;
}) {
  const [username, setUsername] = useState(initial?.username ?? '');
  const [password, setPassword] = useState(initial?.password ?? '');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const { origin, realm } = site;
  const invalid = username.includes(':');
  // The phone's password app fills in a site's own question, never the sign-ins Maglev saved.
  const phoneFills = 'inCharge' in site && site.inCharge === 'phone';
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (confirm && remove) await remove();
      else await submit({ origin, realm, username, password }, remember);
    } catch {
      setError("Couldn't update this sign-in. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      visible={visible}
      // The prompt opens by itself, so there is no control to go back to.
      returnFocusRef={initial ? undefined : null}
      title={confirm ? 'Remove sign-in?' : initial ? 'Edit sign-in' : 'Sign in'}
      onClose={() => { if (!busy) onClose(); }}
      actions={
        <>
          {remove && !confirm ? <Button fullWidth label="Remove sign-in" variant="danger" disabled={busy} onPress={() => setConfirm(true)} /> : null}
          <ButtonPair>
            <Button fullWidth label={confirm ? 'Remove' : initial ? 'Save' : 'Sign in'} variant={confirm ? 'dangerFilled' : 'primary'} guardKey={confirm ? 'remove' : undefined}
              loading={busy} disabled={busy || (!confirm && (!username || invalid))} onPress={save} />
            <Button fullWidth label="Cancel" variant="secondary" disabled={busy} onPress={onClose} />
          </ButtonPair>
        </>
      }
    >
      <View style={{ gap: spacing.sm }}>
        <Note>{origin}</Note>
        {realm ? <Note lines={2}>Area: {realm}</Note> : null}
        {confirm ? <Note>Maglev will forget this password. The site may keep you signed in until you restart the app.</Note> : (
          <PasswordBox site={phoneFills ? origin : undefined} style={{ gap: spacing.sm }}>
            {warning ? <Note alert>{warning}</Note> : null}
            {!origin.startsWith('https://') ? <Note>This connection is not secure. Others may see your password.</Note> : null}
            <TextField label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false}
              autoComplete={phoneFills ? 'username' : 'off'} importantForAutofill={phoneFills ? 'yes' : 'no'} error={invalid ? "Use a username without a colon." : undefined} />
            <TextField label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none"
              autoComplete={phoneFills ? 'current-password' : 'off'} importantForAutofill={phoneFills ? 'yes' : 'no'} autoCorrect={false} />
            {!phoneFills && 'privateMode' in site && canRemember(site) ? (
              <ListRow title="Save sign-in" accessory={<Toggle value={remember} onValueChange={setRemember} accessibilityLabel="Save sign-in" />} />
            ) : null}
          </PasswordBox>
        )}
        {error ? <Note alert>{error}</Note> : null}
      </View>
    </Dialog>
  );
}

export function HttpAuthDialog({ visible, request, browser, close }: {
  visible: boolean;
  request: Challenge;
  browser: React.RefObject<MaglevBrowserRef | null>;
  close(): void;
}) {
  // Only one app fills in sign-ins. While it is the phone's, a sign-in Maglev saved stays unread.
  const phoneFills = request.inCharge === 'phone';
  const [prompt, setPrompt] = useState(phoneFills);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!visible || prompt) return;
    let live = true;
    logins.lookup(request).then(async (saved) => {
      if (!live) return;
      if (!saved) return setPrompt(true);
      await browser.current?.answerHttpAuth(request.id, saved.username, saved.password);
      if (live) close();
    }).catch(() => {
      if (live) {
        setFailed(true);
        setPrompt(true);
      }
    });
    return () => { live = false; };
  }, [request, browser, close, visible, prompt]);

  if (!prompt) return null;
  return (
    <LoginForm
      visible={visible}
      site={request}
      warning={failed ? "Couldn't read saved sign-ins." : !request.reuse ? 'The site rejected that sign-in. Try again.' : undefined}
      onClose={() => {
        browser.current?.answerHttpAuth(request.id, null, '').catch(() => {});
        if (phoneFills) void finishPhoneSignIn(false);
        close();
      }}
      submit={async (login, remember) => {
        const accepted = browser.current?.answerHttpAuth(request.id, login.username, login.password);
        close();
        if (accepted && remember && canRemember(request)) {
          await logins.saveIfAccepted(login, accepted).catch(() => {
            ToastAndroid.show("Couldn't save this sign-in.", ToastAndroid.LONG);
          });
        } else {
          const worked = await accepted;
          if (phoneFills) await finishPhoneSignIn(worked === true);
        }
      }}
    />
  );
}

export function SavedSignIns({ onClose }: { onClose(): void }) {
  const [rows, setRows] = useState<Login[]>();
  const [editing, setEditing] = useState<Login>();
  const [failed, setFailed] = useState(false);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    logins.list().then(setRows).catch(() => setFailed(true));
  }, []);
  const reload = async () => {
    setRows(await logins.list());
    setEditing(undefined);
  };
  const removeAll = async () => {
    setBusy(true);
    setError(false);
    try {
      await logins.removeAll();
      setRows([]);
      setFailed(false);
      setAsk(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  if (ask) return (
    <Dialog visible title="Remove all sign-ins?" onClose={() => { if (!busy) setAsk(false); }} actions={
      <ButtonPair>
        <Button fullWidth label="Remove all" variant="dangerFilled" guardKey="remove-all" loading={busy} disabled={busy} onPress={removeAll} />
        <Button fullWidth label="Cancel" variant="secondary" disabled={busy} onPress={() => setAsk(false)} />
      </ButtonPair>
    }>
      <Note>Maglev will forget every username and password saved for sites. You can save them again when a site asks.</Note>
      {error ? <Note alert>Couldn’t remove them. Try again.</Note> : null}
    </Dialog>
  );
  if (editing) return (
    <LoginForm site={editing} initial={editing} onClose={() => setEditing(undefined)}
      submit={async (login) => { await logins.save(login); await reload(); }}
      remove={async () => { await logins.remove(editing); await reload(); }} />
  );
  return (
    <Dialog visible title="Saved sign-ins" onClose={onClose} actions={
      failed ? (
        <ButtonPair>
          <Button fullWidth label="Remove all sign-ins" variant="dangerFilled" onPress={() => setAsk(true)} />
          <Button fullWidth label="Close" variant="secondary" onPress={onClose} />
        </ButtonPair>
      ) : <Button fullWidth label="Close" variant="secondary" onPress={onClose} />
    }>
      {failed ? <Note>Couldn’t read sign-ins. Close and try again. If it keeps failing, remove them all and save them again.</Note> : !rows ? <Note>Loading…</Note> : !rows.length ?
        <Note>No saved sign-ins. When a secure site asks for a username and password, turn on Save sign-in.</Note> :
        rows.map((login) => (
          <ListRow key={JSON.stringify([login.origin, login.realm])} title={login.origin}
            subtitle={[login.username, login.realm].filter(Boolean).join(' · ')} onPress={() => setEditing(login)} />
        ))}
    </Dialog>
  );
}
