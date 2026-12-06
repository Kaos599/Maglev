import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack } from 'expo-router';
import { browserSettingsCopy } from '../../constants/browserSettingsCopy';
import { useTheme } from '../../context/ThemeContext';
import { useMaglevEngine } from '../../context/EngineContext';
import { ThemeColors, spacing } from '../../constants/theme';
import { EmptyBlock, ListRow, Toggle } from '../../components/ui';
import { Card, Section, SettingsPage } from '../../components/settings/SettingsParts';
import { UserScriptEditorSheet, UserScriptEnableSheet, UserScriptReviewSheet } from '../../components/settings/UserScriptSheets';
import {
  USER_SCRIPTS_CAP,
  addUserScript,
  removeUserScript,
  restoreUserScript,
  setUserScriptEnabled,
  updateUserScript,
  useUserScripts,
  type UserScript,
  type UserScriptDraft,
} from '../../utils/browser/userScripts';

const UNDO_MS = 5000;

export default function BrowserUserScriptsSettings() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useMaglevEngine();
  const scripts = useUserScripts();
  const copy = browserSettingsCopy.userScripts;

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<UserScript | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [enableId, setEnableId] = useState<string | null>(null);

  const reviewing = useMemo(() => scripts.find((s) => s.id === reviewId) ?? null, [scripts, reviewId]);
  const enabling = useMemo(() => scripts.find((s) => s.id === enableId) ?? null, [scripts, enableId]);
  const full = scripts.length >= USER_SCRIPTS_CAP;

  const handleSave = (draft: UserScriptDraft) => {
    if (editing) {
      updateUserScript(editing.id, draft);
      if (editing.enabled) {
        showNotice({ message: copy.notices.savedDisabled }, UNDO_MS);
      }
      return;
    }
    const res = addUserScript(draft);
    if (res.added) {
      showNotice({ message: copy.notices.savedDisabled }, UNDO_MS);
    }
  };

  const handleToggleRequest = (id: string, on: boolean) => {
    if (on) {
      setEnableId(id);
    } else {
      setUserScriptEnabled(id, false);
    }
  };

  const handleRemove = (script: UserScript) => {
    const removed = removeUserScript(script.id);
    if (!removed) return;
    if (reviewId === script.id) setReviewId(null);
    showNotice(
      {
        message: copy.notices.removed(removed.script.name),
        actionLabel: copy.notices.undo,
        onAction: () => restoreUserScript(removed.script, removed.index),
      },
      UNDO_MS,
    );
  };

  return (
    <SettingsPage title={browserSettingsCopy.sections.userScripts}>
      <Stack.Screen options={{ headerShown: false }} />

      <Card>
        <ListRow
          icon="plus"
          title={copy.addScript}
          subtitle={full ? copy.full(USER_SCRIPTS_CAP) : copy.addSubtitle}
          disabled={full}
          onPress={() => {
            setEditing(null);
            setEditorOpen(true);
          }}
        />
      </Card>

      {scripts.length === 0 ? (
        <EmptyBlock icon="code" title={copy.empty.title} body={copy.empty.body} />
      ) : (
        <Section title={copy.savedSection} caption={copy.caption}>
          <Card>
            {scripts.map((script, idx) => (
              <View key={script.id} style={[styles.rowWrap, idx > 0 && styles.divider]}>
                <View style={styles.rowMain}>
                  <ListRow
                    title={script.name}
                    subtitle={`${script.enabled ? copy.on : copy.off} · ${copy.sitesSummary(script.sites)}`}
                    accessibilityLabel={copy.a11y.row(script.name)}
                    onPress={() => setReviewId(script.id)}
                  />
                </View>
                <View style={styles.rowToggle}>
                  <Toggle
                    value={script.enabled}
                    onValueChange={(on) => handleToggleRequest(script.id, on)}
                    accessibilityLabel={copy.a11y.toggle(script.name)}
                  />
                </View>
              </View>
            ))}
          </Card>
        </Section>
      )}

      <UserScriptEditorSheet
        visible={editorOpen}
        onClose={() => {
          setEditorOpen(false);
          setEditing(null);
        }}
        editing={editing}
        onSave={handleSave}
      />

      <UserScriptReviewSheet
        script={reviewing}
        onClose={() => setReviewId(null)}
        onToggle={handleToggleRequest}
        onEdit={(s) => {
          setEditing(s);
          setEditorOpen(true);
        }}
        onRemove={handleRemove}
      />

      <UserScriptEnableSheet
        script={enabling}
        onClose={() => setEnableId(null)}
        onConfirm={(id) => setUserScriptEnabled(id, true)}
      />
    </SettingsPage>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    rowWrap: { flexDirection: 'row', alignItems: 'center' },
    divider: { borderTopWidth: 1, borderTopColor: c.border },
    rowMain: { flex: 1, minWidth: 0 },
    rowToggle: { paddingRight: spacing.lg },
  });
