import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../../constants/theme';
import { browserSettingsCopy } from '../../constants/browserSettingsCopy';
import { Button, ListRow, Sheet, TextField, Toggle } from '../ui';
import type { TextFieldRef } from '../ui/TextField';
import { afterSheetCloses } from '../browser/FloatingSheet';
import { validateUserScriptDraft, type UserScript, type UserScriptDraft } from '../../utils/browser/userScripts';

interface EditorProps {
  visible: boolean;
  onClose: () => void;
  editing: UserScript | null;
  onSave: (draft: UserScriptDraft) => void;
}

/**
 * Add or edit a site-specific user script: Name, Sites, and Code.
 * New scripts save disabled; Save stays off until all fields pass validation.
 */
export function UserScriptEditorSheet({ visible, onClose, editing, onSave }: EditorProps) {
  const copy = browserSettingsCopy.userScripts.editor;
  const [name, setName] = useState('');
  const [sitesText, setSitesText] = useState('');
  const [code, setCode] = useState('');
  const [touched, setTouched] = useState({ name: false, sites: false, code: false });
  const nameField = useRef<TextFieldRef>(null);

  useEffect(() => {
    if (visible) {
      setName(editing?.name ?? '');
      setSitesText(editing ? editing.sites.join('\n') : '');
      setCode(editing?.code ?? '');
      setTouched({ name: false, sites: false, code: false });
    }
  }, [visible, editing]);

  const result = validateUserScriptDraft({ name, sitesText, code });

  const handleSave = () => {
    if (!result.ok) {
      setTouched({ name: true, sites: true, code: true });
      return;
    }
    onSave(result.draft);
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editing ? copy.editTitle : copy.addTitle}
      onOpened={() => nameField.current?.focus()}
    >
      <View style={editorStyles.body}>
        <TextField
          ref={nameField}
          label={copy.nameLabel}
          value={name}
          onChangeText={(v) => {
            setName(v);
            setTouched((t) => ({ ...t, name: true }));
          }}
          placeholder={copy.namePlaceholder}
          error={touched.name && !result.ok ? result.errors.name : undefined}
          onSurface
          returnKeyType="next"
        />
        <TextField
          label={copy.sitesLabel}
          help={copy.sitesHelp}
          value={sitesText}
          onChangeText={(v) => {
            setSitesText(v);
            setTouched((t) => ({ ...t, sites: true }));
          }}
          placeholder={copy.sitesPlaceholder}
          error={touched.sites && !result.ok ? result.errors.sites : undefined}
          mono
          multiline
          minLines={2}
          maxLines={4}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          onSurface
        />
        <TextField
          label={copy.codeLabel}
          help={editing ? copy.editCodeHelp : copy.codeHelp}
          value={code}
          onChangeText={(v) => {
            setCode(v);
            setTouched((t) => ({ ...t, code: true }));
          }}
          placeholder={copy.codePlaceholder}
          error={touched.code && !result.ok ? result.errors.code : undefined}
          mono
          multiline
          minLines={6}
          maxLines={12}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          onSurface
        />
        <Button label={copy.save} variant="primary" fullWidth disabled={!result.ok} onPress={handleSave} />
      </View>
    </Sheet>
  );
}

interface ReviewProps {
  script: UserScript | null;
  onClose: () => void;
  onToggle: (id: string, enabled: boolean) => void;
  onEdit: (script: UserScript) => void;
  onRemove: (script: UserScript) => void;
}

/**
 * Review a saved script's sites and code, turn it on or off, or open Edit / Remove.
 */
export function UserScriptReviewSheet({ script, onClose, onToggle, onEdit, onRemove }: ReviewProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeReviewStyles(colors), [colors]);
  const copy = browserSettingsCopy.userScripts;

  return (
    <Sheet
      visible={script !== null}
      onClose={onClose}
      title={script?.name ?? copy.title}
      subtitle={script ? (script.enabled ? copy.on : copy.off) : undefined}
    >
      {script ? (
        <View style={styles.body}>
          <View style={styles.toggleCard}>
            <ListRow
              title={copy.review.runToggle}
              subtitle={script.enabled ? undefined : copy.review.savedDisabledNote}
              accessory={
                <Toggle
                  value={script.enabled}
                  onValueChange={(on) => {
                    if (on) {
                      const target = script;
                      onClose();
                      afterSheetCloses(() => onToggle(target.id, true));
                    } else {
                      onToggle(script.id, false);
                    }
                  }}
                  accessibilityLabel={copy.a11y.toggle(script.name)}
                />
              }
            />
          </View>

          <View style={styles.block}>
            <Text style={styles.label}>{copy.review.sitesLabel}</Text>
            <View style={styles.sites}>
              {script.sites.map((site) => (
                <View key={site} style={styles.siteTag}>
                  <Text style={styles.siteText}>{site}</Text>
                </View>
              ))}
            </View>
          </View>

          <View style={styles.block}>
            <Text style={styles.label}>{copy.review.codeLabel}</Text>
            <View style={styles.codeBox}>
              <Text selectable style={styles.codeText}>
                {script.code}
              </Text>
            </View>
          </View>

          <View style={styles.actions}>
            <View style={styles.actionItem}>
              <Button
                label={copy.review.edit}
                icon="pencil"
                variant="secondary"
                fullWidth
                onPress={() => {
                  const target = script;
                  onClose();
                  afterSheetCloses(() => onEdit(target));
                }}
              />
            </View>
            <View style={styles.actionItem}>
              <Button
                label={copy.review.remove}
                icon="trash"
                variant="danger"
                fullWidth
                onPress={() => {
                  const target = script;
                  onClose();
                  afterSheetCloses(() => onRemove(target));
                }}
              />
            </View>
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}

interface EnableProps {
  script: UserScript | null;
  onClose: () => void;
  onConfirm: (id: string) => void;
}

/**
 * Trust warning shown before enabling any script: explains the risks on signed-in sites,
 * lists the allowed sites (noting subdomains are covered), and offers Keep off / Enable script.
 */
export function UserScriptEnableSheet({ script, onClose, onConfirm }: EnableProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeReviewStyles(colors), [colors]);
  const copy = browserSettingsCopy.userScripts.enableWarning;

  return (
    <Sheet visible={script !== null} onClose={onClose} title={copy.title} subtitle={script?.name}>
      {script ? (
        <View style={styles.body}>
          <View style={styles.warningBox}>
            <Text style={styles.warningBody}>{copy.body}</Text>
            <Text style={styles.warningNote}>{copy.reviewNote}</Text>
          </View>

          <View style={styles.block}>
            <Text style={styles.label}>{copy.sitesLabel}</Text>
            <View style={styles.sites}>
              {script.sites.map((site) => (
                <View key={site} style={styles.siteTag}>
                  <Text style={styles.siteText}>{site}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.subdomainsNote}>{copy.subdomainsNote}</Text>
          </View>

          <View style={styles.actions}>
            <View style={styles.actionItem}>
              <Button label={copy.keepOff} variant="secondary" fullWidth onPress={onClose} />
            </View>
            <View style={styles.actionItem}>
              <Button
                label={copy.confirm}
                variant="primary"
                fullWidth
                onPress={() => {
                  onConfirm(script.id);
                  onClose();
                }}
              />
            </View>
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}

const editorStyles = StyleSheet.create({
  body: { gap: spacing.md, paddingBottom: spacing.lg },
});

const makeReviewStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.lg, paddingBottom: spacing.lg },
    toggleCard: {
      backgroundColor: c.bg,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
    },
    block: { gap: spacing.xs },
    label: { ...type.bodyStrong, fontSize: type.size.sm, color: c.textMuted },
    sites: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    siteTag: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    siteText: { ...type.mono, fontSize: type.size.sm, color: c.text },
    codeBox: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.md,
      padding: spacing.md,
    },
    codeText: { ...type.mono, fontSize: type.size.sm, color: c.text },
    actions: { flexDirection: 'row', gap: spacing.sm },
    actionItem: { flex: 1 },
    warningBox: {
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.warning,
      borderRadius: radius.md,
      padding: spacing.md,
      gap: spacing.sm,
    },
    warningBody: { ...type.body, fontSize: type.size.base, color: c.text },
    warningNote: { ...type.bodyStrong, fontSize: type.size.sm, color: c.warning },
    subdomainsNote: { ...type.body, fontSize: type.size.sm, color: c.textMuted, marginTop: spacing.xs },
  });
