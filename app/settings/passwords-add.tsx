import React, { useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { PasswordBox } from 'maglev-engine';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { haptic } from '../../constants/haptics';
import { spacing } from '../../constants/theme';
import { useEngineActions } from '../../context/EngineContext';
import { Button, ButtonPair, TextField } from '../../components/ui';
import { NameField, PasswordField } from '../../components/passwords/PasswordField';
import { PasswordPage } from '../../components/passwords/PasswordPage';
import { useTell } from '../../components/passwords/useTell';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { failure } from '../../utils/passwords/errors';
import { useNewest } from '../../utils/passwords/useNewest';

/** Which box a refusal belongs to, so the words stand under it. */
const FIELD: Record<string, 'address' | 'name' | 'word'> = { PW_BAD_ADDRESS: 'address', PW_NOT_SECURE: 'address', PW_EXISTS: 'name', PW_EMPTY: 'word', PW_TOO_LONG: 'word' };

export default function AddPassword() {
  const router = useRouter();
  const { showNotice } = useEngineActions();
  const tell = useTell();
  const [address, setAddress] = useState('');
  const [username, setUsername] = useState('');
  const [typed, setTyped] = useState('');
  const [readable, setReadable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ field: string; text: string; existing?: string } | null>(null);
  const edit = (set: (t: string) => void) => (t: string) => {
    set(t);
    setWrong(null);
  };
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const reply = await api.passwordAdd({ address, username, password: typed });
    setBusy(false);
    if (reply.ok) {
      haptic('done');
      setTyped('');
      showNotice({ message: c.add.done }, 3000);
      return router.back();
    }
    const field = FIELD[reply.code];
    if (!field) return tell(reply, { retry: again });
    haptic('fail');
    const existing = reply.details?.id;
    setWrong({ field, text: failure(reply)?.text ?? c.unknownError, existing: typeof existing === 'string' ? existing : undefined });
  };
  const again = useNewest(() => void save());
  const openOther = () => {
    router.replace({ pathname: '/settings/passwords-entry', params: { id: wrong?.existing } } as never);
  };
  const at = (field: string) => (wrong?.field === field ? wrong.text : undefined);
  return (
    <PasswordPage title={c.add.title} footer={
      <>
        {wrong?.existing ? <Button fullWidth label={failure({ ok: false, code: 'PW_EXISTS' })?.label ?? ''} variant="secondary" onPress={openOther} /> : null}
        <ButtonPair>
          <Button fullWidth label={c.save} loading={busy} disabled={busy || !address.trim() || !typed} onPress={() => void save()} />
          <Button fullWidth label={c.cancel} variant="secondary" disabled={busy} onPress={() => router.back()} />
        </ButtonPair>
      </>
    }>
      <Stack.Screen options={{ headerShown: false }} />
      <PasswordBox secure={readable} style={{ gap: spacing.lg }}>
        <TextField mono label={c.add.address} placeholder={c.add.addressPlaceholder} help={c.add.addressHelp} error={at('address')} value={address} onChangeText={edit(setAddress)} keyboardType="url" autoComplete="off" importantForAutofill="no" />
        <NameField value={username} onChangeText={edit(setUsername)} error={at('name')} />
        <PasswordField value={typed} onChangeText={edit(setTyped)} error={at('word')} onReadable={setReadable} />
      </PasswordBox>
    </PasswordPage>
  );
}
