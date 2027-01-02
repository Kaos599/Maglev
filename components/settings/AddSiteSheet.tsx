import React, { useEffect, useRef, useState } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { StyleSheet, View } from 'react-native';
import { maglevEngine } from 'maglev-engine';
import { spacing } from '../../constants/theme';
import { signInCopy } from '../../constants/copy';
import { haptic } from '../../constants/haptics';
import { afterSheetCloses } from '../browser/FloatingSheet';
import { Button, ButtonPair, Sheet, TextField } from '../ui';
import type { TextFieldRef } from '../ui/TextField';
import { PlaylistSignInChoice } from './SignInSiteSheet';
import { SIGN_IN_SETTINGS_FAILED } from '../../utils/signInSettings';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Sites already listed: adding one of them opens its sheet instead of making a second entry. */
  listed: readonly string[];
  /** The engine accepted the site (the list changed). */
  onAdded: (site: string) => void;
  /** The site was already listed. */
  onOpenExisting: (site: string) => void;
}

/** The Add a site sheet: one field, `Site`, and Add. A bad entry shows its error under the field. */
export function AddSiteSheet({ visible, onClose, listed, onAdded, onOpenExisting }: Props) {
  const [text, setText] = useState('');
  const [playlistFirst, setPlaylistFirst] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const field = useRef<TextFieldRef>(null);
  const mounted = useRef(true);

  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    if (visible) {
      setText('');
      setPlaylistFirst(false);
      setError(undefined);
      setBusy(false);
    }
  }, [visible]);

  const add = async () => {
    const entry = text.trim();
    if (!entry || busy) return;
    setBusy(true);
    try {
      const r = await maglevEngine.signInAddSite(entry, playlistFirst);
      if (r.ok) {
        haptic('done');
        const existing = listed.includes(r.site);
        onClose();
        if (existing) afterSheetCloses(() => { if (mounted.current) onOpenExisting(r.site); });
        else onAdded(r.site);
      } else {
        haptic('fail');
        setError(r.code === 'SIGN_IN_BAD_SITE' ? signInCopy.siteBad : SIGN_IN_SETTINGS_FAILED);
      }
    } catch {
      setError(SIGN_IN_SETTINGS_FAILED);
    }
    setBusy(false);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={signInCopy.addSite} onOpened={() => field.current?.focus()}>
      <View style={s.body}>
        <TextField
          ref={field}
          label={signInCopy.siteField}
          value={text}
          onChangeText={(t) => {
            if (t.trim() !== text.trim()) setPlaylistFirst(false);
            setText(t);
            if (error) setError(undefined);
          }}
          placeholder="youtube.com" /* i18n-ok: Example domain name. */
          error={error}
          mono
          onSurface
          keyboardType="url"
          returnKeyType="done"
          onSubmitEditing={add}
        />
        <PlaylistSignInChoice value={playlistFirst} disabled={!text.trim() || busy} onChange={setPlaylistFirst} />
        <ButtonPair>
          <Button label={signInCopy.add} variant="primary" fullWidth disabled={!text.trim() || busy} onPress={add} />
          <Button label={signInCopy.cancel} variant="secondary" fullWidth onPress={onClose} />
        </ButtonPair>
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  body: { gap: spacing.md, paddingBottom: spacing.lg },
});
