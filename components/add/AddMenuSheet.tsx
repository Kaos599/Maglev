import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Sheet, ListRow } from '../ui';
import { spacing } from '../../constants/theme';
import { addMenu } from '../../constants/copy';
import { addCopy } from '../../constants/addCopy.ts';

export interface AddMenuSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The copied link when it is already known: it only names the link under Paste link, which reads the clipboard itself. */
  clipboard?: string;
  onPaste: () => void;
  onType: () => void;
  onAddMultiple: () => void;
  onOpenFile: () => void;
  onSearch: () => void;
  onBrowse: () => void;
  /** The + button, so screen reader focus returns to it when the menu closes. */
  returnFocusRef?: React.RefObject<any>;
}

/** "example.com" for a web link, "Magnet link" for a magnet, null when the text is neither. */
function clipboardHint(clip?: string): string | null {
  const t = (clip ?? '').trim();
  if (!t) return null;
  if (/^magnet:/i.test(t)) return addMenu.magnet;
  if (!/^https?:\/\//i.test(t)) return null;
  try {
    return new URL(t).host.replace(/^www\./, '');
  } catch {
    return t.length > 40 ? `${t.slice(0, 40)}…` : t;
  }
}

/** What the + button opens: six ways to add something, one tap each. */
export function AddMenuSheet({ visible, onClose, clipboard, onPaste, onType, onAddMultiple, onOpenFile, onSearch, onBrowse, returnFocusRef }: AddMenuSheetProps) {
  const hint = clipboardHint(clipboard);
  // One choice per opening: the rows still take taps while the sheet slides away, and a second one would open a second screen.
  const picked = useRef(false);
  useEffect(() => {
    if (visible) picked.current = false;
  }, [visible]);
  // Close first so the sheet slides away while the next screen opens.
  const pick = (fn: () => void) => () => {
    if (picked.current) return;
    picked.current = true;
    onClose();
    fn();
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={addMenu.title} testID="add-menu-sheet" returnFocusRef={returnFocusRef}>
      <View style={styles.stack}>
        <ListRow icon="clipboard" title={addCopy.pasteLinkMenu} subtitle={hint ?? addMenu.pasteHint} onPress={pick(onPaste)} />
        <ListRow icon="link" title={addCopy.typeLink} subtitle={addMenu.typeHint} onPress={pick(onType)} />
        <ListRow icon="queue" title={addMenu.multipleTitle} subtitle={addMenu.multipleHint} onPress={pick(onAddMultiple)} />
        <ListRow icon="file" title={addCopy.openTorrentMenu} subtitle={addMenu.fileHint} onPress={pick(onOpenFile)} />
        <ListRow icon="search" title={addCopy.findSearch} subtitle={addMenu.searchHint} onPress={pick(onSearch)} />
        <ListRow icon="network" title={addCopy.openBrowserMenu} subtitle={addMenu.browseHint} onPress={pick(onBrowse)} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({ stack: { gap: spacing.xs } });
