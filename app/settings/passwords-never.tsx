import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { spacing } from '../../constants/theme';
import { useEngineActions } from '../../context/EngineContext';
import { EmptyBlock, IconButton, ListRow } from '../../components/ui';
import { Caption } from '../../components/settings/SettingsParts';
import { PasswordPage } from '../../components/passwords/PasswordPage';
import { useTell } from '../../components/passwords/useTell';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { failure } from '../../utils/passwords/errors';
import { hostText } from '../../utils/passwords/logic';
import { usePasswordsList } from '../../utils/passwords/usePasswords';

/** The sites where "Never for this site" was tapped. */
export default function NeverAskSites() {
  const { data, error, reload } = usePasswordsList();
  const { showNotice } = useEngineActions();
  const tell = useTell();
  const remove = async (origin: string) => {
    const reply = await api.passwordsNeverRemove(origin);
    if (!reply.ok) return tell(reply, { retry: () => void remove(origin) });
    showNotice({ message: c.never.removed }, 3000);
    void reload();
  };
  return (
    <PasswordPage title={c.never.title} fill>
      <Stack.Screen options={{ headerShown: false }} />
      {error ? (
        <View style={styles.middle}><EmptyBlock error icon="warning" title={c.page.busy.title} body={failure(error)?.text} primary={error.code === 'PW_NOT_AVAILABLE' ? undefined : { label: c.tryAgain, onPress: () => void reload() }} /></View>
      ) : data?.never.length === 0 ? (
        <View style={styles.middle}><EmptyBlock icon="lock" title={c.never.empty.title} body={c.never.empty.body} /></View>
      ) : data ? (
        <FlatList data={data.never} keyExtractor={(origin) => origin} contentContainerStyle={styles.list}
          ListHeaderComponent={<View style={styles.caption}><Caption>{c.never.caption}</Caption></View>}
          renderItem={({ item }) => (
            <ListRow title={hostText(item)} accessory={<IconButton icon="close" accessibilityLabel={c.never.remove(hostText(item))} onPress={() => void remove(item)} />} />
          )} />
      ) : null}
    </PasswordPage>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, justifyContent: 'center', padding: spacing.lg },
  caption: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  list: { paddingBottom: spacing.xxl },
});
