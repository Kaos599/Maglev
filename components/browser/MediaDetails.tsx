import React, { useState } from 'react';
import { mediaHelp } from '../../constants/mediaDiagnostics';
import { Button } from '../ui';
import { NoteRow } from './FloatingSheet';

/** Local disclosure only. Opening it never asks the site for more data. */
export function MediaDetails({ label, detail }: { label: string; detail: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button label={open ? mediaHelp.hide : label} variant="ghost" onPress={() => setOpen(!open)} />
      {open ? <NoteRow text={detail} /> : null}
    </>
  );
}
