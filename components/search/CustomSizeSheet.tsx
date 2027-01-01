import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../constants/theme';
import { customSizeCopy } from '../../constants/copy';
import { Button, ButtonPair, SegmentedControl, Sheet, TextField } from '../ui';
import { SIZE_UNITS, checkCustomSize, fieldFor, readSize, type SizeFilter } from './sizeRange';

const UNIT_OPTIONS = SIZE_UNITS.map((u) => ({ value: u, label: u }));

/** Return a Sheet element directly so switching pages keeps the same native window and opener. */
export function useCustomSizeSheet(visible: boolean, current: SizeFilter, onApply: (filter: SizeFilter) => void, returnFocusRef?: React.RefObject<any>) {
  const [customOpen, setCustomOpen] = useState(false);
  useEffect(() => {
    if (!visible) setCustomOpen(false);
  }, [visible]);
  const cancel = () => setCustomOpen(false);
  const customSheet = visible && customOpen ? (
    <Sheet visible={visible} onClose={cancel} title={customSizeCopy.title} subtitle={customSizeCopy.subtitle} returnFocusRef={returnFocusRef}>
      <CustomSizeFields current={current} onClose={cancel} onApply={(filter) => {
        onApply(filter);
        cancel();
      }} />
    </Sheet>
  ) : null;
  return { customSheet, openCustom: () => setCustomOpen(true) };
}

/** A new draft starts only when entering this page. Changes to the list cannot overwrite typing. */
function CustomSizeFields({ current, onClose, onApply }: { current: SizeFilter; onClose: () => void; onApply: (filter: SizeFilter) => void }) {
  const [min, setMin] = useState(() => fieldFor(current.minBytes, 'MB'));
  const [max, setMax] = useState(() => fieldFor(current.maxBytes, 'GB'));

  const check = useMemo(() => checkCustomSize(readSize(min.text, min.unit), readSize(max.text, max.unit)), [min, max]);
  const filter = check.filter;

  return (
    <View style={styles.body}>
      <View style={styles.field}>
        <TextField
          label={customSizeCopy.smallest}
          value={min.text}
          onChangeText={(text) => setMin((draft) => ({ ...draft, text }))}
          placeholder={customSizeCopy.noMinimum}
          error={check.minError ? customSizeCopy.errors[check.minError] : undefined}
          keyboardType="decimal-pad"
          mono
          onSurface
          clearable
          clearLabel={customSizeCopy.clearSmallest}
          maxLength={24}
        />
        <SegmentedControl options={UNIT_OPTIONS} value={min.unit} onChange={(unit) => setMin((draft) => ({ ...draft, unit }))} accessibilityLabel={customSizeCopy.smallestUnit} />
      </View>
      <View style={styles.field}>
        <TextField
          label={customSizeCopy.largest}
          value={max.text}
          onChangeText={(text) => setMax((draft) => ({ ...draft, text }))}
          placeholder={customSizeCopy.noMaximum}
          error={check.maxError ? customSizeCopy.errors[check.maxError] : undefined}
          keyboardType="decimal-pad"
          mono
          onSurface
          clearable
          clearLabel={customSizeCopy.clearLargest}
          maxLength={24}
        />
        <SegmentedControl options={UNIT_OPTIONS} value={max.unit} onChange={(unit) => setMax((draft) => ({ ...draft, unit }))} accessibilityLabel={customSizeCopy.largestUnit} />
      </View>
      <ButtonPair>
        <Button label={customSizeCopy.apply} fullWidth disabled={!filter} onPress={() => filter && onApply(filter)} />
        <Button label={customSizeCopy.cancel} variant="secondary" fullWidth onPress={onClose} />
      </ButtonPair>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.lg },
  field: { gap: spacing.sm },
});
