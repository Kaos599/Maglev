import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { banners, storageCopy } from '../../constants/copy';
import { transfersCopy } from '../../constants/transfersCopy';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { formatBytes } from '../../constants/format';
import { haptic } from '../../constants/haptics';
import { useTheme } from '../../context/ThemeContext';
import { inLanguageOf } from '../../utils/i18n/defineCopy';
import { Banner, Button, ButtonPair, Sheet } from '../ui';

export interface DeleteSheetProps {
  visible: boolean;
  count: number;
  /** Bytes on disk for the selected transfers, shown before files are deleted. */
  bytes: number;
  onClose: () => void;
  /** `false` removes from the list and keeps the files (undoable). `true` deletes the files. */
  onConfirm: (deleteFiles: boolean) => void;
  /** Takes the place of the first question's sentence, for a page that knows more about its one file. */
  about?: string;
  /** One more sentence under the first question, such as what else the removal does. */
  note?: string | null;
  /** The caller knows no file exists (a download that failed before its first byte). Zero bytes alone is not proof: a preallocated or partial file still deletes. */
  noFiles?: boolean;
  /** At least one transfer cannot reopen its files. Keep the whole selection intact. */
  keepOnly?: boolean;
  /** The removal runs: the sheet stays open and its buttons wait. */
  busy?: boolean;
  /** Why the last try failed. */
  error?: string | null;
  /** The SD card is gone, so deleting files is off. */
  storageGone?: boolean;
}

/**
 * Remove keeps files and acts at once (the screen offers Undo). Deleting files asks again, with the size. Both red
 * buttons sit in the main place, so each ignores a finger that comes too soon (specs/delete-guard).
 */
export function DeleteSheet({ visible, count, bytes, onClose, onConfirm, about, note = null, noFiles = false, keepOnly = false, busy = false, error = null, storageGone = false }: DeleteSheetProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [step, setStep] = useState<'ask' | 'confirm'>('ask');
  const [wasVisible, setWasVisible] = useState(visible);
  // Back to the first question when the sheet opens, not when it closes: while it slides out it keeps what it showed.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setStep('ask');
  }
  // A closing sheet still gets touches until it is off screen.
  const whileOpen = (act: () => void) => () => {
    if (visible) act();
  };

  const noun = transfersCopy.deletion.one(count);
  const size = bytes > 0 ? formatBytes(bytes) : null;
  const confirming = step === 'confirm' && !noFiles && !keepOnly;

  const title = confirming ? transfersCopy.deletion.titleDelete({ noun }) : transfersCopy.deletion.titleRemove({ noun });
  const first = about ?? (noFiles ? transfersCopy.deletion.nothingDownloaded : transfersCopy.deletion.keepOrDelete);
  const subtitle = confirming
    ? `${size ? transfersCopy.deletion.permanentSized({ size }) : transfersCopy.deletion.permanent} ${storageCopy.someMayStay}`
    : note ? `${first} ${note}` : first;

  // Three different labels for the red button, so the second step never reads like the first.
  const keepLabel = count === 1 ? transfersCopy.deletion.keepOne : transfersCopy.deletion.keepMany;
  const main = keepOnly || noFiles
    ? { label: keepOnly ? keepLabel : transfersCopy.deletion.remove, act: () => onConfirm(false) }
    : confirming
      ? { label: transfersCopy.deletion.deletePermanent, act: () => onConfirm(true) }
      : { label: transfersCopy.deletion.delete, act: () => { haptic('warn'); setStep('confirm'); } };

  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle={keepOnly ? undefined : subtitle}>
      {error ? <Banner tone="danger" title={say(banners.detail.deleteFailed).title} body={say(error)} /> : null}
      <View style={styles.stack}>
        {storageGone && !noFiles && !keepOnly ? <Text style={styles.hint}>{transfersCopy.deletion.storageGone}</Text> : null}
        {noFiles || keepOnly || confirming ? null : (
          <Button label={keepLabel} variant="secondary" fullWidth loading={busy} onPress={whileOpen(() => onConfirm(false))} />
        )}
        <ButtonPair>
          <Button
            label={main.label}
            variant="dangerFilled"
            fullWidth
            guardKey={step}
            loading={busy && (confirming || noFiles || keepOnly)}
            disabled={busy || (storageGone && !noFiles && !keepOnly)}
            onPress={whileOpen(main.act)}
          />
          <Button label={transfersCopy.deletion.cancel} variant="secondary" fullWidth disabled={busy} onPress={whileOpen(onClose)} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

/** The reason comes from the page, in the language of its own copy. */
const say = <T,>(words: T): T => inLanguageOf('transfers.deletion.cancel', words);

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    stack: { gap: spacing.sm },
    hint: { ...type.body, fontSize: type.size.md, color: c.textMuted, paddingVertical: spacing.sm },
  });
