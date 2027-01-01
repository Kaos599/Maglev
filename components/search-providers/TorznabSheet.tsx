import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { haptic } from '../../constants/haptics';
import { spacing } from '../../constants/theme';
import { Banner, Button, ButtonPair, Sheet, TextField } from '../ui';
import { torznabAddress } from '../../utils/search/providers/torznab';
import { notices } from '../../constants/copy';

export interface TorznabDraft {
  name: string;
  url: string;
  apiKey: string;
}

function validUrl(raw: string): boolean {
  return /^https?:\/\/[^\s/]+\.?[^\s]*$/i.test(raw);
}

/** Add a Jackett or Prowlarr indexer. The API key goes to secure storage, never into prefs. */
export function TorznabSheet({
  visible,
  onClose,
  onAdd,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (draft: TorznabDraft) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setName('');
      setUrl('');
      setApiKey('');
      setError(null);
      setBusy(false);
    }
  }, [visible]);

  const cleanUrl = torznabAddress(url);
  const ready = name.trim().length > 0 && validUrl(cleanUrl) && apiKey.trim().length > 0;

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onAdd({ name: name.trim(), url: cleanUrl, apiKey: apiKey.trim() });
    } catch {
      haptic('fail');
      setError(notices.inline.apiKeyFailed);
      setBusy(false);
    }
  };

  const field = (label: string, value: string, set: (v: string) => void, extra: object, placeholder: string) => (
    <View style={styles.group}>
      <TextField
        onSurface
        label={label}
        value={value}
        onChangeText={set}
        placeholder={placeholder}
        accessibilityLabel={label}
        {...extra}
      />
    </View>
  );

  return (
    <Sheet visible={visible} onClose={onClose} title="Connect Jackett or Prowlarr" subtitle="Use a server on your network or a hosted server.">
      {field('Name', name, setName, { returnKeyType: 'next' }, 'My Jackett')}
      {field('Address', url, setUrl, { mono: true, keyboardType: 'url', returnKeyType: 'next', error: url.length > 0 && !validUrl(cleanUrl) ? 'The address must start with http:// or https://' : undefined }, 'http://192.168.1.20:9117/api/v2.0/indexers/all/results/torznab')}
      {field('API key', apiKey, setApiKey, { secureTextEntry: true, autoCorrect: false, autoCapitalize: 'none', returnKeyType: 'done', onSubmitEditing: submit }, 'Paste from your server')}
      {error ? <Banner tone="danger" title={error} /> : null}
      <ButtonPair>
        <Button label="Add" fullWidth onPress={submit} disabled={!ready} loading={busy} />
        <Button label="Cancel" variant="secondary" fullWidth onPress={onClose} />
      </ButtonPair>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.xs, marginBottom: spacing.md },
});
