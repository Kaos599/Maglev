import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, type, type ThemeColors } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { IconButton, TextField } from '../ui';
import { namedPage } from './namedPage';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';

const PAGE_SIZE = 8;

/** Keep only one page of controls mounted, with the search and category applied to the full collection. */
export function useNamedPage<T extends { name: string }>(items: readonly T[], query: string, resetKey = '') {
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [query, resetKey]);
  const { rows, page, pages } = namedPage(items, query, PAGE_SIZE, index);
  return { rows, controls: pages > 1 ? <PageControls page={page} pages={pages} go={setIndex} /> : null };
}

function PageControls({ page, pages, go }: { page: number; pages: number; go: (page: number) => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.pager}>
      <IconButton icon="back" accessibilityLabel={discoveryCopy.choices.previousPage} disabled={!page} onPress={() => go(page - 1)} />
      <Text accessibilityLiveRegion="polite" style={styles.hint}>{discoveryCopy.choices.page({ page: page + 1, pages })}</Text>
      <IconButton icon="forward" accessibilityLabel={discoveryCopy.choices.nextPage} disabled={page + 1 >= pages} onPress={() => go(page + 1)} />
    </View>
  );
}

/** Short lists stay inline. Long lists keep the selected name visible while filtering. */
export function NamedChoices<T extends { name: string }>({ items, placeholder, children, selected }: {
  items: readonly T[];
  placeholder: string;
  children: (rows: readonly T[]) => React.ReactNode;
  selected?: string;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [query, setQuery] = useState('');
  const { rows, controls } = useNamedPage(items, query);
  if (items.length <= PAGE_SIZE && !query) return <>{children(items)}</>;
  return (
    <View style={styles.stack}>
      {selected ? <Text style={styles.hint}>{discoveryCopy.choices.selected({ name: selected })}</Text> : null}
      <TextField onSurface clearable leadingIcon="search" placeholder={placeholder} value={query} onChangeText={setQuery} />
      {controls}
      {children(rows)}
      {!rows.length ? <Text style={styles.hint}>{discoveryCopy.choices.noMatches}</Text> : null}
    </View>
  );
}

const makeStyles = (c: ThemeColors) => StyleSheet.create({
  stack: { gap: spacing.sm },
  pager: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hint: { ...type.body, fontSize: type.size.md, color: c.textMuted },
});
