import React, { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { PasswordBox } from 'maglev-engine';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { haptic } from '../../constants/haptics';
import { ThemeColors, spacing, touch, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { Button, ButtonPair, IconButton, ListRow } from '../ui';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { hostText, offerAnswer } from '../../utils/passwords/logic';
import type { OfferAnswer, PasswordOffer } from '../../utils/passwords/types';
import { useNewest } from '../../utils/passwords/useNewest';
import { useSecret } from '../../utils/passwords/useSecret';
import { NameField } from './PasswordField';
import { useTell } from './useTell';

/**
 * "Save this password?" as a bar under the page, not over it: the page gets shorter and stays usable, since the sign-in
 * may still ask for a code. It opens small; Details has the name to correct, the password and Never. It takes no focus.
 */
export function SaveBar({ offer, onEnd, onTyping }: { offer: PasswordOffer; onEnd(): void; onTyping(on: boolean): void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { height } = useWindowDimensions();
  const router = useRouter();
  const { showNotice } = useEngineActions();
  const tell = useTell();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(offer.username);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { secret, ask, hide } = useSecret(offer.offerId);
  const w = c.offer;
  const own = c.saveWords;
  const host = hostText(offer.origin);
  const title = w[offer.kind];
  const choosing = offer.accounts.length > 0;
  const line = choosing ? host : w.forSite(host, name || own.noName);

  useEffect(() => {
    void api.passwordOfferSeen(offer.offerId);
    AccessibilityInfo.announceForAccessibility(w.announce(title, line));
    // Said once for one question, whatever is typed in it later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offer.offerId]);
  useEffect(() => () => onTyping(false), [onTyping]);

  const send = async (answer: OfferAnswer) => {
    if (busy) return;
    setBusy(true);
    const reply = await api.passwordOfferAnswer(offer.offerId, answer);
    setBusy(false);
    if (!reply.ok) {
      if (reply.code === 'PW_OFFER_GONE' || reply.code === 'PW_NOT_IN_CHARGE') onEnd();
      return tell(reply, { retry: answer.answer === 'save' ? again : () => void send(answer) });
    }
    hide();
    onEnd();
    if (answer.answer === 'never') {
      showNotice({ message: w.neverDone, actionLabel: c.undo, onAction: () => void api.passwordsNeverRemove(offer.origin) }, 6000);
    } else if (answer.answer === 'save') {
      haptic('done');
      showNotice({ message: reply.result === 'updated' ? w.updated : reply.result === 'same' ? w.same : w.saved }, 3000);
    }
  };
  const save = () => {
    const answer = offerAnswer(offer, name, picked);
    if (answer) return void send(answer);
    setOpen(true);
    tell({ ok: false, code: 'PW_PICK_ACCOUNT' });
  };
  // The name can be corrected, or another account picked, while Try again is on screen.
  const again = useNewest(save);
  const manage = () => router.push('/settings/passwords' as never);
  const show = () => ask(async () => {
    const reply = await api.passwordOfferShow(offer.offerId);
    if (reply.ok) return reply.password;
    tell(reply, { retry: () => void show() });
    return null;
  });

  return (
    <View style={styles.bar} testID="password-save-bar">
      <ScrollView style={{ maxHeight: height * 0.4 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.top}>
          <View style={styles.text}>
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
            <Text style={styles.line} numberOfLines={open ? undefined : 2}>{line}</Text>
          </View>
          <Button label={open ? w.fewer : w.details} variant="ghost" onPress={() => { if (open) hide(); setOpen(!open); }} />
        </View>
        {choosing ? (
          <View accessibilityRole="radiogroup" accessibilityLabel={w.pick}>
            <Text style={styles.line}>{w.pick}</Text>
            {offer.accounts.map((a) => <ListRow key={a.id} title={a.username || own.noName} selected={picked === a.id} onPress={() => { haptic('select'); setPicked(a.id); setName(''); }} />)}
          </View>
        ) : null}
        {open ? (
          <PasswordBox secure={secret !== null} style={styles.details}>
            <NameField onSurface label={choosing ? w.otherHint : own.username} placeholder={own.noName} value={name}
              onChangeText={(t) => { setName(t); if (t) setPicked(null); }} onFocus={() => onTyping(true)} onBlur={() => onTyping(false)} />
            <View style={styles.top}>
              <View style={styles.text}>
                <Text style={styles.line}>{own.password}</Text>
                <Text style={styles.value} accessibilityLabel={secret === null ? own.hidden : undefined}>{secret ?? c.dots}</Text>
              </View>
              <IconButton icon={secret === null ? 'eye' : 'eye-off'} selected={secret !== null} accessibilityLabel={secret === null ? own.showLabel : own.hideLabel} onPress={() => (secret === null ? void show() : hide())} />
            </View>
            <Button fullWidth label={w.never} variant="ghost" disabled={busy} onPress={() => void send({ answer: 'never' })} />
            <Button fullWidth label={own.title} variant="ghost" onPress={manage} />
          </PasswordBox>
        ) : null}
      </ScrollView>
      <ButtonPair>
        <Button fullWidth label={offer.kind === 'update' ? w.updateYes : w.yes} loading={busy} disabled={busy} onPress={save} />
        <Button fullWidth label={w.notNow} variant="secondary" disabled={busy} onPress={() => void send({ answer: 'notNow' })} />
      </ButtonPair>
    </View>
  );
}

const makeStyles = (t: ThemeColors) =>
  StyleSheet.create({
    bar: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: t.surface, borderTopWidth: 1, borderTopColor: t.border },
    body: { gap: spacing.sm },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min },
    text: { flex: 1, minWidth: 0 },
    title: { ...type.bodyStrong, fontSize: type.size.lg, color: t.text },
    line: { ...type.body, fontSize: type.size.md, color: t.textMuted },
    details: { gap: spacing.sm },
    value: { ...type.body, fontSize: type.size.base, color: t.text },
  });
