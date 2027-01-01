import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../constants/theme';
import { customSizeCopy } from '../../constants/copy';
import { Button, ButtonPair, SegmentedControl, TextField } from '../ui';
import { SIZE_UNITS, checkCustomSize, fieldFor, readSize, type SizeFilter } from './sizeRange';

const UNIT_OPTIONS = SIZE_UNITS.map((u) => ({ value: u, label: u }));

export interface CustomSizeFormProps {
  onClose: () => void;
  /** The size filter in use. The fields start from it. */
  current: SizeFilter;
  /** Called with the filter the fields describe, only when they make a valid range. */
  onApply: (filter: SizeFilter) => void;
}

/** Type a smallest and a largest size. What you type is a draft: nothing is filtered until Apply. */
export function CustomSizeForm({ onClose, current, onApply }: CustomSizeFormProps) {
  const [minimum, setMinimum] = useState(() => fieldFor(current.minBytes, 'MB'));
  const [maximum, setMaximum] = useState(() => fieldFor(current.maxBytes, 'GB'));

  const check = useMemo(() => checkCustomSize(readSize(minimum.text, minimum.unit), readSize(maximum.text, maximum.unit)), [minimum, maximum]);
  const filter = check.filter;

  return (
    <View style={styles.body}>
      <View style={styles.field}>
        <TextField
          label={customSizeCopy.smallest}
          value={minimum.text}
          onChangeText={(text) => setMinimum((field) => ({ ...field, text }))}
          placeholder={customSizeCopy.noMinimum}
          error={check.minError ? customSizeCopy.errors[check.minError] : undefined}
          keyboardType="decimal-pad"
          mono
          onSurface
          clearable
          clearLabel={customSizeCopy.clearSmallest}
          maxLength={24}
        />
        <SegmentedControl options={UNIT_OPTIONS} value={minimum.unit} onChange={(unit) => setMinimum((field) => ({ ...field, unit }))} accessibilityLabel={customSizeCopy.smallestUnit} />
      </View>
      <View style={styles.field}>
        <TextField
          label={customSizeCopy.largest}
          value={maximum.text}
          onChangeText={(text) => setMaximum((field) => ({ ...field, text }))}
          placeholder={customSizeCopy.noMaximum}
          error={check.maxError ? customSizeCopy.errors[check.maxError] : undefined}
          keyboardType="decimal-pad"
          mono
          onSurface
          clearable
          clearLabel={customSizeCopy.clearLargest}
          maxLength={24}
        />
        <SegmentedControl options={UNIT_OPTIONS} value={maximum.unit} onChange={(unit) => setMaximum((field) => ({ ...field, unit }))} accessibilityLabel={customSizeCopy.largestUnit} />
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
