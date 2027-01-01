import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, type, type ThemeColors } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { readLists, writeLists } from '../../utils/prefs/sourceLists';
import { deleteList, LIST_NAME_LIMIT, saveList, type SourceList } from '../../utils/search/sourceLists';
import { FocusAnchor, rowKey } from '../settings/settingsFocus';
import { NamedChoices } from './NamedChoices';
import { notifyListEdit } from './listEdits';
import { haptic } from '../../constants/haptics';
import { sourceCheckCopy } from '../../constants/copy';
import { Banner, Button, ButtonPair, Chip, Sheet, TextField } from '../ui';
import type { ProviderInfo } from './meta';

interface Props {
  title: string;
  providers: Map<string, ProviderInfo>;
  enabled: string[];
  adult: boolean;
}

interface Draft extends SourceList {
  previous: string | null;
}

/** A saved list narrows only this Search screen. Closing the editor discards its draft. */
export function SourceLists({ title, providers, enabled, adult }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const trigger = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [lists, setLists] = useState<SourceList[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState(false);
  const next = draft && lists ? saveList(lists, draft.previous, draft) : null;
  const close = () => {
    setOpen(false);
    setFailed(false);
    setDraft(null);
    setDeleting(false);
  };
  const commit = (rows: SourceList[]) => {
    try {
      writeLists(rows);
      setLists(rows);
      return true;
    } catch {
      haptic('fail');
      setFailed(true);
      return false;
    }
  };
  const save = () => {
    if (!draft || !next) return;
    if (!commit(next)) return;
    if (draft.previous) notifyListEdit(draft.previous, next.find(list => list.name === draft.name.trim())!);
    close();
  };
  const remove = () => {
    if (!draft?.previous || !lists) return;
    const remaining = deleteList(lists, draft.previous);
    if (!commit(remaining)) return;
    notifyListEdit(draft.previous, null);
    close();
  };
  const choices = useMemo(() => [...providers.values()].filter(p => adult || !p.nsfw), [providers, adult]);
  const checkedIds = new Set(draft?.ids);
  const on = new Set(enabled);
  const hidden = draft?.ids.filter(id => !providers.has(id) || (!adult && providers.get(id)?.nsfw)) ?? [];
  return (
    <>
      <FocusAnchor anchorKey={rowKey('Source lists')}>
        <Button label="Lists" accessibilityLabel={title} icon="bookmark" stacked variant="ghost" buttonRef={trigger}
          onPress={() => {
            const saved = readLists();
            if (!saved) haptic('fail');
            setLists(saved);
            setOpen(true);
          }} />
      </FocusAnchor>
      <Sheet
        visible={open}
        returnFocusRef={trigger}
        onClose={close}
        onBack={() => {
          setFailed(false);
          if (deleting) setDeleting(false);
          else if (draft) setDraft(null);
          else return false;
          return true;
        }}
        variant={draft && !deleting ? 'full' : 'docked'}
        footer={draft && !deleting ? (
          <View style={styles.stack}>
            {failed ? <Banner tone="danger" title={sourceCheckCopy.listSaveFailed} /> : null}
            <ButtonPair>
              <Button label="Save" disabled={!next} onPress={save} />
              <Button label="Cancel" variant="secondary" onPress={() => {
                setDraft(null);
                setFailed(false);
              }} />
            </ButtonPair>
          </View>
        ) : undefined}
        title={deleting ? 'Delete list?' : draft ? draft.previous ? 'Edit list' : 'New list' : title}
        subtitle={deleting ? draft?.previous ?? '' : "Only sources that are on can answer. Lists don't change your watches."}
      >
        {!lists ? (
          <View style={styles.stack}>
            <Banner tone="danger" title={sourceCheckCopy.listReadFailed} />
            <Button label="Close" variant="secondary" onPress={close} />
          </View>
        ) : deleting ? (
          <View style={styles.stack}>
            {failed ? <Banner tone="danger" title={sourceCheckCopy.listDeleteFailed} /> : null}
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
            <Text style={styles.help}>Choose at least one source. Only sources that are on will be searched.</Text>
            {hidden.length ? (
              <Button label={`Remove unavailable sources (${hidden.length})`} variant="ghost" onPress={() => setDraft({ ...draft, ids: draft.ids.filter(id => !hidden.includes(id)) })} />
            ) : null}
            <NamedChoices items={choices} placeholder="Filter sources">
              {rows => (
                <View style={styles.wrap}>
                  {rows.map(p => {
                    const checked = checkedIds.has(p.id);
                    const label = on.has(p.id) && !p.turnedOff ? p.name : `${p.name} (off)`;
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
              )}
            </NamedChoices>
            {draft.previous ? <Button label="Delete list" variant="ghostDanger" onPress={() => { haptic('warn'); setFailed(false); setDeleting(true); }} /> : null}
          </View>
        ) : (
          <View style={styles.stack}>
            <NamedChoices items={lists} placeholder="Find a list">
              {rows => rows.map(list => (
                <Button
                  key={list.name}
                  icon="pencil"
                  label={list.name}
                  accessibilityLabel={`Edit ${list.name}`}
                  variant="secondary"
                  onPress={() => setDraft({ ...list, previous: list.name })}
                />
              ))}
            </NamedChoices>
            <ButtonPair>
              <Button label="New list" onPress={() => setDraft({ name: '', previous: null, ids: [] })} />
              <Button label="Close" variant="secondary" onPress={close} />
            </ButtonPair>
          </View>
        )}
      </Sheet>
    </>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    help: { ...type.body, fontSize: type.size.base, color: c.textMuted },
    stack: { gap: spacing.md, paddingHorizontal: spacing.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });
