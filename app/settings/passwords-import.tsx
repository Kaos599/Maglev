import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { joinList } from '../../constants/joinedListCopy';
import { formatGroupedNumber } from '../../utils/i18n/locale.ts';
import { haptic } from '../../constants/haptics';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { Banner, Button, ButtonPair, EmptyBlock, ListRow, LoadingDots, SegmentedControl } from '../../components/ui';
import { Card } from '../../components/settings/SettingsParts';
import { PasswordPage } from '../../components/passwords/PasswordPage';
import { UndoImport, type UndoCounts } from '../../components/passwords/UndoImport';
import { openScreenLockSettings, useTell } from '../../components/passwords/useTell';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { failure } from '../../utils/passwords/errors';
import { accountLine, fileTotal, hostText, importCount, importFacts, leftOutLines, leftOutTotal } from '../../utils/passwords/logic';
import type { Differs, FileDeleted, ImportPreview, ImportResult, PasswordFailure } from '../../utils/passwords/types';

const words = c.import;
/** Rows drawn when a list is opened. The count above it is always the whole. */
const SHOWN = 100;

type Picked = { name: string };
type Step =
  | { at: 'pick' }
  | { at: 'reading' }
  | { at: 'refused'; reply: PasswordFailure }
  | { at: 'look'; file: Picked; preview: ImportPreview; changed: boolean }
  | { at: 'working'; file: Picked; preview: ImportPreview; changed: boolean }
  | { at: 'done'; file: Picked; importId: string; result: ImportResult }
  | { at: 'file'; result: FileDeleted | 'kept' };

/** Import: pick a file, see what is in it, add all of it or nothing, then offer to delete the file. */
export default function ImportPasswords() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const tell = useTell();
  const [step, setStep] = useState<Step>({ at: 'pick' });
  const [differs, setDiffers] = useState<Differs>('keep');
  const [open, setOpen] = useState<'differs' | 'leftOut' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [undo, setUndo] = useState<UndoCounts | null>(null);
  const live = useRef(true);
  const waiting = useRef<string | null>(null);
  const picking = useRef(false);

  // The rows and the address of the file wait in Kotlin, after the import too, so the file can still be deleted.
  // They go when the page closes or another file is picked.
  const drop = () => {
    if (waiting.current) void api.passwordsImportDrop(waiting.current);
    waiting.current = null;
  };
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      drop();
    };
  }, []);

  const pick = async () => {
    if (picking.current) return;
    picking.current = true;
    try {
      // No copy: Kotlin reads the file where it is, so no second one with every password is left in the cache.
      const res = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', 'application/json', 'text/plain', '*/*'], copyToCacheDirectory: false, multiple: false });
      const asset = res.canceled ? null : res.assets?.[0];
      if (!asset || !live.current) return;
      drop();
      setStep({ at: 'reading' });
      const reply = await api.passwordsImportOpen(asset.uri);
      if (!live.current) {
        if (reply.ok) void api.passwordsImportDrop(reply.importId);
        return;
      }
      if (!reply.ok) return setStep({ at: 'refused', reply });
      waiting.current = reply.importId;
      setDiffers('keep');
      setOpen(null);
      setStep({ at: 'look', file: { name: asset.name || words.thisFile }, preview: reply, changed: false });
    } catch {
      if (live.current) setStep({ at: 'refused', reply: { ok: false, code: 'PW_FILE_UNREADABLE' } });
    } finally {
      picking.current = false;
    }
  };

  const run = async (s: Extract<Step, { at: 'look' }>) => {
    setStep({ ...s, at: 'working' });
    const reply = await api.passwordsImportApply(s.preview.importId, differs);
    if (!live.current) {
      // The page closed while it was working, so nobody can ask about the file any more.
      void api.passwordsImportDrop(s.preview.importId);
      return;
    }
    if (reply.ok) {
      haptic('done');
      return setStep({ at: 'done', file: s.file, importId: s.preview.importId, result: reply });
    }
    const again = reply.details as ImportPreview | undefined;
    if (reply.code === 'PW_IMPORT_CHANGED' && again?.importId) {
      waiting.current = again.importId;
      return setStep({ at: 'look', file: s.file, preview: again, changed: true });
    }
    if (reply.code === 'PW_IMPORT_GONE') {
      waiting.current = null;
      return setStep({ at: 'refused', reply });
    }
    setStep({ ...s, at: 'look' });
    tell(reply, { retry: () => void run(s) });
  };

  const removeFile = async (importId: string) => {
    if (deleting) return;
    setDeleting(true);
    const reply = await api.passwordsImportDeleteFile(importId);
    if (!live.current) return;
    setDeleting(false);
    // Only the store's own "deleted" may say the file is gone.
    setStep({ at: 'file', result: reply.ok ? reply.result : 'failed' });
  };

  const muted = styles.muted;
  const head = <Stack.Screen options={{ headerShown: false }} />;

  if (step.at === 'pick') return (
    <PasswordPage title={words.title}>
      {head}
      <Text style={muted}>{words.from}</Text>
      <Card>{words.sources.map((s) => <ListRow key={s.id} title={s.title} subtitle={s.line} onPress={() => { haptic('tap'); void pick(); }} />)}</Card>
      <Text style={muted}>{words.notKept}</Text>
    </PasswordPage>
  );

  if (step.at === 'reading' || step.at === 'working') return (
    <PasswordPage title={words.title} fill>
      {head}
      <View style={styles.middle} accessible accessibilityLiveRegion="polite" accessibilityLabel={step.at === 'reading' ? words.reading : words.working}>
        <LoadingDots color={colors.textMuted} />
        <Text style={muted}>{step.at === 'reading' ? words.reading : words.working}</Text>
      </View>
    </PasswordPage>
  );

  if (step.at === 'refused') {
    const f = failure(step.reply);
    const toLock = f?.action === 'settings';
    return (
      <PasswordPage title={words.title} fill>
        {head}
        <View style={styles.middle}>
          <EmptyBlock error icon="warning" title={toLock ? c.page.noLock.title : words.failed} body={f?.text}
            primary={toLock ? { label: f?.label ?? '', onPress: () => void openScreenLockSettings() } : { label: f?.action === 'pickFile' ? f.label ?? '' : c.tryAgain, onPress: () => void pick() }} />
        </View>
      </PasswordPage>
    );
  }

  if (step.at === 'look') {
    const p = step.preview;
    const other = p.differsCount;
    const left = leftOutTotal(p);
    const count = importCount(p, differs);
    const facts = importFacts(p);
    const more = (label: string, value: number, list: 'differs' | 'leftOut') => (
      <View style={styles.count}>
        <Text style={styles.countText}>{label}</Text>
        {value ? <Button label={open === list ? words.fewer : words.details} variant="ghost" onPress={() => setOpen(open === list ? null : list)} /> : null}
        <Text style={styles.number}>{formatGroupedNumber(value)}</Text>
      </View>
    );
    return (
      <PasswordPage title={words.checkTitle} onBack={() => { drop(); setStep({ at: 'pick' }); }} footer={
        <ButtonPair>
          <Button fullWidth label={words.run(count)} disabled={!count} onPress={() => void run(step)} />
          <Button fullWidth label={c.cancel} variant="secondary" onPress={() => { drop(); router.back(); }} />
        </ButtonPair>
      }>
        {head}
        {step.changed ? <Banner tone="info" title={words.changed} /> : null}
        <View style={styles.card}>
          <Text style={styles.name} numberOfLines={2}>{step.file.name}</Text>
          <Text style={muted}>{words.inFile(fileTotal(p))}</Text>
        </View>
        <View style={styles.card}>
          <View style={styles.count}><Text style={styles.countText}>{words.new}</Text><Text style={styles.number}>{formatGroupedNumber(p.new)}</Text></View>
          <View style={styles.count}><Text style={styles.countText}>{words.same}</Text><Text style={styles.number}>{formatGroupedNumber(p.same)}</Text></View>
          {more(words.differs, other, 'differs')}
          {open === 'differs' ? (
            <View style={styles.rows}>
              {p.differs.slice(0, SHOWN).map((r, i) => <Text key={i} style={muted}>{joinList([hostText(r.origin), accountLine(r)])}</Text>)}
              {other > Math.min(SHOWN, p.differs.length) ? <Text style={muted}>{words.more(other - Math.min(SHOWN, p.differs.length))}</Text> : null}
            </View>
          ) : null}
          {more(words.leftOut, left, 'leftOut')}
          {open === 'leftOut' ? (
            <View style={styles.rows}>
              {leftOutLines(p.leftOutCounts).map((l) => <Text key={l} style={styles.reason}>{l}</Text>)}
              {p.leftOut.slice(0, SHOWN).map((r) => <Text key={`${r.line}-${r.why}`} style={muted}>{joinList([words.line(r.line), r.title || (r.origin && hostText(r.origin))].filter((part): part is string => !!part))}</Text>)}
              {left > Math.min(SHOWN, p.leftOut.length) ? <Text style={muted}>{words.more(left - Math.min(SHOWN, p.leftOut.length))}</Text> : null}
            </View>
          ) : null}
        </View>
        {other ? (
          <View style={styles.card}>
            <Text style={styles.reason}>{words.forDiffers(other)}</Text>
            <SegmentedControl<Differs> accessibilityLabel={words.forDiffers(other)} value={differs} onChange={setDiffers} options={[{ value: 'keep', label: words.keep }, { value: 'replace', label: words.replace }]} />
            {differs === 'replace' ? <Text style={muted}>{words.replaceLine}</Text> : null}
          </View>
        ) : null}
        {!count ? <Banner tone="neutral" title={words.nothing.title} body={words.nothing.body} /> : null}
        {facts.map((l) => <Text key={l} style={muted}>{l}</Text>)}
        <Text style={muted}>{words.notKept}</Text>
      </PasswordPage>
    );
  }

  if (step.at === 'done') {
    const { file, importId, result } = step;
    // Not said: the safe answer is to keep the file.
    const keepFirst = result.keepFileFirst;
    const keep = <Button key="keep" fullWidth label={words.keepFile} variant={keepFirst ? 'primary' : 'secondary'} disabled={deleting} onPress={() => setStep({ at: 'file', result: 'kept' })} />;
    const remove = <Button key="delete" fullWidth label={words.deleteFile} variant={keepFirst ? 'secondary' : 'dangerFilled'} guardKey={keepFirst ? undefined : `done-${importId}`} loading={deleting} disabled={deleting} onPress={() => { haptic('warn'); void removeFile(importId); }} />;
    return (
      <PasswordPage title={words.title} footer={
        <>
          {result.undo ? <Button fullWidth label={c.undoImport.action} variant="ghost" disabled={deleting} onPress={() => { haptic('warn'); setUndo(result.undo); }} /> : null}
          <ButtonPair>{keepFirst ? keep : remove}{keepFirst ? remove : keep}</ButtonPair>
        </>
      }>
        {head}
        <View style={styles.gap} accessible accessibilityLiveRegion="polite">
          <Text style={styles.big}>{words.done(result.added + result.replaced)}</Text>
          <Text style={muted}>{words.doneLine}</Text>
          {result.replaced ? <Text style={muted}>{words.replaced(result.replaced)}</Text> : null}
        </View>
        <Banner tone="warning" title={words.deleteTitle} body={keepFirst ? words.keepBody(file.name) : words.deleteBody(file.name)} />
        <Text style={muted}>{words.lockLine}</Text>
        <UndoImport undo={undo} onAsk={setUndo} onDone={() => { if (live.current) router.back(); }} />
      </PasswordPage>
    );
  }

  const said = words.fileResult[step.result];
  return (
    <PasswordPage title={words.title} footer={<Button fullWidth label={words.finish} onPress={() => router.back()} />}>
      {head}
      <View style={styles.gap} accessible accessibilityLiveRegion="polite">
        <Text style={styles.big}>{said.title}</Text>
        <Text style={muted}>{said.body}</Text>
      </View>
    </PasswordPage>
  );
}

const makeStyles = (t: ThemeColors) =>
  StyleSheet.create({
    middle: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
    gap: { gap: spacing.xs },
    card: { gap: spacing.sm, padding: spacing.lg, borderWidth: 1, borderColor: t.border, borderRadius: radius.lg, backgroundColor: t.surface },
    count: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40 },
    countText: { ...type.body, flex: 1, fontSize: type.size.base, color: t.text },
    number: { ...type.monoBold, fontSize: type.size.base, color: t.text },
    rows: { gap: spacing.xs, paddingBottom: spacing.sm },
    name: { ...type.mono, fontSize: type.size.md, color: t.text },
    reason: { ...type.bodyStrong, fontSize: type.size.md, color: t.text },
    big: { ...type.heading, fontSize: type.size.xl, color: t.text },
    muted: { ...type.body, fontSize: type.size.md, color: t.textMuted },
  });
