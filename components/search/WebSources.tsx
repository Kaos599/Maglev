import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, type, type ThemeColors } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import {
  addWebSource, importWebSources, previewWebSources, removeWebSource, retryWebSources,
  toggleWebSource, useWebSources, webSourcesUnavailable, type WebDefinition,
} from '../../utils/prefs/webSources';
import { testProvider } from '../../utils/search/aggregate';
import { createWebProbe, readsWebFiles, validWebAddress, type WebSource } from '../../utils/search/web';
import { readWebFile } from '../../utils/search/webFile';
import { FocusAnchor, rowKey } from '../settings/settingsFocus';
import { NamedChoices } from './NamedChoices';
import { Caption, Card } from '../settings/SettingsParts';
import { PixelIcon } from '../PixelIcon';
import { Button, ButtonPair, PressableScale, ListRow, SegmentedControl, Sheet, TextField, Toggle } from '../ui';

/** Keep the consent explanation and the exact test request beside each switch. */
function Source({ source }: { source: WebSource }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const destination = `${source.name}, ${new URL(source.url).hostname}`;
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
          <Toggle value={source.enabled} accessibilityLabel={source.kind === 'website' ? `Show ${destination} in website search` : `Search ${destination}`} onValueChange={change} />
        </View>
        <Text style={styles.address}>{source.url}</Text>
        <Caption>{source.kind === 'directory'
          ? 'Maglev reads this directory and matches names on your phone. Test looks for “ubuntu” locally.'
          : source.kind === 'search'
            ? 'Turning this on sends your searches to this site. Test sends “ubuntu” once.'
            : 'This site only receives your query when you choose it under Website shortcuts.'}</Caption>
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

const webLabels = { directory: 'Directory', search: 'File search', website: 'Website shortcut' };

/** Keep the destination and consent text together when enabling a saved site. */
export function SavedWebRows({ rows }: { rows: readonly WebSource[] }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [selected, setSelected] = useState<string | null>(null);
  const site = rows.find(source => source.id === selected);
  useEffect(() => {
    if (!site) setSelected(null);
  }, [site]);
  if (!rows.length) return null;
  return (
    <>
      <Card>
        {rows.map(source => (
          <PressableScale key={source.id} accessibilityRole="button" style={styles.savedRow}
            accessibilityLabel={`${source.name}, ${webLabels[source.kind]}, ${new URL(source.url).hostname}`}
            onPress={() => setSelected(source.id)}>
            <PixelIcon name={source.kind === 'directory' ? 'folder' : 'link'} color={colors.textMuted} />
            <View style={styles.details}>
              <Text style={styles.previewName} numberOfLines={1}>{source.name}</Text>
              <Text style={styles.address} numberOfLines={2}>{webLabels[source.kind]} · {new URL(source.url).hostname}</Text>
            </View>
            <PixelIcon name="chevron-right" color={colors.textMuted} />
          </PressableScale>
        ))}
      </Card>
      <Sheet title={site?.name ?? 'Web source'} visible={!!site} onClose={() => setSelected(null)}>
        {site ? <Source key={site.id} source={site} /> : null}
      </Sheet>
    </>
  );
}

/** A saved source stays off until its own switch is turned on. */
export function WebSources({ title }: { title: string }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const rows = useWebSources();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<WebSource['kind']>('directory');
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [imported, setImported] = useState('');
  const [reading, setReading] = useState(false);
  const [preview, setPreview] = useState<WebDefinition[]>([]);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const close = () => {
    request.current?.abort();
    request.current = null;
    setReading(false);
    setImported('');
    setPreview([]);
    setError('');
    setAdding(false);
    setOpen(false);
  };
  const pick = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setImported('');
    setReading(true);
    setError('');
    try {
      const file = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', 'application/octet-stream'], copyToCacheDirectory: false, multiple: false,
      }).catch(() => { throw new Error('Could not open the file picker. Try again.'); });
      if (controller.signal.aborted || file.canceled) return;
      const text = await readWebFile(file.assets[0].uri);
      if (!controller.signal.aborted) setPreview(previewWebSources(text));
    } catch (reason) {
      if (!controller.signal.aborted) setError((reason as Error).message);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setReading(false);
      }
    }
  };
  const confirm = () => {
    try {
      importWebSources(preview);
      setImported(preview.length === 1 ? 'Imported 1 source.' : `Imported ${preview.length} sources.`);
      setPreview([]);
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
    }
  };
  const valid = validWebAddress(kind, url.trim());
  const start = (type: WebSource['kind']) => {
    setOpen(true);
    setName('');
    setUrl('');
    setKind(type);
    setError('');
    setImported('');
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
      <FocusAnchor anchorKey={rowKey('Web sources')}>
        <ListRow icon="folder" title={webLabels.directory} onPress={() => start('directory')} />
        <ListRow icon="search" title={webLabels.search} onPress={() => start('search')} />
        <ListRow icon="link" title={webLabels.website} onPress={() => start('website')} />
        <ListRow icon="file" title="Import JSON" onPress={() => { setOpen(true); if (!webSourcesUnavailable()) void pick(); }} />
      </FocusAnchor>
      <Sheet visible={open} title={adding ? 'Add web source' : preview.length ? 'Review sources' : title}
        footer={imported ? <Text style={styles.notice} accessibilityLiveRegion="polite">{imported}</Text> : null}
        onClose={close}>
        <View style={styles.stack}>
          {webSourcesUnavailable() ? (
            <>
              <Caption tone="warning">Could not read your saved web sources. Maglev will skip them until it can read them again.</Caption>
              <ButtonPair>
                <Button label="Try again" onPress={retryWebSources} />
                <Button label="Close" variant="secondary" onPress={close} />
              </ButtonPair>
            </>
          ) : preview.length ? (
            <>
              <Caption>Check each address before importing. All sources start off. Turn on only the ones you trust.</Caption>
              {preview.map(source => (
                <Card key={source.url}>
                  <View style={styles.source}>
                    <Text style={styles.previewName}>{source.name}</Text>
                    <Text style={styles.address}>{source.url}</Text>
                    <Caption>{source.kind === 'directory'
                      ? 'Directory. Maglev matches file names on your phone.'
                      : source.kind === 'search'
                        ? 'File search. When enabled, this site receives your searches.'
                        : 'Website. Your search goes here only when you choose this site.'}</Caption>
                  </View>
                </Card>
              ))}
              {error ? <Caption tone="warning">{error}</Caption> : null}
              <ButtonPair>
                <Button label={preview.length === 1 ? 'Import 1 source' : `Import ${preview.length} sources`} onPress={confirm} />
                <Button label="Cancel" variant="secondary" onPress={() => { setPreview([]); setError(''); }} />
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
                ? 'Open this search in the browser from Website shortcuts. New sources start off.'
                : 'Use a public page with direct links to files on the same site. Leave out private links and passwords. New sources start off.'}</Caption>
              {error ? <Caption tone="warning">{error}</Caption> : null}
              <ButtonPair>
                <Button label="Add source" disabled={!valid || !name.trim()} onPress={save} />
                <Button label="Cancel" variant="secondary" onPress={() => { setAdding(false); setError(''); }} />
              </ButtonPair>
            </>
          ) : (
            <>
              <Caption>File sources work in All and Other. Website shortcuts appear under Website shortcuts. Watches skip both.</Caption>
              <ButtonPair keepOrder>
                <Button label="Add web source" icon="plus" variant="secondary" disabled={reading} onPress={() => start('directory')} />
                <Button label="Import JSON" variant="secondary" loading={reading} onPress={pick} />
              </ButtonPair>
              {error ? <Caption tone="warning">{error}</Caption> : null}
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
  savedRow: { flexDirection: 'row', alignItems: 'center', padding: spacing.md, gap: spacing.md, minHeight: 64 },
  details: { flex: 1, gap: spacing.xs },
  source: { gap: spacing.sm, padding: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { color: colors.text, ...type.heading, fontSize: type.size.md, flex: 1 },
  previewName: { color: colors.text, ...type.heading, fontSize: type.size.md },
  address: { color: colors.textMuted, ...type.mono, fontSize: type.size.sm },
  notice: { color: colors.text, ...type.body, fontSize: type.size.sm },
});
