import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { browserCopy as bc } from '../../constants/browserCopy.ts';
import { bookmarkCopy } from '../../constants/bookmarkCopy';
import { useBookmarks, useFolders, findBookmark, folderOf, moveToFolder, renameBookmark } from '../../utils/browser/bookmarks';
import { Button, ButtonPair, Sheet, TextField } from '../ui';
import { addWithNotice, removeWithUndo } from './bookmarkActions';
import { FolderPicker } from './FolderPicker';

export interface BookmarkSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The page's address. A page that is already bookmarked opens the sheet in edit mode. */
  url: string;
  /** The page's title, offered as the name when adding. */
  title: string;
}

/**
 * Add or edit a bookmark. The name and folder are editable; the address is shown as it is and can't change (a different
 * address is a different bookmark). Editing also offers Remove, with Undo.
 */
export function BookmarkSheet({ visible, onClose, url, title }: BookmarkSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useEngineActions();
  const list = useBookmarks();
  const existing = findBookmark(list, url);
  const folders = useFolders();
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const typedFolder = useRef<(() => string | null) | null>(null);

  useEffect(() => {
    if (visible) {
      setName(existing?.title ?? title);
      setFolder(existing ? folderOf(existing, folders) : '');
    }
    // Only when the sheet opens: later list changes must not overwrite what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const save = () => {
    // A folder name typed but not created yet is meant for this bookmark.
    const into = typedFolder.current ? typedFolder.current() : folder;
    if (into === null) return;
    if (existing) {
      renameBookmark(existing.id, name);
      // Only a change is written: a bookmark whose folder is unknown keeps its reference.
      if (into !== folderOf(existing, folders)) moveToFolder([existing.id], into);
    } else addWithNotice(url, name, showNotice, { folder: into });
    onClose();
  };

  const c = bookmarkCopy.sheet;
  return (
    <Sheet visible={visible} onClose={onClose} title={existing ? c.editTitle : c.addTitle} testID="bookmark-sheet">
      <View style={styles.body}>
        <TextField
          label={c.nameLabel}
          value={name}
          onChangeText={setName}
          onSubmitEditing={save}
          returnKeyType="done"
          clearable
          clearLabel={bc.filter.clearName}
          onSurface
          autoCapitalize="sentences"
        />
        <View>
          <Text style={styles.addressLabel}>{bookmarkCopy.folders.heading}</Text>
          <FolderPicker selected={folder} onPick={setFolder} pending={typedFolder} />
        </View>
        <View style={styles.address}>
          <Text style={styles.addressLabel}>{c.addressLabel}</Text>
          <Text style={styles.addressValue} selectable numberOfLines={2}>
            {url}
          </Text>
        </View>
        {existing ? (
          <Button
            icon="trash"
            label={bookmarkCopy.menu.remove}
            variant="ghostDanger"
            fullWidth
            onPress={() => {
              onClose();
              removeWithUndo(existing.id, showNotice);
            }}
          />
        ) : null}
        <ButtonPair>
          <Button label={c.save} fullWidth onPress={save} />
          <Button label={c.cancel} variant="secondary" fullWidth onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.md, paddingBottom: spacing.md },
    address: { gap: spacing.xs },
    addressLabel: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    addressValue: { ...type.mono, fontSize: type.size.sm, color: c.text },
  });
