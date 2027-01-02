import React, { useEffect, useRef, useState } from 'react';
import { AppState, Text } from 'react-native';
import { useIsFocused } from 'expo-router';
import { type } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { claimAutoPartsRecommendation } from '../../utils/prefs/autoPartsUpgrade';
import { getLinkDownloadPrefs, updateLinkDownloadPrefs, type DownloadParts } from '../../utils/prefs/linkDownloads';
import { Button, ButtonPair, Dialog } from '../ui';
import { addCopy } from '../../constants/addCopy';

/** Only a foreground Add screen owns this offer. A dismissed or superseded prompt cannot change the default. */
export function AutoPartsDialog({ parts }: { parts: DownloadParts }) {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const [offered, setOffered] = useState<DownloadParts | null>(null);
  const pending = useRef<DownloadParts | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    if (!focused || pending.current !== parts) {
      pending.current = null;
      setOffered(null);
    }
    if (!focused) return;
    mounted.current = true;
    const offer = () => {
      if (AppState.currentState !== 'active' || getLinkDownloadPrefs().downloadParts !== parts) return;
      if (claimAutoPartsRecommendation(parts)) {
        pending.current = parts;
        setOffered(parts);
      }
    };
    offer();
    const sub = AppState.addEventListener('change', offer);
    return () => {
      mounted.current = false;
      sub.remove();
    };
  }, [focused, parts]);

  const close = () => {
    pending.current = null;
    setOffered(null);
  };
  const accept = () => {
    if (!mounted.current || pending.current !== parts || AppState.currentState !== 'active' || getLinkDownloadPrefs().downloadParts !== parts) return;
    close();
    updateLinkDownloadPrefs({ downloadParts: 'auto' });
  };

  if (!focused || offered !== parts || parts === 'auto') return null;
  return (
    <Dialog visible title={addCopy.autoParts.title} onClose={close} returnFocusRef={null}
      actions={
        <ButtonPair>
          <Button label={addCopy.autoParts.use} fullWidth onPress={accept} />
          <Button label={addCopy.autoParts.keep(parts)} variant="secondary" fullWidth onPress={close} />
        </ButtonPair>
      }>
      <Text style={{ ...type.body, fontSize: type.size.md, color: colors.textMuted }}>
        {addCopy.autoParts.body}
      </Text>
    </Dialog>
  );
}
