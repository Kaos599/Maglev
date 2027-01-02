import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '../../constants/theme';
import { browserCopy as bc } from '../../constants/browserCopy.ts';
import { bookmarkCopy } from '../../constants/bookmarkCopy';
import { createFolder, renameFolder } from '../../utils/browser/bookmarks';
import { Button, ButtonPair, Sheet, TextField } from '../ui';
import { folderError } from './FolderPicker';

/** Names a new folder (`folder` '') or renames one. Closed when `folder` is null. */
export function FolderNameSheet({ folder, onClose, onDone }: { folder: string | null; onClose: () => void; onDone?: (name: string) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();
  const c = bookmarkCopy.folders;

  useEffect(() => {
    if (folder === null) return;
    setName(folder);
    setError(undefined);
  }, [folder]);

  const save = () => {
    if (folder === null || !name.trim()) return;
    const r = folder ? renameFolder(folder, name) : createFolder(name);
    if (r.reason !== 'ok') {
      setError(folderError(r.reason));
      return;
    }
    onDone?.(r.name);
    onClose();
  };

  return (
    <Sheet visible={folder !== null} onClose={onClose} title={folder ? c.renameTitle : c.newFolder}>
      <View style={styles.body}>
        <TextField
          label={c.nameLabel}
          value={name}
          onChangeText={(t) => {
            setName(t);
            setError(undefined);
          }}
          error={error}
          onSubmitEditing={save}
          returnKeyType="done"
          clearable
          clearLabel={bc.filter.clearName}
          onSurface
          autoCapitalize="sentences"
        />
        <ButtonPair>
          <Button label={bookmarkCopy.sheet.save} fullWidth disabled={!name.trim()} onPress={save} />
          <Button label={bookmarkCopy.sheet.cancel} variant="secondary" fullWidth onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, paddingBottom: spacing.md },
});
