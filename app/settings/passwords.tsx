import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Directory } from 'expo-file-system';
import { useWebViewAvailable, openWebViewSettings } from 'maglev-engine';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { haptic } from '../../constants/haptics';
import { spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { Banner, Button, ButtonPair, Dialog, ListRow, RadioCard, Toggle } from '../../components/ui';
import { Caption, Card, Section, SettingsPage } from '../../components/settings/SettingsParts';
import { UndoImport, type UndoCounts } from '../../components/passwords/UndoImport';
import { openScreenLockSettings, useTell } from '../../components/passwords/useTell';
import { ACTION_NOTICE_MS } from '../../utils/openFile';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { failure } from '../../utils/passwords/errors';
import { phoneAppName } from '../../utils/passwords/logic';
import { moveOldSignIns, usePasswordsStatus } from '../../utils/passwords/usePasswords';
import { pickerCancelled } from '../../utils/passwords/picker';
import type { Charge } from '../../utils/passwords/types';
import { decisionCopy } from '../../constants/decisionCopy';

/** Settings › Browser › Passwords: which app keeps them, and what Maglev has saved. */
export default function PasswordsSettings() {
  const router = useRouter();
  const { colors } = useTheme();
  const { showNotice } = useEngineActions();
  const tell = useTell();
  const { data: s, error, reload } = usePasswordsStatus();
  const hasWebView = useWebViewAvailable();
  const [ask, setAsk] = useState<'export' | 'unreadable' | null>(null);
  const [askCount, setAskCount] = useState(0);
  const [undo, setUndo] = useState<UndoCounts | null>(null);
  const askUnreadable = () => {
    haptic('warn');
    setAskCount((n) => n + 1);
    setAsk('unreadable');
  };
  const [busy, setBusy] = useState(false);
  /** An export that stopped and couldn't take its half file away. It stays on the page: that file has passwords in it. */
  const [half, setHalf] = useState<string | null>(null);
  useEffect(() => void moveOldSignIns(), []);
  const go = (page: string) => () => router.push(`/settings/${page}` as never);

  const choose = async (who: Charge) => {
    // Only a stored choice is one already. The one in charge by default would give way to a password app set on the phone later.
    if (who === s?.chosen) return;
    const reply = await api.passwordsSetCharge(who);
    if (!reply.ok) tell(reply, { retry: () => void choose(who) });
    void reload();
  };
  const setAsking = async (on: boolean) => {
    const reply = await api.passwordsSetAsking(on);
    if (!reply.ok) tell(reply, { retry: () => void setAsking(on) });
    void reload();
  };
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };
  const exportAll = () => run(async () => {
    let folder: string;
    try {
      folder = (await Directory.pickDirectoryAsync()).uri;
    } catch (e) {
      setAsk(null);
      if (!pickerCancelled(e)) tell({ ok: false, code: 'PW_EXPORT_FAILED' }, { pickFolder: () => setAsk('export') });
      return;
    }
    const reply = await api.passwordsExport(folder);
    setAsk(null);
    if (!reply.ok && reply.details?.leftBehind === true) {
      haptic('fail');
      return setHalf(failure(reply)?.text ?? c.unknownError);
    }
    if (!reply.ok) return tell(reply, { retry: () => setAsk('export'), pickFolder: () => setAsk('export') });
    haptic('done');
    showNotice({ message: c.export.done(reply.name, reply.count, reply.unopened) }, reply.unopened ? ACTION_NOTICE_MS : 6000);
  });

  const deleteUnreadable = (): Promise<void> => run(async () => {
    const reply = await api.passwordsClearUnreadable();
    setAsk(null);
    void reload();
    if (reply.ok) {
      haptic('done');
      showNotice({ message: c.page.unreadable.done }, 6000);
      return;
    }
    // They open again, so there is nothing to try again.
    if (reply.code === 'PW_CLEAR_CHANGED') return tell(reply);
    // Gone already: what is left to finish deletes no password, so it needs no second question.
    tell(reply, { retry: () => (reply.code === 'PW_CLEAR_PARTIAL' ? void deleteUnreadable() : askUnreadable()) });
  });

  const phone = s ? phoneAppName(s) : c.phoneApp;
  const onPhone = s?.inCharge === 'phone';
  const body = { ...type.body, fontSize: type.size.md, color: colors.textMuted };
  const why = s?.whyNot;
  const broken = why === 'PW_STORE_UNREADABLE';
  const known = error?.code === 'PW_NOT_AVAILABLE';

  return (
    <SettingsPage title={c.title}>
      <Stack.Screen options={{ headerShown: false }} />
      {error ? (
        <Banner tone="warning" title={known ? c.needsAndroid : c.page.busy.title} body={known ? undefined : c.page.busy.body}
          {...(known ? {} : { actionLabel: c.tryAgain, onAction: () => void reload() })} />
      ) : null}
      {why === 'PW_NO_SCREEN_LOCK' && !onPhone ? <Banner tone="warning" title={c.page.noLock.title} body={c.page.noLock.body} actionLabel={c.page.noLock.action} onAction={() => void openScreenLockSettings()} /> : null}
      {why === 'PW_OLD_WEBVIEW' && !onPhone ? <Banner tone="warning" title={c.page.oldWebView.title} body={c.page.oldWebView.body} actionLabel={c.page.oldWebView.action} onAction={() => void openWebViewSettings()} /> : null}
      {why === 'PW_BUSY' ? <Banner tone="warning" title={c.page.busy.title} body={c.page.busy.body} actionLabel={c.tryAgain} onAction={() => void reload()} /> : null}
      {broken ? <Banner tone="danger" title={c.page.unreadable.title} body={c.page.unreadable.body} actionLabel={c.tryAgain} onAction={() => void reload()}
        extraAction={<Button label={c.page.unreadable.delete} variant="danger" onPress={askUnreadable} />} /> : null}
      {s && s.lost > 0 && !broken ? <Banner tone="warning" title={c.page.lost(s.lost).title} body={c.page.lost(s.lost).body} actionLabel={c.page.lost(s.lost).action} onAction={go('passwords-saved')} /> : null}

      {half ? <Banner tone="danger" title={c.export.half} body={half} actionLabel={c.export.halfDone} onAction={() => setHalf(null)} /> : null}

      {s ? (
        <>
          <Section title={c.charge.section}>
            <View accessibilityRole="radiogroup" accessibilityLabel={c.charge.section} style={{ gap: spacing.sm }}>
              <RadioCard icon="smartphone" title={s.phoneApp.set ? phone : c.charge.noPhoneApp} description={s.phoneApp.set ? c.charge.phoneLine : c.charge.noPhoneLine}
                selected={onPhone} disabled={!s.phoneApp.set && !onPhone} onPress={() => void choose('phone')}
                accessibilityLabel={`${s.phoneApp.set ? phone : c.charge.noPhoneApp}. ${s.phoneApp.set ? c.charge.phoneLine : c.charge.noPhoneLine}`} />
              <RadioCard icon="lock" title={c.charge.maglev} description={c.charge.maglevLine} selected={!onPhone} onPress={() => void choose('maglev')}
                accessibilityLabel={`${c.charge.maglev}. ${c.charge.maglevLine}`} />
            </View>
            <Caption>{`${onPhone ? c.charge.phoneNow(phone) : c.charge.maglevNow}${s.chosen && hasWebView ? ` ${c.charge.nextPage}` : ''}`}</Caption>
          </Section>

          <Section title={c.page.section} caption={c.page.lockLine}>
            <Card>
              <ListRow title={c.page.asking} subtitle={onPhone ? c.page.askingPhone : c.page.askingLine} disabled={onPhone}
                accessory={<Toggle value={s.asking && !onPhone} disabled={onPhone} onValueChange={(on) => void setAsking(on)} accessibilityLabel={c.page.asking} />} />
              <ListRow icon="lock" title={c.page.saved} subtitle={s.oldClearSavedKnown === false ? undefined : onPhone && s.saved ? c.page.savedUnused(s.saved, phone) : c.page.savedCount(s.saved)} onPress={go('passwords-saved')} />
              <ListRow icon="download" title={c.page.import} subtitle={c.page.importLine} onPress={go('passwords-import')} />
              {s.undo ? <ListRow icon="undo" title={c.page.undoImport} subtitle={c.page.undoLine(s.undo.added, s.undo.replaced)} onPress={() => { haptic('warn'); setUndo(s.undo); }} /> : null}
              <ListRow icon="upload" title={c.page.export} subtitle={c.page.exportLine} disabled={!s.saved || broken} onPress={() => { haptic('warn'); setAsk('export'); }} />
              <ListRow icon="close" title={c.page.never} subtitle={s.oldClearSavedKnown === false ? undefined : c.page.neverCount(s.never)} onPress={go('passwords-never')} />
            </Card>
          </Section>
        </>
      ) : null}

      <UndoImport undo={undo} onAsk={setUndo} />
      <Dialog visible={ask === 'unreadable'} title={c.page.unreadable.askTitle} icon="warning" onClose={() => { if (!busy) setAsk(null); }} actions={
        <ButtonPair>
          <Button fullWidth label={c.page.unreadable.action} variant="dangerFilled" guardKey={`unreadable-${askCount}`} loading={busy} disabled={busy} onPress={() => void deleteUnreadable()} />
          <Button fullWidth label={decisionCopy.cancel.password} variant="secondary" disabled={busy} onPress={() => setAsk(null)} />
        </ButtonPair>
      }>
        <Text style={body}>{c.page.unreadable.askBody}</Text>
      </Dialog>
      <Dialog visible={ask === 'export'} title={c.export.title} icon="warning" onClose={() => { if (!busy) setAsk(null); }} actions={
        <ButtonPair>
          <Button fullWidth label={c.export.action} loading={busy} disabled={busy} onPress={() => void exportAll()} />
          <Button fullWidth label={decisionCopy.cancel.password} variant="secondary" disabled={busy} onPress={() => setAsk(null)} />
        </ButtonPair>
      }>
        <View style={{ gap: spacing.sm }}>
          <Text style={body}>{c.export.body}</Text>
          <Text style={body}>{c.export.spreadsheet}</Text>
          {s?.lost ? <Text style={body}>{c.export.lost(s.lost)}</Text> : null}
        </View>
      </Dialog>
    </SettingsPage>
  );
}
