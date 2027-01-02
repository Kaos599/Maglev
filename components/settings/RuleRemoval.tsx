import React, { useMemo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { Button, ButtonPair } from '../ui';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';

interface Props {
  target: string;
  onCancel?: () => void;
  onConfirm?: () => void;
  showActions?: boolean;
}

/** Keep the saved name inside the scrollable content even when it spans many lines. */
export function RuleRemoval({ target, onCancel, onConfirm, showActions = true }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <>
      <Text style={styles.target}>{target}</Text>
      {showActions ? (
        <ButtonPair>
          <Button label={settingsBCopy.rule.delete} variant="dangerFilled" guardKey="delete-rule" fullWidth onPress={onConfirm} />
          <Button label={settingsBCopy.actions.cancel} variant="secondary" fullWidth onPress={onCancel} />
        </ButtonPair>
      ) : null}
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    target: { ...type.body, fontSize: type.size.lg, color: c.text, marginBottom: spacing.lg },
  });
