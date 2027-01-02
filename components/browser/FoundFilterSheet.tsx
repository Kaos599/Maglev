import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, touch, type } from '../../constants/theme';
import { customSizeCopy, foundTray } from '../../constants/copy';
import { CustomSizeForm } from '../search/CustomSizeForm';
import { hasSizeFilter, sizeLabel, sizeThumbLabels, stopsFor, toFilter } from '../search/sizeRange';
import { Button, ButtonPair, Chip, ListRow, RangeSlider, SectionHeader, Sheet, Toggle, useNarrowText } from '../ui';
import { FILE_SIZE_STOPS, NO_FILTERS, filterCount, type FileFilters, type FileSort } from './foundList';

const SORTS: readonly FileSort[] = ['largest', 'newest', 'name', 'found'];

export interface FoundFilterSheetProps {
  /** Return the Files sheet when filters close. */
  tray: React.ReactElement;
  visible: boolean;
  onClose: () => void;
  sort: FileSort;
  onSort: (sort: FileSort) => void;
  filters: FileFilters;
  onFilters: (change: Partial<FileFilters>) => void;
  /** The formats of the chosen types. */
  formats: readonly string[];
  /** "Hide small files", the setting kept for every page. */
  hideSmall: boolean;
  onHideSmall: (next: boolean) => void;
  /** "Show all images", for this tab. */
  allImages: boolean;
  onAllImages: (next: boolean) => void;
  shownCount: number;
  totalCount: number;
}

/** Sort and filter for the Files list. Every change shows at once in the list under it. */
export function FoundFilterSheet({ tray, visible, onClose, sort, onSort, filters, onFilters, formats, hideSmall, onHideSmall, allImages, onAllImages, shownCount, totalCount }: FoundFilterSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [customOpen, setCustomOpen] = useState(false);
  useEffect(() => {
    if (!visible) setCustomOpen(false);
  }, [visible]);
  const narrow = useNarrowText();
  const thumbs = useMemo(() => stopsFor(filters.size, FILE_SIZE_STOPS), [filters.size]);
  const changed = sort !== 'largest' || filterCount(filters) > 0 || !hideSmall || allImages;
  const reset = () => {
    onSort('largest');
    onHideSmall(true);
    if (allImages) onAllImages(false);
    onFilters({ size: NO_FILTERS.size, unknownSize: true, formats: NO_FILTERS.formats, hideInTransfers: false });
  };
  const toggleFormat = (f: string) => onFilters({ formats: new Set(filters.formats.has(f) ? [...filters.formats].filter((x) => x !== f) : [...filters.formats, f]) });

  const customSize = <Button label={customSizeCopy.button} variant="ghost" onPress={() => setCustomOpen(true)} />;

  if (!visible) return tray;
  return (
    <Sheet
      visible={visible}
      onClose={customOpen ? () => setCustomOpen(false) : onClose}
      title={customOpen ? customSizeCopy.title : foundTray.sortAndFilter}
      subtitle={customOpen ? customSizeCopy.subtitle : undefined}
      scroll={false}
      // A size limit brings the switch for unknown sizes, and any change brings Reset. With one height for the sheet
      // both take room below, and the slider stays under the finger that drags it.
      fixedHeight
      footer={customOpen ? undefined :
        <View style={styles.footer}>
          <Text style={styles.count} accessibilityLiveRegion="polite">{foundTray.showing(shownCount, totalCount)}</Text>
          <ButtonPair>
            <Button label={foundTray.done} variant="primary" fullWidth onPress={onClose} />
            {changed ? <Button label={foundTray.reset} variant="secondary" fullWidth onPress={reset} /> : null}
          </ButtonPair>
        </View>
      }
    >
      {customOpen ? (
        <ScrollView style={styles.form} keyboardShouldPersistTaps="handled">
          <CustomSizeForm
            onClose={() => setCustomOpen(false)}
            current={filters.size}
            onApply={(size) => {
              onFilters({ size });
              setCustomOpen(false);
            }}
          />
        </ScrollView>
      ) : null}
      <ScrollView style={[styles.scroll, customOpen && styles.hidden]} keyboardShouldPersistTaps="handled">
        <SectionHeader title={foundTray.sortBy} />
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={foundTray.sortBy}>
          {SORTS.map((s) => (
            <Chip key={s} role="radio" label={foundTray.sorts[s]} selected={sort === s} onPress={() => onSort(s)} />
          ))}
        </View>

        <View style={styles.section}>
          <SectionHeader title={foundTray.size} />
          <View style={[styles.sizeRow, narrow && styles.sizeRowAlone]}>
            {/* One line for every size, or the slider would move under the finger. With large text it has the row to itself. Not a live region: the slider says its own value. */}
            <Text style={styles.readout} numberOfLines={1} adjustsFontSizeToFit>{sizeLabel(filters.size)}</Text>
            {narrow ? null : customSize}
          </View>
          {/* The slider places its thumbs from the left, so it stays left to right in every language. */}
          <View style={styles.slider}>
            <RangeSlider
              steps={FILE_SIZE_STOPS.length}
              low={thumbs.low}
              high={thumbs.high}
              onChange={(low, high) => onFilters({ size: toFilter(low, high, FILE_SIZE_STOPS) })}
              labelLow={foundTray.smallestSize}
              labelHigh={foundTray.largestSize}
              valueText={sizeThumbLabels(filters.size)}
            />
          </View>
          {narrow ? customSize : null}
          {hasSizeFilter(filters.size) ? (
            <ListRow
              title={foundTray.unknownTitle}
              subtitle={foundTray.unknownBody}
              accessory={<Toggle value={filters.unknownSize} onValueChange={(unknownSize) => onFilters({ unknownSize })} accessibilityLabel={foundTray.unknownTitle} />}
            />
          ) : null}
        </View>

        {formats.length > 1 || filters.formats.size > 0 ? (
          <View style={styles.section}>
            <SectionHeader title={foundTray.format} />
            <View style={styles.chips}>
              {formats.map((f) => (
                <Chip key={f} role="checkbox" label={f} selected={filters.formats.has(f)} onPress={() => toggleFormat(f)} />
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionHeader title={foundTray.showSection} />
          <ListRow
            title={foundTray.allImages}
            subtitle={foundTray.allImagesBody}
            accessory={<Toggle value={allImages} onValueChange={onAllImages} accessibilityLabel={foundTray.allImagesLabel} />}
          />
        </View>

        <View style={styles.section}>
          <SectionHeader title={foundTray.hideSection} />
          <ListRow
            title={foundTray.smallFiles}
            subtitle={foundTray.smallFilesBody}
            accessory={<Toggle value={hideSmall} onValueChange={onHideSmall} accessibilityLabel={foundTray.hideSmall} />}
          />
          <ListRow
            title={foundTray.transferFiles}
            accessory={<Toggle value={filters.hideInTransfers} onValueChange={(hideInTransfers) => onFilters({ hideInTransfers })} accessibilityLabel={foundTray.hideTransferFiles} />}
          />
        </View>
      </ScrollView>
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    // Rows and section titles bring their own side padding: without this they stand in from the sheet's title.
    hidden: { display: 'none' },
    form: { flexShrink: 1 },
    scroll: { flexGrow: 0, flexShrink: 1, marginHorizontal: -spacing.lg },
    section: { marginTop: spacing.md },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg },
    sizeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min, paddingLeft: spacing.lg },
    sizeRowAlone: { paddingRight: spacing.lg },
    readout: { ...type.mono, flex: 1, minWidth: 0, fontSize: type.size.base, color: c.text },
    slider: { paddingHorizontal: spacing.md, direction: 'ltr' },
    footer: { gap: spacing.sm },
    count: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
  });
