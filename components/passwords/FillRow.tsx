import React, { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { Button, ButtonPair, EmptyBlock, ListRow, PressableScale, Sheet, TextField } from '../ui';
import { PixelIcon } from '../PixelIcon';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { accountLine, hostText, searchRows, splitNames } from '../../utils/passwords/logic';
import type { FillEvent, PasswordRow } from '../../utils/passwords/types';
import { usePasswordsList } from '../../utils/passwords/usePasswords';
import { useTell } from './useTell';
import { decisionCopy } from '../../constants/decisionCopy';

export type Fill = Extract<FillEvent, { fillId: string }>;

/**
 * The saved names above the keyboard. A tap asks for the unlock and Kotlin puts the password in the page: it never comes
 * through here. All opens every saved password, and one saved for another address is asked about with both addresses.
 */
export function FillRow({ fill, onHold }: {
  fill: Fill;
  /** True keeps this row, and the box it fills, while the unlock, the list or the question has the focus. */
  onHold(hold: boolean): void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const tell = useTell();
  const [sheet, setSheet] = useState(false);
  const [question, setQuestion] = useState<{ entryId: string; from: string; on: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const names = splitNames(fill.names);

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(c.fill.announce(fill.names.length));
    // Once for one box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill.fillId]);
  useEffect(() => () => onHold(false), [onHold]);

  const close = () => {
    setSheet(false);
    setQuestion(null);
    onHold(false);
  };
  const use = async (entryId: string, otherAddress = false) => {
    if (busy) return;
    setBusy(true);
    onHold(true);
    const reply = otherAddress ? await api.passwordFill(fill.fillId, entryId, true) : await api.passwordFill(fill.fillId, entryId);
    setBusy(false);
    if (reply.ok) return close();
    if (reply.code === 'PW_OTHER_ADDRESS') {
      const { savedFor, fillOn } = (reply.details ?? {}) as { savedFor?: string; fillOn?: string };
      setSheet(true);
      return setQuestion({ entryId, from: savedFor ?? '', on: fillOn ?? fill.origin });
    }
    if (reply.code === 'PW_UNLOCK_CANCELLED') {
      // Back to the list or the question it was tapped in; with neither open, the page says which box has the focus.
      if (!sheet) onHold(false);
      return;
    }
    close();
    tell(reply, { retry: () => void use(entryId, otherAddress), edit: () => router.push({ pathname: '/settings/passwords-entry', params: { id: entryId } } as never) });
  };

  return (
    <View style={styles.row} testID="password-fill-row">
      <PixelIcon name="lock" size={20} color={colors.textMuted} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={styles.names} contentContainerStyle={styles.namesInner}>
        {names.map((x) => (
          <PressableScale key={x.id} disabled={busy} haptic="tap" onPress={() => void use(x.id)} accessibilityRole="button"
            accessibilityLabel={`${c.fill.label(accountLine(x))}${x.lost ? `, ${c.list.erased}` : ''}`} style={styles.name}>
            <Text style={styles.nameText} numberOfLines={1} ellipsizeMode="middle">{x.username || c.noName}</Text>
            {x.lost || x.realm ? <Text style={styles.small} numberOfLines={1}>{x.lost ? c.list.erased : x.realm}</Text> : null}
          </PressableScale>
        ))}
      </ScrollView>
      <Button label={c.fill.all} accessibilityLabel={c.fill.allLabel} variant="ghost" onPress={() => { onHold(true); setSheet(true); }} />
      <Sheet visible={sheet} onClose={close} title={question ? c.fill.otherTitle : c.fill.searchTitle} scroll={!!question} fixedHeight={!question} returnFocusRef={null}>
        {question ? (
          <View style={styles.question}>
            <Text style={styles.body}>{c.fill.otherBody(hostText(question.from), hostText(question.on))}</Text>
            <ButtonPair>
              <Button fullWidth label={c.fill.otherYes} loading={busy} disabled={busy} onPress={() => void use(question.entryId, true)} />
              <Button fullWidth label={decisionCopy.cancel.password} variant="secondary" disabled={busy} onPress={close} />
            </ButtonPair>
          </View>
        ) : sheet ? <AllPasswords onPick={(id) => void use(id)} /> : null}
      </Sheet>
    </View>
  );
}

function AllPasswords({ onPick }: { onPick(id: string): void }) {
  const { data } = usePasswordsList();
  const [query, setQuery] = useState('');
  const rows = useMemo(() => searchRows((data?.entries ?? []) as PasswordRow[], query), [data, query]);
  return (
    <View style={plain.fill}>
      <TextField onSurface size="lg" leadingIcon="search" placeholder={c.list.search} value={query} onChangeText={setQuery} clearable autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" />
      <FlatList style={plain.fill} data={rows} keyExtractor={(r) => r.id} keyboardShouldPersistTaps="handled"
        ListEmptyComponent={data ? <EmptyBlock icon="search" title={c.list.noMatch.title} body={c.list.noMatch.body} /> : undefined}
        renderItem={({ item }) => <ListRow title={hostText(item.origin)} subtitle={item.lost ? `${accountLine(item)} · ${c.list.erased}` : accountLine(item)} disabled={item.lost} onPress={() => onPick(item.id)} />} />
    </View>
  );
}

const plain = StyleSheet.create({ fill: { flex: 1 } });
const makeStyles = (t: ThemeColors) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.md, paddingRight: spacing.xs, paddingVertical: spacing.xs, backgroundColor: t.surface, borderTopWidth: 1, borderTopColor: t.border },
    names: { flex: 1 },
    namesInner: { gap: spacing.sm, alignItems: 'center' },
    name: { minHeight: touch.min, maxWidth: 240, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderWidth: 1, borderColor: t.borderStrong, borderRadius: radius.md },
    nameText: { ...type.body, fontSize: type.size.base, color: t.text },
    small: { ...type.body, fontSize: type.size.sm, color: t.textMuted },
    question: { gap: spacing.lg },
    body: { ...type.body, fontSize: type.size.base, color: t.text },
  });
