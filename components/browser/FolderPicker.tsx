import React, { useEffect, useMemo, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../constants/theme';
import { bookmarkCopy } from '../../constants/bookmarkCopy';
import { createFolder, useFolders, type FolderReason } from '../../utils/browser/bookmarks';
import { Button, ListRow, TextField } from '../ui';

export const folderError = (reason: FolderReason): string | undefined =>
  reason === 'exists' ? bookmarkCopy.folders.exists : reason === 'full' ? bookmarkCopy.folders.full : undefined;

/**
 * The rows that pick a folder: No folder, each folder, then New folder, which turns into a name field in place (a sheet
 * never opens a second sheet). `selected` is '' for the top level and null when the choices have no single answer.
 * `pending` holds what makes the typed folder while its name is still in the field, for a sheet with its own Save. It
 * answers with the folder's name, or null after showing why the name was refused.
 */
export function FolderPicker({ selected, onPick, pending }: {
  selected: string | null;
  onPick: (folder: string) => void;
  pending?: RefObject<(() => string | null) | null>;
}) {
  const styles = useMemo(makeStyles, []);
  const folders = useFolders();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();
  const c = bookmarkCopy.folders;

  const create = (): string | null => {
    const r = createFolder(name);
    // A name that is taken picks that folder: it is what was asked for.
    if (r.reason === 'ok' || r.reason === 'exists') {
      setAdding(false);
      setName('');
      onPick(r.name);
      return r.name;
    }
    setError(folderError(r.reason));
    return null;
  };
  useEffect(() => {
    if (!pending) return;
    pending.current = adding && name.trim() ? create : null;
    return () => { pending.current = null; };
  });

  return (
    <View>
      {['', ...folders].map((f) => (
        <ListRow key={f} icon={f ? 'folder' : 'bookmark'} title={f || c.none} selected={selected === f} onPress={() => {
          // A tap on a folder replaces a name that was only typed.
          setAdding(false);
          setName('');
          setError(undefined);
          onPick(f);
        }} />
      ))}
      {adding ? (
        <View style={styles.adding}>
          <TextField
            label={c.nameLabel}
            value={name}
            onChangeText={(t) => {
              setName(t);
              setError(undefined);
            }}
            error={error}
            onSubmitEditing={create}
            returnKeyType="done"
            autoFocus
            onSurface
            autoCapitalize="sentences"
          />
          <Button label={c.create} variant="secondary" fullWidth disabled={!name.trim()} onPress={create} />
        </View>
      ) : (
        <ListRow icon="plus" title={c.newFolder} onPress={() => setAdding(true)} />
      )}
    </View>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    adding: { gap: spacing.sm, paddingVertical: spacing.sm },
  });
