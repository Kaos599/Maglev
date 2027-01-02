import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { browserCopy as bc } from '../../constants/browserCopy';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, type } from '../../constants/theme';
import { useFocusRing } from '../ui/useFocusRing';

/**
 * The address while it is not being edited: a label that opens the text field.
 * AddressSwipe's tap handles touch, so a swipe that starts here still switches tabs. A screen reader's double tap has no
 * touch to hand it, so the activate action opens the field too, and a keyboard's Enter arrives as a click (a touch never
 * does). The label carries the address: TalkBack does not read a value on a button, so a bare "Address" would hide it.
 * box-only, not none: exploring by touch finds only what a touch can reach.
 */
export function IdleAddress({ text, ready, onEdit }: { text: string; ready: boolean; onEdit: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const ring = useFocusRing({ disabled: !ready, borderRadius: radius.sm, offset: -2 });
  const edit = () => {
    if (ready) onEdit();
  };
  return (
    <View
      pointerEvents="box-only"
      accessible
      focusable={ready}
      onClick={edit}
      onFocus={ring.onFocus}
      onBlur={ring.onBlur}
      accessibilityRole="button"
      accessibilityLabel={text ? bc.idleAddress.withText({ text }) : bc.idleAddress.empty}
      accessibilityHint={bc.idleAddress.hint}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate') edit();
      }}
      style={[styles.box, ring.focusStyle]}
    >
      <Text style={[styles.label, !text && styles.placeholder]} numberOfLines={1}>
        {text || bc.address.search}
      </Text>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    // The whole height of the bar, so the focus ring goes around a target and not a line of text.
    box: { flex: 1, minWidth: 0, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center' },
    label: { ...type.mono, flex: 1, minWidth: 0, color: c.text, fontSize: type.size.md, paddingVertical: 0 },
    placeholder: { color: c.textMuted },
  });
