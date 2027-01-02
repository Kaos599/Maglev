import { commonCopy } from '../../../constants/commonCopy.ts';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { parseAuthCode } from '../../../utils/assistantApp/openrouterAuth';
import { useTheme } from '../../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../../constants/theme';
import { Banner, Button, ButtonPair, LoadingDots } from '../../ui';
import { Field } from './Field';

const C = commonCopy.assistantUi.provider;

/** Sign in with OpenRouter: the primary way to get a key (noKey, editing, invalid). */
export function OpenRouterSignInButton({ onPress, primary = true }: { onPress: () => void; primary?: boolean }) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={s.wrap}>
      <Button label={C.signIn} onPress={onPress} variant={primary ? 'primary' : 'secondary'} fullWidth testID="assistant-sign-in" />
      <Text style={s.caption}>{C.signInHint}</Text>
      <Text style={s.caption}>{C.terminalNote}</Text>
    </View>
  );
}

/** awaitingCode: paste the code. exchanging: wait. Both can be cancelled. */
export function OpenRouterCodeEntry({
  exchanging,
  error,
  onSubmit,
  onCancel,
}: {
  exchanging: boolean;
  error: string | null;
  onSubmit: (pasted: string) => void;
  onCancel: () => void;
}) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [code, setCode] = useState('');
  const codeRef = useRef(code);
  codeRef.current = code;

  // Back from the OpenRouter page: if the clipboard holds something code-shaped, fill it in (never submit).
  useEffect(() => {
    if (exchanging) return;
    const sub = AppState.addEventListener('change', async (st) => {
      if (st !== 'active' || codeRef.current) return;
      try {
        const found = parseAuthCode((await Clipboard.getStringAsync()).trim());
        if (found && !codeRef.current) setCode(found);
      } catch {
        // No clipboard access: the user can still paste by hand.
      }
    });
    return () => sub.remove();
  }, [exchanging]);

  const paste = async () => {
    let clip = '';
    try {
      clip = (await Clipboard.getStringAsync()).trim();
    } catch {
      // The empty-code hint shows from onSubmit.
    }
    setCode(clip);
    onSubmit(clip);
  };
  return (
    <View style={s.wrap}>
      {exchanging ? (
        <View style={s.loadingRow} accessible accessibilityRole="progressbar" accessibilityLabel={C.gettingKey} accessibilityState={{ busy: true }}>
          <LoadingDots color={colors.textMuted} />
          <Text style={s.title}>{C.gettingKey}</Text>
        </View>
      ) : (
        <>
          <Text style={s.title}>{C.finishSignIn}</Text>
          <Text style={s.caption}>{C.codeHint}</Text>
          <Text style={s.caption}>{C.terminalNote}</Text>
          <Field label={C.codeLabel} value={code} onChangeText={setCode} placeholder={C.pasteCode} onSubmitEditing={() => onSubmit(code)} testID="assistant-code" />
          {error ? <Banner tone="danger" title={error} /> : null}
        </>
      )}
      <View style={s.actions}>
        {exchanging ? (
          <Button label={commonCopy.actions.cancel} variant="secondary" fullWidth onPress={onCancel} testID="assistant-sign-in-cancel" />
        ) : (
          <>
            <Button label={C.pasteAndSubmit} variant="secondary" onPress={paste} testID="assistant-code-paste" />
            <ButtonPair>
              <Button label={C.submitCode} fullWidth onPress={() => onSubmit(code)} disabled={!code.trim()} testID="assistant-code-continue" />
              <Button label={commonCopy.actions.cancel} variant="secondary" fullWidth onPress={onCancel} testID="assistant-sign-in-cancel" />
            </ButtonPair>
          </>
        )}
      </View>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    wrap: { gap: spacing.sm },
    loadingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    title: { ...type.bodyStrong, fontSize: type.size.lg, color: c.text },
    caption: { ...type.body, fontSize: type.size.sm, lineHeight: 17, color: c.textMuted },
    actions: { gap: spacing.sm },
  });
