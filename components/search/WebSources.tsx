import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, type, type ThemeColors } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { addWebSource, removeWebSource, retryWebSources, toggleWebSource, useWebSources, webSourcesUnavailable } from '../../utils/prefs/webSources';
import { testProvider } from '../../utils/search/aggregate';
import { createWebProbe, readsWebFiles, validWebAddress, type WebSource } from '../../utils/search/web';
import { NamedChoices } from './NamedChoices';
import { Caption, Card } from '../settings/SettingsParts';
import { Button, ButtonPair, ListRow, SegmentedControl, Sheet, TextField, Toggle } from '../ui';

/** Keep the consent explanation and the exact test request beside each switch. */
function Source({ source }: { source: WebSource }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const test = async () => {
    if (!readsWebFiles(source)) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const result = await testProvider(source.id, { extraProviders: [createWebProbe(source)], signal: controller.signal });
      if (!controller.signal.aborted) setMessage(result.message);
    } catch {
      setMessage('Could not test this page. Check the address and try again.');
    } finally {
      setBusy(false);
    }
  };
  const change = (enabled?: boolean) => {
    try {
      if (enabled === undefined) removeWebSource(source.id);
      else toggleWebSource(source.id, enabled);
      setMessage('');
    } catch (error) {
      setMessage((error as Error).message);
    }
    setDeleting(false);
  };
  return (
    <Card>
      <View style={styles.source}>
        <View style={styles.row}>
          <Text style={styles.name}>{source.name}</Text>
          <Toggle value={source.enabled} accessibilityLabel={source.kind === 'website' ? `Show ${source.name} in website search` : `Search ${source.name}`} onValueChange={change} />
        </View>
        <Text style={styles.address}>{source.url}</Text>
        <Caption>{source.kind === 'directory'
          ? 'Maglev reads this directory and matches names on your phone. Test looks for “ubuntu” locally.'
          : source.kind === 'search'
            ? 'Turning this on sends your searches to this site. Test sends “ubuntu” once.'
            : 'This site only receives your query when you choose it under Search a website.'}</Caption>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{message}</Text> : null}
        {deleting ? (
          <ButtonPair>
            <Button label="Remove source" variant="dangerFilled" guardKey={source.id} onPress={() => change()} />
            <Button label="Cancel" variant="secondary" onPress={() => setDeleting(false)} />
          </ButtonPair>
        ) : (
          <ButtonPair keepOrder>
            {readsWebFiles(source) ? <Button label="Test" loading={busy} variant="secondary" onPress={test} /> : null}
            <Button label="Remove" variant="ghostDanger" onPress={() => setDeleting(true)} />
          </ButtonPair>
        )}
      </View>
    </Card>
  );
}

/** A saved source stays off until its own switch is turned on. */
export function WebSources({ title }: { title: string }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const rows = useWebSources();
  const trigger = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<WebSource['kind']>('directory');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const valid = validWebAddress(kind, url.trim());
  const start = () => {
    setName('');
    setUrl('');
    setKind('directory');
    setError('');
    setAdding(true);
  };
  const save = () => {
    try {
      addWebSource({ kind, name, url });
      setAdding(false);
    } catch (reason) {
      setError((reason as Error).message);
    }
  };
  return (
    <>
      <Card>
        <ListRow icon="plus" iconTone="accent" title="Web sources" pressableRef={trigger} subtitle="Add a file source or website shortcut"
          value={rows.length ? `${rows.filter(source => source.enabled).length} on` : undefined}
          onPress={() => { if (!rows.length && !webSourcesUnavailable()) start(); setOpen(true); }} />
      </Card>
      <Sheet visible={open} title={adding ? 'Add web source' : title} returnFocusRef={trigger}
        onClose={() => { setOpen(false); setAdding(false); }}>
        <View style={styles.stack}>
          {webSourcesUnavailable() ? (
            <>
              <Caption tone="warning">Could not read your saved web sources. Maglev will skip them until it can read them again.</Caption>
              <ButtonPair>
                <Button label="Try again" onPress={retryWebSources} />
                <Button label="Close" variant="secondary" onPress={() => { setAdding(false); setOpen(false); }} />
              </ButtonPair>
            </>
          ) : adding ? (
            <>
              <SegmentedControl<WebSource['kind']> value={kind} onChange={setKind} accessibilityLabel="Source type"
                options={[{ value: 'directory', label: 'Directory' }, { value: 'search', label: 'File search' }, { value: 'website', label: 'Website' }]} />
              <TextField label="Name" onSurface value={name} onChangeText={setName} maxLength={60} placeholder="My library" />
              <TextField label="Address" mono onSurface keyboardType="url" value={url} onChangeText={setUrl} maxLength={2048}
                placeholder={kind === 'directory' ? 'https://example.org/files/' : 'https://example.org/search?q={query}'}
                error={url && !valid ? (kind === 'directory' ? 'Use a public HTTPS page without search parameters.' : 'Use a public HTTPS page with one parameter, like ?q={query}.') : undefined}
                help={kind === 'directory' ? 'Search file names on your phone.' : 'Use {query} where the site expects your search words.'} />
              <Caption>{kind === 'website'
                ? 'Open this search in the browser from Search a website. New sources start off.'
                : 'Use a public page with direct links to files on the same site. Leave out private links and passwords. New sources start off.'}</Caption>
              {error ? <Caption tone="warning">{error}</Caption> : null}
              <ButtonPair>
                <Button label="Add source" disabled={!valid || !name.trim()} onPress={save} />
                <Button label="Cancel" variant="secondary" onPress={() => { setAdding(false); if (!rows.length) setOpen(false); }} />
              </ButtonPair>
            </>
          ) : (
            <>
              <Caption>File sources work in All and Other. Website shortcuts appear under Search a website. Watches skip both.</Caption>
              <Button label="Add web source" icon="plus" variant="secondary" onPress={start} />
              <NamedChoices items={rows} placeholder="Find a web source">
                {matches => matches.map(source => <Source key={source.id} source={source} />)}
              </NamedChoices>
            </>
          )}
        </View>
      </Sheet>
    </>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  stack: { gap: spacing.md },
  source: { gap: spacing.sm, padding: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { color: colors.text, ...type.heading, fontSize: type.size.md, flex: 1 },
  address: { color: colors.textMuted, ...type.mono, fontSize: type.size.sm },
  notice: { color: colors.text, ...type.body, fontSize: type.size.sm },
});
