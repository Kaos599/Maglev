import React from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../constants/theme';
import { SORT_KEYS, SortDir, TransferSort } from '../../utils/prefs/transfers';
import { ListRow, SegmentedControl, Sheet } from '../ui';
import { SORT_LABELS } from './model';
import { transfersCopy } from '../../constants/transfersCopy';

export interface SortSheetProps {
  visible: boolean;
  sort: TransferSort;
  onChange: (next: TransferSort) => void;
  onClose: () => void;
  /** The header button that opened the sheet, so screen reader focus returns to it on close. */
  returnFocusRef?: React.RefObject<any>;
  /** When more than 0, a Clear finished row shows under the sort choices, so it works from every filter. */
  finishedCount?: number;
  onClearFinished?: () => void;
}

export function SortSheet({ visible, sort, onChange, onClose, returnFocusRef, finishedCount = 0, onClearFinished }: SortSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title={transfersCopy.sort.title} returnFocusRef={returnFocusRef}>
      <View style={styles.dir}>
        <SegmentedControl<SortDir>
          value={sort.dir}
          onChange={(dir) => onChange({ ...sort, dir })}
          options={[
            { value: 'asc', label: transfersCopy.sort.ascending },
            { value: 'desc', label: transfersCopy.sort.descending },
          ]}
        />
      </View>
      {SORT_KEYS.map((key) => (
        <ListRow
          key={key}
          title={SORT_LABELS[key]}
          selected={sort.key === key}
          onPress={() => {
            onChange({ ...sort, key });
            onClose();
          }}
        />
      ))}
      {finishedCount > 0 && onClearFinished ? (
        <ListRow title={transfersCopy.sort.clearFinished} value={transfersCopy.sort.done({ count: finishedCount })} icon="trash" onPress={onClearFinished} />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({ dir: { marginBottom: spacing.md } });
