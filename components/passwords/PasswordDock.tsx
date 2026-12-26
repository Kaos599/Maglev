import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useKeyboardInset } from '../assistant/useKeyboardInset';
import { Button } from '../ui';
import { onPasswordEvent, passwordsApi as api } from '../../utils/passwords/bridge';
import type { ChargeEvent, FillEvent, PasswordOffer } from '../../utils/passwords/types';
import { moveOldSignIns, useChargeLine, usePasswordsStatus } from '../../utils/passwords/usePasswords';
import { FillRow, type Fill } from './FillRow';
import { SaveBar } from './SaveBar';

/** The question that is open in Kotlin. Read on mount too: it can be older than this screen. */
function usePasswordOffer() {
  const [offer, setOffer] = useState<PasswordOffer | null>(null);
  useEffect(() => {
    let live = true;
    let heard = false;
    const read = () => {
      heard = false;
      void api.passwordOffer().then((r) => {
        if (live && !heard) setOffer(r.ok ? r.offer : null);
      });
    };
    const off = onPasswordEvent('onPasswordOffer', (e) => {
      heard = true;
      setOffer(e.offer);
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') read();
    });
    read();
    return () => {
      live = false;
      off();
      sub.remove();
    };
  }, []);
  return [offer, setOffer] as const;
}

/**
 * Everything saved passwords put in the browser, in the page's own column below it, so the page, the Files button and the
 * chips move up instead of being covered. While names are shown or the bar is typed in, it stands on the keyboard,
 * whatever its height; with nothing to say it takes no room.
 */
export function PasswordDock({ fill, charge, onLeft, focused, visible }: {
  fill: FillEvent | undefined;
  /** The person is in a sign-in box with no saved names: only the line about who is in charge may show. */
  charge: ChargeEvent | undefined;
  /** The keyboard closed, so the person is done with that box. */
  onLeft(): void;
  /** The browser is the screen in front. The keyboard is followed all that time: it can be up already when a box gets the focus. */
  focused: boolean;
  /** Nothing of the browser's own (the address, the tab grid) is in the way. */
  visible: boolean;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const [offer, setOffer] = usePasswordOffer();
  const { data: status } = usePasswordsStatus();
  const { ref, inset } = useKeyboardInset(focused);
  const [typing, setTyping] = useState(false);
  // The unlock and the list of all passwords take the focus from the page, which then says its box lost it. The box that
  // was tapped stays the one to fill; Kotlin checks again that it is still there.
  const [held, setHeld] = useState<Fill | null>(null);
  const live = fill?.fillId ? (fill as Fill) : null;
  const shown = visible ? held ?? live : null;
  const liveRef = useRef(live);
  liveRef.current = live;
  // Always the same function: a row that sees a new one would let go of the box while its list is open.
  const onHold = useCallback((hold: boolean) => setHeld((h) => (hold ? h ?? liveRef.current : null)), []);
  useEffect(() => void moveOldSignIns(), []);

  const asks = visible && !shown ? offer : null;
  const line = useChargeLine(status, charge?.inCharge, visible && (!!shown || !!asks || !!charge));
  // No event says that such a box lost the focus, but the keyboard goes with it.
  const keyboard = useRef(false);
  useEffect(() => {
    if (keyboard.current && !inset && charge) onLeft();
    keyboard.current = inset > 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inset]);

  const lift = shown || typing || (line && charge) ? inset : 0;
  return (
    <View ref={ref} collapsable={false} style={{ paddingBottom: lift }}>
      {line ? (
        <View style={styles.line}>
          <Text style={styles.text}>{line}</Text>
          <Button label={c.charge.change} variant="ghost" onPress={() => router.push('/settings/passwords' as never)} />
        </View>
      ) : null}
      {shown ? <FillRow fill={shown} onHold={onHold} /> : asks ? <SaveBar key={asks.offerId} offer={asks} onEnd={() => setOffer((o) => (o?.offerId === asks.offerId ? null : o))} onTyping={setTyping} /> : null}
    </View>
  );
}

const makeStyles = (t: ThemeColors) =>
  StyleSheet.create({
    line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.lg, paddingRight: spacing.xs, backgroundColor: t.surface, borderTopWidth: 1, borderTopColor: t.border },
    text: { ...type.body, flex: 1, fontSize: type.size.md, color: t.textMuted, paddingVertical: spacing.sm },
  });
