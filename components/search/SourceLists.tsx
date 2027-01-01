import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, type, type ThemeColors } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { readLists, writeLists } from '../../utils/prefs/sourceLists';
import { deleteList, LIST_NAME_LIMIT, saveList, type SourceList } from '../../utils/search/sourceLists';
import { Card } from '../settings/SettingsParts';
import { NamedChoices } from './NamedChoices';
import { notifyListEdit } from './listEdits';
import { haptic } from '../../constants/haptics';
import { decisionCopy } from '../../constants/decisionCopy.ts';
import { sourceEditErrors } from '../../constants/copy';
import { Banner, Button, ButtonPair, Chip, ListRow, Sheet, TextField } from '../ui';
import type { ProviderInfo } from './meta';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';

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
      <Card>
        <ListRow
          title={discoveryCopy.sourceLists.title}
          subtitle={discoveryCopy.sourceLists.subtitle}
          pressableRef={trigger}
          onPress={() => {
            setLists(readLists());
            setOpen(true);
          }}
        />
      </Card>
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
            {failed ? <Banner tone="danger" title={sourceEditErrors.save} /> : null}
            <ButtonPair>
              <Button label={discoveryCopy.sourceLists.save} disabled={!next} onPress={save} />
              <Button label={discoveryCopy.sourceLists.cancel} variant="secondary" onPress={() => {
                setDraft(null);
                setFailed(false);
              }} />
            </ButtonPair>
          </View>
        ) : undefined}
        title={deleting ? discoveryCopy.sourceLists.deleteTitle : draft ? draft.previous ? discoveryCopy.sourceLists.editTitle : discoveryCopy.sourceLists.newList : title}
        subtitle={deleting ? draft?.previous ?? '' : discoveryCopy.sourceLists.note}
      >
        {!lists ? (
          <View style={styles.stack}>
            <Banner tone="danger" title={sourceEditErrors.read} />
            <Button label={discoveryCopy.sourceLists.close} variant="secondary" onPress={close} />
          </View>
        ) : deleting ? (
          <View style={styles.stack}>
            {failed ? <Banner tone="danger" title={sourceEditErrors.remove} /> : null}
            <ButtonPair>
              <Button label={discoveryCopy.sourceLists.deleteList} variant="dangerFilled" guardKey="delete-list" onPress={remove} />
              <Button label={decisionCopy.cancel.sourceList} variant="secondary" onPress={() => { setDeleting(false); setFailed(false); }} />
            </ButtonPair>
          </View>
        ) : draft ? (
          <View style={styles.stack}>
            <TextField
              label={discoveryCopy.sourceLists.name}
              onSurface
              maxLength={LIST_NAME_LIMIT}
              value={draft.name}
              onChangeText={name => setDraft({ ...draft, name })}
              error={draft.name.trim() && draft.ids.length && !next ? discoveryCopy.sourceLists.nameTaken : undefined}
            />
            <Text style={styles.help}>{discoveryCopy.sourceLists.chooseSources}</Text>
            {hidden.length ? (
              <Button label={discoveryCopy.sourceLists.removeUnavailable({ count: hidden.length })} variant="ghost" onPress={() => setDraft({ ...draft, ids: draft.ids.filter(id => !hidden.includes(id)) })} />
            ) : null}
            <NamedChoices items={choices} placeholder={discoveryCopy.sourceLists.filterSources}>
              {rows => (
                <View style={styles.wrap}>
                  {rows.map(p => {
                    const checked = checkedIds.has(p.id);
                    const label = on.has(p.id) && !p.turnedOff ? p.name : discoveryCopy.sourceLists.offName({ name: p.name });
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
            {draft.previous ? <Button label={discoveryCopy.sourceLists.deleteList} variant="ghostDanger" onPress={() => { haptic('warn'); setFailed(false); setDeleting(true); }} /> : null}
          </View>
        ) : (
          <View style={styles.stack}>
            <NamedChoices items={lists} placeholder={discoveryCopy.sourceLists.findList}>
              {rows => rows.map(list => (
                <Button
                  key={list.name}
                  icon="pencil"
                  label={list.name}
                  accessibilityLabel={discoveryCopy.sourceLists.editNamed({ name: list.name })}
                  variant="secondary"
                  onPress={() => setDraft({ ...list, previous: list.name })}
                />
              ))}
            </NamedChoices>
            <ButtonPair>
              <Button label={discoveryCopy.sourceLists.newList} onPress={() => setDraft({ name: '', previous: null, ids: [] })} />
              <Button label={discoveryCopy.sourceLists.close} variant="secondary" onPress={close} />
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
