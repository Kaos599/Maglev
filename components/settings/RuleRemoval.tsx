import React, { useMemo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { Button, ButtonPair } from '../ui';
import { decisionCopy } from '../../constants/decisionCopy.ts';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';

interface Props {
  target: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Keep the saved name inside the scrollable content even when it spans many lines. */
export function RuleRemoval({ target, onCancel, onConfirm }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <>
      <Text style={styles.target}>{target}</Text>
      <ButtonPair>
        <Button label={settingsBCopy.rule.delete} variant="dangerFilled" guardKey="delete-rule" fullWidth onPress={onConfirm} />
        <Button label={decisionCopy.cancel.rule} variant="secondary" fullWidth onPress={onCancel} />
      </ButtonPair>
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    target: { ...type.body, fontSize: type.size.lg, color: c.text, marginBottom: spacing.lg },
  });
