import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { spacing } from '../../constants/theme';
import { Button, EmptyBlock, ListRow, LoadingDots, TextField } from '../../components/ui';
import { useTheme } from '../../context/ThemeContext';
import { PasswordPage } from '../../components/passwords/PasswordPage';
import { failure } from '../../utils/passwords/errors';
import { accountLine, hostText, searchRows } from '../../utils/passwords/logic';
import { usePasswordsList, usePasswordsStatus } from '../../utils/passwords/usePasswords';

/** Every saved name. The list opens without an unlock: no password is in it. */
export default function SavedPasswords() {
  const router = useRouter();
  const { colors } = useTheme();
  const { data, error, reload } = usePasswordsList();
  const { data: status } = usePasswordsStatus();
  const [query, setQuery] = useState('');
  const rows = useMemo(() => searchRows(data?.entries ?? [], query), [data, query]);
  const add = () => router.push('/settings/passwords-add' as never);
  const open = (id: string) => router.push({ pathname: '/settings/passwords-entry', params: { id } } as never);
  const bring = () => router.push('/settings/passwords-import' as never);
  const empty = !!data && data.entries.length === 0;
  const words = status?.inCharge === 'phone' ? c.list.emptyPhone : c.list.empty;
  return (
    <PasswordPage title={c.list.title} fill footer={data && !empty ? <Button fullWidth label={c.list.add} icon="plus" variant="secondary" onPress={add} /> : null}>
      <Stack.Screen options={{ headerShown: false }} />
      {error ? (
        <View style={styles.middle}>
          <EmptyBlock error icon="warning" title={c.page.busy.title} body={failure(error)?.text} primary={error.code === 'PW_NOT_AVAILABLE' ? undefined : { label: c.tryAgain, onPress: () => void reload() }} />
        </View>
      ) : !data ? (
        <View style={styles.middle} accessible accessibilityLabel={c.loading}><LoadingDots color={colors.textMuted} /></View>
      ) : empty ? (
        <View style={styles.middle}><EmptyBlock icon="lock" title={words.title} body={words.body} primary={{ label: c.list.add, onPress: add }} secondary={{ label: c.page.import, onPress: bring }} /></View>
      ) : (
        <>
          <View style={styles.search}>
            <TextField size="lg" leadingIcon="search" placeholder={c.list.search} value={query} onChangeText={setQuery} clearable autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" />
          </View>
          <FlatList
            data={rows}
            keyExtractor={(r) => r.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.list}
            ListEmptyComponent={<EmptyBlock icon="search" title={c.list.noMatch.title} body={c.list.noMatch.body} />}
            renderItem={({ item }) => (
              <ListRow title={hostText(item.origin)} subtitle={item.lost ? `${accountLine(item)} · ${c.list.erased}` : accountLine(item)} subtitleTone={item.lost ? 'danger' : undefined}
                onPress={() => open(item.id)} />
            )}
          />
        </>
      )}
    </PasswordPage>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', alignItems: 'stretch', padding: spacing.lg },
  search: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  list: { paddingBottom: spacing.xxl },
});
