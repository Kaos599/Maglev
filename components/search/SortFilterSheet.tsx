import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { Button, ButtonPair, Chip, ListRow, RangeSlider, SectionHeader, Sheet, Toggle } from '../ui';
import { customSizeCopy } from '../../constants/copy';
import { NamedChoices } from './NamedChoices';
import { RESULT_KINDS, RESULT_LABEL, type ResultKind } from './resultKinds';
import { CustomSizeForm } from './CustomSizeForm';
import { SIZE_STOPS, hasSizeFilter, sizeLabel, sizeThumbLabels, stopsFor, toFilter, type SizeFilter } from './sizeRange';

export type SortKey = 'best' | 'seeders' | 'newest' | 'size' | 'name';

export const SORT_LABEL: Record<SortKey, string> = { best: 'Best match', seeders: 'Most shared', newest: 'Newest', size: 'Largest', name: 'Name' };
export const SORT_ORDER: SortKey[] = ['best', 'seeders', 'newest', 'size', 'name'];
const SORT_CAPTION: Record<SortKey, string> = {
  best: 'Names with all your words first, then the most shared.',
  seeders: 'Most people sharing first. Usually the fastest.',
  newest: 'Most recently added first.',
  size: 'Biggest files first.',
  name: 'A to Z.',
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
      <SectionHeader title="Sort by" />
      <View accessibilityRole="radiogroup" accessibilityLabel="Sort by">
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
      title={customOpen ? customSizeCopy.title : 'Sort and filter'}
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
        <SectionHeader title="Result type" />
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Result type">
          {RESULT_KINDS.map(key => (
            <Chip key={key} role="radio" label={RESULT_LABEL[key]} count={counts?.[key]} selected={key === kind} onPress={() => onKindChange(key)} />
          ))}
        </View>
        {sortFirst ? scope : sortOptions}
        {!scopeChanged && (sources.length > 1 || sourceFilter !== null) ? (
          <View style={styles.section}>
            <SectionHeader title="Source" />
            <Text style={styles.caption}>Show results from one source.</Text>
            <NamedChoices items={sources} placeholder="Find a source" selected={sources.find(s => s.id === sourceFilter)?.name}>
              {rows => (
                <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Source">
                  <Chip role="radio" label="All" selected={sourceFilter === null} onPress={() => onSourceChange(null)} />
                  {rows.map(s => (
                    <Chip key={s.id} role="radio" label={s.name} count={s.count} selected={sourceFilter === s.id} onPress={() => onSourceChange(s.id)} />
                  ))}
                </View>
              )}
            </NamedChoices>
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionHeader title="Size" />
          <Text style={styles.readout} accessibilityLiveRegion="polite">{sizeLabel(sizeFilter)}</Text>
          <View style={styles.slider}>
            <RangeSlider
              steps={SIZE_STOPS.length}
              low={thumbs.low}
              high={thumbs.high}
              onChange={(low, high) => onSizeFilterChange(toFilter(low, high))}
              labelLow="Smallest size"
              labelHigh="Largest size"
              valueText={sizeThumbLabels(sizeFilter)}
            />
          </View>
          <View style={styles.customRow}>
            <Button label={customSizeCopy.button} variant="ghost" onPress={() => setCustomOpen(true)} />
          </View>
          <Text style={styles.caption}>Files of unknown size always show.</Text>
        </View>

        <View style={styles.section}>
          <ListRow
            title="Hide torrents no one is sharing"
            subtitle="They rarely finish."
            accessory={<Toggle value={hideNoShare} onValueChange={onHideNoShareChange} accessibilityLabel="Hide torrents no one is sharing" />}
          />
        </View>
      </ScrollView>

      <View style={[styles.footer, customOpen && styles.hidden]}>
        {shownCount !== null && totalCount > 0 ? (
          <Text style={styles.count} accessibilityLiveRegion="polite">{`Showing ${shownCount} of ${totalCount} results`}</Text>
        ) : null}
        {dirty ? <Button label="Reset" variant="ghost" fullWidth onPress={onReset} /> : null}
        <ButtonPair>
          <Button label="Apply" onPress={onApply} />
          <Button label="Cancel" variant="secondary" onPress={onClose} />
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
