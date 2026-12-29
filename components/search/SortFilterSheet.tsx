import React, { useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { Button, Chip, ListRow, RangeSlider, SectionHeader, Sheet, Toggle } from '../ui';
import { customSizeCopy } from '../../constants/copy';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { CustomSizeSheet } from './CustomSizeSheet';
import { SIZE_STOPS, hasSizeFilter, sizeLabel, stopLabel, stopsFor, toFilter, type SizeFilter } from './sizeRange';

export type SortKey = 'best' | 'seeders' | 'newest' | 'size' | 'name';

export const SORT_LABEL: Record<SortKey, string> = {
  best: discoveryCopy.search.sortOptions.best.label,
  seeders: discoveryCopy.search.sortOptions.seeders.label,
  newest: discoveryCopy.search.sortOptions.newest.label,
  size: discoveryCopy.search.sortOptions.size.label,
  name: discoveryCopy.search.sortOptions.name.label,
};
export const SORT_ORDER: SortKey[] = ['best', 'seeders', 'newest', 'size', 'name'];
const SORT_CAPTION: Record<SortKey, string> = {
  best: discoveryCopy.search.sortOptions.best.caption,
  seeders: discoveryCopy.search.sortOptions.seeders.caption,
  newest: discoveryCopy.search.sortOptions.newest.caption,
  size: discoveryCopy.search.sortOptions.size.caption,
  name: discoveryCopy.search.sortOptions.name.caption,
};

export interface SortFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  returnFocusRef?: React.RefObject<any>;
  sort: SortKey;
  onSortChange: (sort: SortKey) => void;
  /** Sources that answered, with result counts. The Source section shows only when there is more than one. */
  sources: { id: string; name: string; count: number }[];
  sourceFilter: string | null;
  onSourceChange: (id: string | null) => void;
  /** The size filter in bytes. A missing side means no limit. */
  sizeFilter: SizeFilter;
  onSizeFilterChange: (filter: SizeFilter) => void;
  hideNoShare: boolean;
  onHideNoShareChange: (next: boolean) => void;
  /** Results left after the filters, and results before them. */
  shownCount: number;
  totalCount: number;
  /** Puts every control in this sheet back to its default: sort, source, size and the no-one-sharing switch. */
  onReset: () => void;
}

/** Sort and filter sheet for Search. Presentational: the screen owns every value. */
export function SortFilterSheet({
  visible,
  onClose,
  returnFocusRef,
  sort,
  onSortChange,
  sources,
  sourceFilter,
  onSourceChange,
  sizeFilter,
  onSizeFilterChange,
  hideNoShare,
  onHideNoShareChange,
  shownCount,
  totalCount,
  onReset,
}: SortFilterSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [customOpen, setCustomOpen] = useState(false);
  const customBtnRef = useRef<any>(null);
  // Reset shows only when something differs from the defaults: best match, all sources, any size, no-one-sharing hidden.
  const dirty = sort !== 'best' || sourceFilter !== null || hasSizeFilter(sizeFilter) || !hideNoShare;
  const thumbs = useMemo(() => stopsFor(sizeFilter), [sizeFilter]);

  return (
    <>
      <Sheet visible={visible} onClose={onClose} title={discoveryCopy.search.sortAndFilter} returnFocusRef={returnFocusRef} scroll={false}>
        <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <SectionHeader title={discoveryCopy.search.sortBy} />
          <View accessibilityRole="radiogroup" accessibilityLabel={discoveryCopy.search.sortBy}>
            {SORT_ORDER.map((s) => (
              <ListRow
                key={s}
                title={SORT_LABEL[s]}
                subtitle={SORT_CAPTION[s]}
                selected={sort === s}
                onPress={() => onSortChange(s)}
              />
            ))}
          </View>

          {sources.length > 1 ? (
            <View style={styles.section}>
              <SectionHeader title={discoveryCopy.search.source} />
              <Text style={styles.caption}>{discoveryCopy.search.oneSourceResults}</Text>
              <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={discoveryCopy.search.source}>
                <Chip role="radio" label={discoveryCopy.search.allSources} selected={sourceFilter === null} onPress={() => onSourceChange(null)} />
                {sources.map((s) => (
                  <Chip key={s.id} role="radio" label={s.name} count={s.count} selected={sourceFilter === s.id} onPress={() => onSourceChange(s.id)} />
                ))}
              </View>
            </View>
          ) : null}

          <View style={styles.section}>
            <SectionHeader title={discoveryCopy.search.size} />
            <Text style={styles.readout} accessibilityLiveRegion="polite">{sizeLabel(sizeFilter)}</Text>
            <View style={styles.slider}>
              <RangeSlider
                steps={SIZE_STOPS.length}
                low={thumbs.low}
                high={thumbs.high}
                onChange={(low, high) => onSizeFilterChange(toFilter(low, high))}
                labelLow={discoveryCopy.search.smallestSize}
                labelHigh={discoveryCopy.search.largestSize}
                valueText={stopLabel}
              />
            </View>
            <View style={styles.customRow}>
              <Button label={customSizeCopy.button} variant="ghost" buttonRef={customBtnRef} onPress={() => setCustomOpen(true)} />
            </View>
            <Text style={styles.caption}>{discoveryCopy.search.unknownSizeAlwaysShows}</Text>
          </View>

          <View style={styles.section}>
            <ListRow
              title={discoveryCopy.search.hideUnshared}
              subtitle={discoveryCopy.search.rarelyFinish}
              accessory={<Toggle value={hideNoShare} onValueChange={onHideNoShareChange} accessibilityLabel={discoveryCopy.search.hideUnshared} />}
            />
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Text style={styles.count} accessibilityLiveRegion="polite">{discoveryCopy.search.showingResults({ shown: shownCount, total: totalCount })}</Text>
          {dirty ? <Button label={discoveryCopy.search.reset} variant="secondary" fullWidth onPress={onReset} /> : null}
          <Button label={discoveryCopy.search.done} variant="primary" fullWidth onPress={onClose} />
        </View>
      </Sheet>
      <CustomSizeSheet
        visible={customOpen}
        onClose={() => setCustomOpen(false)}
        returnFocusRef={customBtnRef}
        current={sizeFilter}
        onApply={(f) => {
          onSizeFilterChange(f);
          setCustomOpen(false);
        }}
      />
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    scroll: { flexGrow: 0, flexShrink: 1 },
    section: { marginTop: spacing.md },
    caption: { ...type.body, fontSize: type.size.sm, lineHeight: 17, color: c.textMuted, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
    readout: { ...type.mono, fontSize: type.size.base, color: c.text, paddingHorizontal: spacing.lg, marginBottom: spacing.xs },
    slider: { paddingHorizontal: spacing.md },
    customRow: { flexDirection: 'row', paddingHorizontal: spacing.sm },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
    footer: { marginTop: spacing.md, gap: spacing.sm },
    count: { ...type.body, fontSize: type.size.sm, color: c.textMuted, paddingHorizontal: spacing.lg },
  });
