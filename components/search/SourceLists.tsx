import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { radius, spacing, touch, type, type ThemeColors } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { readLists, writeLists } from '../../utils/prefs/sourceLists';
import { deleteList, LIST_NAME_LIMIT, saveList, type SourceList } from '../../utils/search/sourceLists';
import { PixelIcon } from '../PixelIcon';
import { Button, ButtonPair, Chip, IconButton, PressableScale, Sheet, TextField } from '../ui';
import type { ProviderInfo } from './meta';

interface Props {
  active: SourceList | null;
  onPick: (list: SourceList | null) => void;
  onDeleteActive: () => void;
  providers: Map<string, ProviderInfo>;
  enabled: string[];
  adult: boolean;
}

interface Draft extends SourceList {
  previous: string | null;
}

/** A saved list narrows only this Search screen. Closing the editor discards its draft. */
export function SourceLists({ active, onPick, onDeleteActive, providers, enabled, adult }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const trigger = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<SourceList[] | null>(null);
  const [filter, setFilter] = useState('');
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState(false);
  const next = draft && lists ? saveList(lists, draft.previous, draft) : null;
  const close = () => {
    setOpen(false);
    setFailed(false);
    setFilter('');
    setDraft(null);
    setDeleting(false);
  };
  const pick = (list: SourceList | null) => {
    onPick(list);
    close();
  };
  const commit = (rows: SourceList[]) => {
    try {
      writeLists(rows);
      setLists(rows);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };
  const save = () => {
    if (!draft || !next) return;
    if (!commit(next)) return;
    pick(next.find(list => list.name === draft.name.trim())!);
  };
  const remove = () => {
    if (!draft?.previous || !lists) return;
    const remaining = deleteList(lists, draft.previous);
    if (!commit(remaining)) return;
    if (active?.name === draft.previous) onDeleteActive();
    close();
  };
  const needle = filter.trim().toLowerCase();
  const choices = [...providers.values()].filter(p => (adult || !p.nsfw) && p.name.toLowerCase().includes(needle));
  const hidden = draft?.ids.filter(id => !providers.has(id) || (!adult && providers.get(id)?.nsfw)) ?? [];
  return (
    <View style={styles.picker}>
      <PressableScale
        pressableRef={trigger}
        accessibilityRole="button"
        accessibilityLabel={`Source lists, ${active?.name ?? 'All sources'}`}
        onPress={() => {
          setLists(readLists());
          setOpen(true);
        }}
        style={[styles.trigger, active && styles.active]}
      >
        <Text numberOfLines={1} style={styles.name}>{active?.name ?? 'Lists'}</Text>
        <PixelIcon name="chevron-down" size={16} color={active ? colors.accentText : colors.textMuted} />
      </PressableScale>
      <Sheet
        visible={open}
        returnFocusRef={trigger}
        onClose={close}
        onBack={() => {
          setFailed(false);
          setFilter('');
          if (deleting) setDeleting(false);
          else if (draft) setDraft(null);
          else return false;
          return true;
        }}
        variant={draft && !deleting ? 'full' : 'docked'}
        footer={draft && !deleting ? (
          <View style={styles.stack}>
            {failed ? <Text accessibilityRole="alert" style={styles.error}>Couldn't save the list. Check your storage and try again.</Text> : null}
            <ButtonPair>
              <Button label="Save and use" disabled={!next} onPress={save} />
              <Button label="Cancel" variant="secondary" onPress={() => {
                setDraft(null);
                setFilter('');
                setFailed(false);
              }} />
            </ButtonPair>
          </View>
        ) : undefined}
        title={deleting ? 'Delete list?' : draft ? draft.previous ? 'Edit list' : 'New list' : 'Source lists'}
        subtitle={deleting ? draft?.previous ?? '' : "Only sources that are on can answer. Lists don't change your watches."}
      >
        {!lists ? (
          <View style={styles.stack}>
            <Text accessibilityRole="alert" style={styles.error}>Couldn't read your lists. Try opening them again.</Text>
            <Button label="Close" variant="secondary" onPress={close} />
          </View>
        ) : deleting ? (
          <View style={styles.stack}>
            {failed ? <Text accessibilityRole="alert" style={styles.error}>Couldn't delete the list. Try again.</Text> : null}
            <ButtonPair>
              <Button label="Delete list" variant="dangerFilled" guardKey="delete-list" onPress={remove} />
              <Button label="Cancel" variant="secondary" onPress={() => { setDeleting(false); setFailed(false); }} />
            </ButtonPair>
          </View>
        ) : draft ? (
          <View style={styles.stack}>
            <TextField
              label="List name"
              onSurface
              maxLength={LIST_NAME_LIMIT}
              value={draft.name}
              onChangeText={name => setDraft({ ...draft, name })}
              error={draft.name.trim() && draft.ids.length && !next ? 'Choose a different name.' : undefined}
            />
            <Text style={styles.help}>Choose at least one source. Turn sources on or off in Settings.</Text>
            <TextField onSurface leadingIcon="search" clearable placeholder="Filter sources" value={filter} onChangeText={setFilter} />
            {!choices.length ? <Text style={styles.help}>No matching sources</Text> : null}
            <View style={styles.wrap}>
              {choices.map(p => {
                const checked = draft.ids.includes(p.id);
                const label = enabled.includes(p.id) && !p.turnedOff ? p.name : `${p.name} (off)`;
                return (
                  <Chip
                    key={p.id}
                    role="checkbox"
                    label={label}
                    selected={checked}
                    onPress={() => setDraft({ ...draft, ids: checked ? draft.ids.filter(id => id !== p.id) : [...draft.ids, p.id] })}
                  />
                );
              })}
            </View>
            {hidden.length ? (
              <Button label={`Remove unavailable sources (${hidden.length})`} variant="ghost" onPress={() => setDraft({ ...draft, ids: draft.ids.filter(id => !hidden.includes(id)) })} />
            ) : null}
            {draft.previous ? <Button label="Delete list" variant="ghostDanger" onPress={() => { setFailed(false); setDeleting(true); }} /> : null}
          </View>
        ) : (
          <View style={styles.stack}>
            <View accessibilityRole="radiogroup" accessibilityLabel="Source list" style={styles.stack}>
              <View style={styles.row}>
                <Chip role="radio" label="All sources" selected={!active} onPress={() => pick(null)} />
              </View>
              {lists.map(list => (
                <View key={list.name} style={styles.row}>
                  <View style={styles.choice}>
                    <Chip role="radio" label={list.name} selected={list.name === active?.name} onPress={() => pick(list)} />
                  </View>
                  <IconButton icon="pencil" accessibilityLabel={`Edit ${list.name}`} onPress={() => setDraft({ ...list, previous: list.name })} />
                </View>
              ))}
            </View>
            <ButtonPair>
              <Button label="New list" onPress={() => setDraft({ name: '', previous: null, ids: [] })} />
              <Button label="Close" variant="secondary" onPress={close} />
            </ButtonPair>
          </View>
        )}
      </Sheet>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    picker: { maxWidth: '40%' },
    trigger: { minHeight: touch.min, minWidth: touch.min, borderWidth: 1, borderColor: c.border, borderRadius: radius.pill, backgroundColor: c.surface, paddingHorizontal: spacing.md, gap: spacing.xs, alignItems: 'center', flexDirection: 'row' },
    active: { borderColor: c.accent },
    name: { ...type.bodyStrong, fontSize: type.size.base, color: c.text, flexShrink: 1 },
    error: { ...type.body, fontSize: type.size.base, color: c.danger },
    help: { ...type.body, fontSize: type.size.base, color: c.textMuted },
    stack: { gap: spacing.md },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    choice: { flexShrink: 1 },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });
