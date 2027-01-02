import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, BackHandler, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { PasswordBox } from 'maglev-engine';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { haptic } from '../../constants/haptics';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { Banner, Button, ButtonPair, Dialog, EmptyBlock, IconButton, ListRow } from '../../components/ui';
import { Card } from '../../components/settings/SettingsParts';
import { NameField, PasswordField } from '../../components/passwords/PasswordField';
import { PasswordPage } from '../../components/passwords/PasswordPage';
import { useTell } from '../../components/passwords/useTell';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { failure } from '../../utils/passwords/errors';
import { backInFront, watchFocus } from '../../utils/passwords/front';
import { hostText } from '../../utils/passwords/logic';
import type { PasswordRow } from '../../utils/passwords/types';
import { useNewest } from '../../utils/passwords/useNewest';
import { usePasswordsList } from '../../utils/passwords/usePasswords';
import { useSecret } from '../../utils/passwords/useSecret';
import { onWindowFocus } from '../../utils/passwords/windowFocus';
import { decisionCopy } from '../../constants/decisionCopy';

type Edit = { ticket: string; username: string; password: string | null };

/** One saved password. The page opens without an unlock; showing, copying, changing and deleting each ask for it. */
export default function PasswordEntry() {
  const { id: raw } = useLocalSearchParams<{ id?: string }>();
  const id = typeof raw === 'string' ? raw : '';
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useEngineActions();
  const tell = useTell();
  const { data, error, reload } = usePasswordsList();
  const row = data?.entries.find((r) => r.id === id);
  const { secret, ask, hide } = useSecret(id);
  const [editing, setEditing] = useState<Edit | null>(null);
  const [asking, setAsking] = useState(false);
  const [askCount, setAskCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const askDelete = () => {
    haptic('warn');
    setAskCount((n) => n + 1);
    setAsking(true);
  };

  const show = () => ask(async () => {
    const reply = await api.passwordShow(id);
    if (reply.ok) return reply.password;
    tell(reply, { retry: () => void show(), edit: () => void edit() });
    return null;
  });
  const copyPassword = async () => {
    const reply = await api.passwordCopy(id);
    if (!reply.ok) return tell(reply, { retry: () => void copyPassword(), edit: () => void edit() });
    haptic('done');
    showNotice({ message: c.entry.passwordCopied }, 2500);
  };
  const edit = async () => {
    hide();
    const watch = watchFocus(onWindowFocus);
    try {
      const reply = await api.passwordEditBegin(id);
      if (!reply.ok) return tell(reply, { retry: () => void edit() });
      const here = await backInFront(AppState, Date.now, watch);
      if (!alive.current) return void api.passwordEditDrop(reply.ticket);
      setEditing({ ticket: reply.ticket, username: reply.username, password: here ? reply.password : null });
    } finally {
      watch.stop();
    }
  };
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const restore = async () => {
    hide();
    const reply = await api.passwordRestorePrevious(id);
    if (!reply.ok) return tell(reply, { retry: () => void restore() });
    showNotice({ message: c.entry.restored }, 3000);
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    const reply = await api.passwordDelete(id);
    setBusy(false);
    setAsking(false);
    if (!reply.ok) {
      if (reply.code === 'PW_WRITE_FAILED') setDeletePending(true);
      return tell(reply, { retry: askDelete });
    }
    setDeletePending(false);
    showNotice({ message: c.entry.deleted }, 3000);
    router.back();
  };

  if (editing && row) return <EditEntry start={editing} row={row} onRead={() => setEditing((e) => e && { ...e, password: null })} onClose={() => setEditing(null)} />;
  const title = row ? hostText(row.origin) : c.title;
  return (
    <PasswordPage title={title} footer={row ? (
      <ButtonPair>
        <Button fullWidth label={c.entry.edit} onPress={() => void edit()} />
        <Button fullWidth label={c.entry.delete} variant="ghostDanger" onPress={askDelete} />
      </ButtonPair>
    ) : !row && deletePending ? (
      <Button fullWidth label={c.tryAgain} onPress={askDelete} />
    ) : null}>
      <Stack.Screen options={{ headerShown: false }} />
      {error ? <EmptyBlock error icon="warning" title={c.page.busy.title} body={failure(error)?.text} primary={{ label: c.tryAgain, onPress: () => void reload() }} /> : null}
      {data && !row ? <EmptyBlock icon="lock" title={c.entry.gone.title} body={c.entry.gone.body} /> : null}
      {row ? (
        <>
          {row.lost ? <Banner tone="warning" title={c.list.erased} body={c.entry.lost} /> : null}
          <PasswordBox secure={secret !== null} style={styles.box}>
            <View style={styles.line}>
              <View style={styles.text}>
                <Text style={styles.label}>{c.username}</Text>
                <Text style={styles.value} selectable>{row.username || c.noName}</Text>
              </View>
              {row.username ? (
                <IconButton icon="copy" accessibilityLabel={c.entry.copyName} onPress={() => {
                  haptic('done');
                  void Clipboard.setStringAsync(row.username).then(() => showNotice({ message: c.entry.nameCopied }, 2500), () => {});
                }} />
              ) : null}
            </View>
            {row.lost ? null : (
              <View style={[styles.line, styles.next]}>
                <View style={styles.text}>
                  <Text style={styles.label}>{c.password}</Text>
                  <Text style={styles.value} accessibilityLabel={secret === null ? c.hidden : undefined}>{secret ?? c.dots}</Text>
                </View>
                <IconButton icon={secret === null ? 'eye' : 'eye-off'} selected={secret !== null} accessibilityLabel={secret === null ? c.showLabel : c.hideLabel} onPress={() => (secret === null ? void show() : hide())} />
                <IconButton icon="copy" accessibilityLabel={c.entry.copyPassword} onPress={() => void copyPassword()} />
              </View>
            )}
          </PasswordBox>
          {row.realm ? <Text style={styles.note} numberOfLines={3}>{c.area(row.realm)}</Text> : null}
          <Text style={styles.note}>{c.entry.usedOn(row.origin)}</Text>
          {row.hasPrevious ? <Card><ListRow icon="undo" title={c.entry.restore} subtitle={c.entry.restoreLine(row.worked)} onPress={() => void restore()} /></Card> : null}
        </>
      ) : null}
      <Dialog visible={asking} title={c.entry.deleteTitle} onClose={() => { if (!busy) setAsking(false); }} actions={
        <ButtonPair>
          <Button fullWidth label={decisionCopy.confirm.password} variant="dangerFilled" guardKey={`delete-${askCount}`} loading={busy} disabled={busy} onPress={() => void remove()} />
          <Button fullWidth label={decisionCopy.cancel.password} variant="secondary" disabled={busy} onPress={() => setAsking(false)} />
        </ButtonPair>
      }>
        <Text accessibilityLiveRegion="polite" style={styles.note}>{row ? c.entry.deleteBody(row.username || c.deleteWords.noName, row.host) : deletePending ? settingsBCopy.passwords.removeUnconfirmed : ''}</Text>
      </Dialog>
    </PasswordPage>
  );
}

/**
 * The password goes from the box when Maglev leaves the front, whatever was typed: its text started as the saved one, and
 * the eye would show it to whoever comes back. `onRead`: the box has it, so the page drops its own copy.
 */
function EditEntry({ start, row, onRead, onClose }: { start: Edit; row: PasswordRow; onRead(): void; onClose(): void }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { showNotice } = useEngineActions();
  const tell = useTell();
  const [username, setUsername] = useState(start.username);
  // Null: the saved one, not read into the box any more.
  const [typed, setTyped] = useState<string | null>(start.password);
  const touched = useRef(false);
  /** What is in the box started as the saved one and was only changed since: the eye would show most of it. */
  const ofSaved = useRef(true);
  /** Something typed was dropped. Said under the box, or Save would seem to take it. */
  const [cleared, setCleared] = useState(false);
  /** The unlock for a late save covers Maglev on older phones. That is no leave. */
  const saving = useRef(false);
  const [readable, setReadable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ field: 'name' | 'word'; text: string; existing?: string } | null>(null);
  useEffect(() => () => void api.passwordEditDrop(start.ticket), [start.ticket]);
  // Once, right after the box took it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onRead(), []);
  const empty = () => {
    if (touched.current) setCleared(true);
    ofSaved.current = false;
    touched.current = false;
    setTyped(null);
  };
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && !saving.current) empty();
    });
    // The recent apps keep Maglev "active". The notification shade looks the same, so a password of its own stays.
    const stop = onWindowFocus((focused) => {
      if (!focused && ofSaved.current && !saving.current) empty();
    });
    return () => {
      sub.remove();
      stop();
    };
  }, []);
  const help = row.lost ? c.entry.lost : cleared ? c.entry.cleared : c.entry.unchanged;
  // TalkBack reads the line only with the focus on the box, and nothing it is given while Maglev is behind is heard.
  useEffect(() => {
    if (!cleared) return;
    const say = () => AccessibilityInfo.announceForAccessibility(help);
    if (AppState.currentState === 'active') return say();
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      sub.remove();
      say();
    });
    return () => sub.remove();
  }, [cleared, help]);
  const change = (t: string) => {
    // One change leaves the start or the end of what was there, unless it was typed over as a whole.
    if (!t || !typed || (t[0] !== typed[0] && t.at(-1) !== typed.at(-1))) ofSaved.current = false;
    touched.current = t !== '';
    setTyped(t);
    setCleared(false);
    setWrong(null);
  };
  const close = useRef(onClose);
  close.current = onClose;
  // Back leaves the edit, not the password's page under it.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current();
      return true;
    });
    return () => sub.remove();
  }, []);
  const openOther = () => {
    onClose();
    router.replace({ pathname: '/settings/passwords-entry', params: { id: wrong?.existing } } as never);
  };
  const save = async () => {
    if (busy) return;
    // The new password that was typed is gone, so "Saved." would sound as if Maglev had it.
    const renamed = username !== start.username;
    if (cleared && !renamed) {
      showNotice({ message: c.entry.keptOld(false) }, 5000);
      return onClose();
    }
    setBusy(true);
    const wrote = touched.current;
    saving.current = true;
    const watch = watchFocus(onWindowFocus);
    const reply = await api.passwordEditSave(start.ticket, { username, password: wrote ? typed : null }).finally(() => {
      saving.current = false;
    });
    setBusy(false);
    if (!reply.ok && !(await backInFront(AppState, Date.now, watch))) empty();
    watch.stop();
    if (reply.ok) {
      haptic('done');
      if (cleared) showNotice({ message: c.entry.keptOld(renamed) }, 5000);
      else showNotice({ message: c.entry.saved }, 2500);
      return onClose();
    }
    if (reply.code !== 'PW_EXISTS' && reply.code !== 'PW_EMPTY' && reply.code !== 'PW_TOO_LONG') return tell(reply, { retry: again });
    haptic('fail');
    const other = reply.details?.id;
    setWrong({ field: reply.code === 'PW_EXISTS' ? 'name' : 'word', text: failure(reply)?.text ?? c.unknownError, existing: typeof other === 'string' ? other : undefined });
  };
  const again = useNewest(() => void save());
  return (
    <PasswordPage title={c.entry.editTitle} onBack={onClose} footer={
      <>
        {wrong?.existing ? <Button fullWidth label={failure({ ok: false, code: 'PW_EXISTS' })?.label ?? ''} variant="secondary" onPress={openOther} /> : null}
        <ButtonPair>
          <Button fullWidth label={c.save} loading={busy} disabled={busy || (row.lost && !typed)} onPress={() => void save()} />
          <Button fullWidth label={c.cancel} variant="secondary" disabled={busy} onPress={onClose} />
        </ButtonPair>
      </>
    }>
      <Stack.Screen options={{ headerShown: false }} />
      <PasswordBox secure={readable} style={{ gap: spacing.lg }}>
        <Text selectable style={{ ...type.body, fontSize: type.size.md, color: colors.text }}>{hostText(row.origin)}</Text>
        <NameField value={username} onChangeText={(t) => { setUsername(t); setWrong(null); }} error={wrong?.field === 'name' ? wrong.text : undefined} />
        <PasswordField value={typed ?? ''} placeholder={typed === null && !row.lost && !cleared ? c.dots : undefined} help={help} error={wrong?.field === 'word' ? wrong.text : undefined} onReadable={setReadable} onChangeText={change} />
      </PasswordBox>
      <Text style={{ ...type.body, fontSize: type.size.sm, color: colors.textMuted }}>{c.entry.editLine}</Text>
    </PasswordPage>
  );
}

const makeStyles = (t: ThemeColors) =>
  StyleSheet.create({
    box: { borderWidth: 1, borderColor: t.border, borderRadius: radius.lg, backgroundColor: t.surface },
    line: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 60, paddingLeft: spacing.lg, paddingRight: spacing.xs, paddingVertical: spacing.sm },
    next: { borderTopWidth: 1, borderTopColor: t.border },
    text: { flex: 1, minWidth: 0 },
    label: { ...type.body, fontSize: type.size.sm, color: t.textMuted },
    value: { ...type.body, fontSize: type.size.base, color: t.text },
    note: { ...type.body, fontSize: type.size.md, color: t.textMuted },
  });
