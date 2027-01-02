import React, { useRef, useState } from 'react';
import { Text } from 'react-native';
import { passwordCopy as c } from '../../constants/passwordCopy';
import { haptic } from '../../constants/haptics';
import { type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { Button, ButtonPair, Dialog } from '../ui';
import { passwordsApi as api } from '../../utils/passwords/bridge';
import { useTell } from './useTell';
import { decisionCopy } from '../../constants/decisionCopy';

export type UndoCounts = { added: number; replaced: number };

/** The question before an import is undone, and the undo. It takes many passwords at once, and the file may be deleted. */
export function UndoImport({ undo, onAsk, onDone }: {
  /** What undoing would do now. Null: nobody asked. */
  undo: UndoCounts | null;
  /** Null closes the question. */
  onAsk(undo: UndoCounts | null): void;
  onDone?(): void;
}) {
  const { colors } = useTheme();
  const { showNotice } = useEngineActions();
  const tell = useTell();
  const [busy, setBusy] = useState(false);
  // The numbers stay while the dialog fades out.
  const last = useRef<UndoCounts>({ added: 0, replaced: 0 });
  if (undo) last.current = undo;
  const openCount = useRef(0);
  const wasOpen = useRef(false);
  if (undo !== null && !wasOpen.current) openCount.current += 1;
  wasOpen.current = undo !== null;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    const reply = await api.passwordsImportUndo();
    setBusy(false);
    onAsk(null);
    if (!reply.ok) return tell(reply, { retry: () => { haptic('warn'); onAsk(last.current); } });
    showNotice({ message: reply.kept ? c.undoImport.doneKept(reply.kept) : c.undoImport.done }, 5000);
    onDone?.();
  };
  return (
    <Dialog visible={undo !== null} title={c.undoImport.title} icon="warning" onClose={() => { if (!busy) onAsk(null); }} actions={
      <ButtonPair>
        <Button fullWidth label={c.undoImport.action} variant="dangerFilled" guardKey={`undo-${openCount.current}`} loading={busy} disabled={busy} onPress={() => void run()} />
        <Button fullWidth label={decisionCopy.cancel.password} variant="secondary" disabled={busy} onPress={() => onAsk(null)} />
      </ButtonPair>
    }>
      <Text style={{ ...type.body, fontSize: type.size.md, color: colors.textMuted }}>{c.undoImport.body(last.current.added, last.current.replaced)}</Text>
    </Dialog>
  );
}
