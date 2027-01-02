import React from 'react';
import { Button, ButtonPair, Sheet } from '../ui';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { decisionCopy } from '../../constants/decisionCopy';

export interface MobileDataSheetProps {
  /** The line from oneTapAddNote, or null when closed. */
  note: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

/** One quiet question before a one-tap add on mobile data. */
export function MobileDataSheet({ note, onConfirm, onClose }: MobileDataSheetProps) {
  return (
    <Sheet visible={!!note} onClose={onClose} title={discoveryCopy.search.addMobileDataTitle} subtitle={note ? discoveryCopy.search.addAnywaySuffix({ note }) : undefined}>
      <ButtonPair>
        <Button label={discoveryCopy.search.addAnyway} fullWidth onPress={onConfirm} />
        <Button label={decisionCopy.cancel.addAnyway} variant="secondary" fullWidth onPress={onClose} />
      </ButtonPair>
    </Sheet>
  );
}
