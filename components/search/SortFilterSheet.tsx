import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { Button, ButtonPair, Chip, ListRow, RangeSlider, SectionHeader, Sheet, Toggle } from '../ui';
import { customSizeCopy } from '../../constants/copy';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { NamedChoices } from './NamedChoices';
import { RESULT_KINDS, RESULT_LABEL, type ResultKind } from './resultKinds';
import { CustomSizeForm } from './CustomSizeForm';
import { SIZE_STOPS, hasSizeFilter, sizeLabel, sizeThumbLabels, stopsFor, toFilter, type SizeFilter } from './sizeRange';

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
  /** Which sources to ask, separate from filters on the returned results. */
  scope: React.ReactNode;
  onApply: () => void;
  scopeChanged: boolean;
  scopeActive: boolean;
  sortFirst: boolean;
  kind: ResultKind;
  counts: Record<ResultKind, number> | null;
  onKindChange: (kind: ResultKind) => void;
  sort: SortKey;
  onSortChange: (sort: SortKey) => void;
  /** Keep a selected source visible even when none of its results survive a refresh. */
  sources: { id: string; name: string; count: number }[];
  sourceFilter: string | null;
  onSourceChange: (id: string | null) => void;
  /** The size filter in bytes. A missing side means no limit. */
  sizeFilter: SizeFilter;
  onSizeFilterChange: (filter: SizeFilter) => void;
  hideNoShare: boolean;
  onHideNoShareChange: (next: boolean) => void;
  /** Results left after the filters, and results before them. */
  shownCount: number | null;
  totalCount: number;
  /** Stage default values. Only Apply can change the current search. */
  onReset: () => void;
}

/** Sort and filter sheet for Search. Presentational: the screen owns every value. */
export const SortFilterSheet = React.memo(function SortFilterSheet({
  visible,
  onClose,
  returnFocusRef,
  scope,
  onApply,
  scopeChanged,
  scopeActive,
  sortFirst,
  kind,
  counts,
  onKindChange,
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
  useEffect(() => {
    if (!visible) setCustomOpen(false);
  }, [visible]);

  // Reset shows only when something differs from the defaults: best match, all sources, any size, no-one-sharing hidden.
  const dirty = scopeActive || kind !== 'all' || sort !== 'best' || sourceFilter !== null || hasSizeFilter(sizeFilter) || !hideNoShare;
  const thumbs = useMemo(() => stopsFor(sizeFilter), [sizeFilter]);

  const sortOptions = (
    <>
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
    </>
  );

  return (
    <Sheet
      visible={visible}
      onClose={customOpen ? () => setCustomOpen(false) : onClose}
      title={customOpen ? customSizeCopy.title : discoveryCopy.search.sortAndFilter}
      subtitle={customOpen ? customSizeCopy.subtitle : undefined}
      scroll={false}
      returnFocusRef={returnFocusRef}
    >
      {customOpen ? (
        <ScrollView style={styles.form} keyboardShouldPersistTaps="handled">
          <CustomSizeForm
            onClose={() => setCustomOpen(false)}
            current={sizeFilter}
            onApply={(f) => {
              onSizeFilterChange(f);
              setCustomOpen(false);
            }}
          />
        </ScrollView>
      ) : null}
      <ScrollView style={[styles.scroll, customOpen && styles.hidden]} keyboardShouldPersistTaps="handled">
        {sortFirst && sortOptions}
        {!sortFirst && scope}
        <SectionHeader title={discoveryCopy.search.resultType} />
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={discoveryCopy.search.resultType}>
          {RESULT_KINDS.map(key => (
            <Chip key={key} role="radio" label={RESULT_LABEL[key]} count={counts?.[key]} selected={key === kind} onPress={() => onKindChange(key)} />
          ))}
        </View>
        {sortFirst ? scope : sortOptions}
        {!scopeChanged && (sources.length > 1 || sourceFilter !== null) ? (
          <View style={styles.section}>
            <SectionHeader title={discoveryCopy.search.source} />
            <Text style={styles.caption}>{discoveryCopy.search.oneSourceResults}</Text>
            <NamedChoices items={sources} placeholder={discoveryCopy.search.findSource} selected={sources.find(s => s.id === sourceFilter)?.name}>
              {rows => (
                <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={discoveryCopy.search.source}>
                  <Chip role="radio" label={discoveryCopy.search.allSources} selected={sourceFilter === null} onPress={() => onSourceChange(null)} />
                  {rows.map(s => (
                    <Chip key={s.id} role="radio" label={s.name} count={s.count} selected={sourceFilter === s.id} onPress={() => onSourceChange(s.id)} />
                  ))}
                </View>
              )}
            </NamedChoices>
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
              valueText={sizeThumbLabels(sizeFilter)}
            />
          </View>
          <View style={styles.customRow}>
            <Button label={customSizeCopy.button} variant="ghost" onPress={() => setCustomOpen(true)} />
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

      <View style={[styles.footer, customOpen && styles.hidden]}>
        {shownCount !== null && totalCount > 0 ? (
          <Text style={styles.count} accessibilityLiveRegion="polite">{discoveryCopy.search.showingResults({ shown: shownCount, total: totalCount })}</Text>
        ) : null}
        {dirty ? <Button label={discoveryCopy.search.reset} variant="ghost" fullWidth onPress={onReset} /> : null}
        <ButtonPair>
          <Button label={discoveryCopy.search.apply} onPress={onApply} />
          <Button label={discoveryCopy.search.cancel} variant="secondary" onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
// Always render both visibility transitions so the sheet can finish closing and restore focus.
}, (before, next) => !before.visible && !next.visible);

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    hidden: { display: 'none' },
    form: { flexShrink: 1 },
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
