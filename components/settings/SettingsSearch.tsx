import React, { useEffect, useMemo, useState } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { Keyboard, StyleSheet, Text } from 'react-native';
import { useRootNavigationState, useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { ListRow, TextField } from '../ui';
import { Card } from './SettingsParts';
import { SettingEntry, searchSettings } from '../../utils/settingsIndex';

/** Search field for the Settings tab. */
export function SettingsSearchField({ query, onChangeQuery }: { query: string; onChangeQuery: (q: string) => void }) {
  return (
    <TextField
      leadingIcon="search"
      clearable
      clearLabel={settingsBCopy.settings.search.clear}
      size="lg"
      value={query}
      onChangeText={onChangeQuery}
      placeholder={settingsBCopy.settings.search.title}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      accessibilityLabel={settingsBCopy.settings.search.title}
    />
  );
}

/** Results for a non-empty query: one row per matching setting, opening the page that holds it. */
export function SettingsSearchResults({ query }: { query: string }) {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const results = useMemo(() => searchSettings(query), [query]);
  if (results.length === 0) {
    return <Text style={s.empty}>{settingsBCopy.settings.search.noMatch({ query: query.trim() })}</Text>;
  }
  return (
    <Card>
      {results.map((entry) => (
        <ResultRow key={entry.id} entry={entry} />
      ))}
    </Card>
  );
}

function ResultRow({ entry }: { entry: SettingEntry }) {
  const router = useRouter();
  // On a cold start a tap can land before the root layout has mounted; pushing then throws. Wait for it.
  const ready = Boolean(useRootNavigationState()?.key);
  const [pending, setPending] = useState(false);
  const subtitle = entry.section
    ? settingsBCopy.settings.search.resultLocation({ page: entry.pageTitle, section: entry.section })
    : entry.page === 'language' ? settingsBCopy.settings.sections.general : entry.pageTitle;
  const open = () => {
    // A route may carry its own query (for example /stats?sheet=ticket). Router params replace the pathname's query,
    // so split it out and send both, or the screen never sees the query.
    const [pathname, query = ''] = (entry.route ?? `/settings/${entry.page}`).split('?');
    const routeParams = Object.fromEntries(new URLSearchParams(query));
    Keyboard.dismiss();
    router.push({ pathname: pathname as never, params: { ...routeParams, focus: entry.id } });
  };
  useEffect(() => {
    if (pending && ready) {
      setPending(false);
      open();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, ready]);
  const onPress = () => {
    if (ready) open();
    else setPending(true);
  };
  return <ListRow title={entry.title} subtitle={subtitle} onPress={onPress} />;
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    empty: {
      ...type.body,
      fontSize: type.size.base,
      color: c.textMuted,
      paddingHorizontal: spacing.xs,
    },
  });
