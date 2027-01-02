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
import { NamedChoices } from './NamedChoices';
import { Caption, Card } from '../settings/SettingsParts';
import { haptic } from '../../constants/haptics';
import { sourceEditErrors } from '../../constants/copy';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { Banner, Button, ButtonPair, ListRow, SegmentedControl, Sheet, TextField, Toggle } from '../ui';

/** Keep the consent explanation and the exact test request beside each switch. */
function Source({ source }: { source: WebSource }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const destination = { name: source.name, host: new URL(source.url).hostname };
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const test = async () => {
    if (!readsWebFiles(source)) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage(null);
    try {
      const result = await testProvider(source.id, { extraProviders: [createWebProbe(source)], signal: controller.signal });
      if (!controller.signal.aborted) setMessage({ ok: result.ok, text: result.message });
    } catch {
      setMessage({ ok: false, text: sourceEditErrors.test });
    } finally {
      setBusy(false);
    }
  };
  const change = (enabled?: boolean) => {
    try {
      if (enabled === undefined) removeWebSource(source.id);
      else toggleWebSource(source.id, enabled);
      setMessage(null);
    } catch (error) {
      setMessage({ ok: false, text: (error as Error).message });
    }
    setDeleting(false);
  };
  return (
    <Card>
      <View style={styles.source}>
        <View style={styles.row}>
          <Text style={styles.name}>{source.name}</Text>
          <Toggle value={source.enabled} accessibilityLabel={source.kind === 'website' ? discoveryCopy.webSources.showInWebsiteSearch(destination) : discoveryCopy.webSources.searchSource(destination)} onValueChange={change} />
        </View>
        <Text style={styles.address}>{source.url}</Text>
        <Caption>{source.kind === 'directory'
          ? discoveryCopy.webSources.directoryNote
          : source.kind === 'search'
            ? discoveryCopy.webSources.searchNote
            : discoveryCopy.webSources.websiteNote}</Caption>
        {message ? <Banner tone={message.ok ? 'success' : 'danger'} title={message.text} /> : null}
        {deleting ? (
          <ButtonPair>
            <Button label={discoveryCopy.webSources.removeSource} variant="dangerFilled" guardKey={source.id} onPress={() => change()} />
            <Button label={discoveryCopy.webSources.cancel} variant="secondary" onPress={() => setDeleting(false)} />
          </ButtonPair>
        ) : (
          <ButtonPair keepOrder>
            {readsWebFiles(source) ? <Button label={discoveryCopy.webSources.test} loading={busy} variant="secondary" onPress={test} /> : null}
            <Button label={discoveryCopy.webSources.remove} variant="ghostDanger" onPress={() => { haptic('warn'); setDeleting(true); }} />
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
  const backToList = () => {
    if (!adding && !preview.length) return false;
    setAdding(false);
    setPreview([]);
    setError('');
    return true;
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
      }).catch(() => { throw new Error(sourceEditErrors.picker); });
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
      setImported(discoveryCopy.webSources.imported(preview.length));
      setPreview([]);
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
    }
  };
  const valid = validWebAddress(kind, url.trim());
  const start = () => {
    setName('');
    setUrl('');
    setKind('directory');
    setError('');
    setImported('');
    setAdding(true);
  };
  const save = () => {
    try {
      addWebSource({ kind, name, url });
      setAdding(false);
      setError('');
    } catch (reason) {
      setError((reason as Error).message);
    }
  };
  return (
    <>
      <Card>
        <ListRow icon="plus" iconTone="accent" title={discoveryCopy.webSources.title} pressableRef={trigger} subtitle={discoveryCopy.webSources.subtitle}
          value={rows.length ? discoveryCopy.webSources.onCount({ count: rows.filter(source => source.enabled).length }) : undefined}
          onPress={() => setOpen(true)} />
      </Card>
      <Sheet visible={open} title={adding ? discoveryCopy.webSources.addTitle : preview.length ? discoveryCopy.webSources.reviewTitle : title} returnFocusRef={trigger}
        footer={imported ? <Text style={styles.notice} accessibilityLiveRegion="polite">{imported}</Text> : null}
        onBack={backToList} onClose={close}>
        <View style={styles.stack}>
          {webSourcesUnavailable() ? (
            <>
              <Banner tone="danger" title={sourceEditErrors.web} />
              <ButtonPair>
                <Button label={discoveryCopy.webSources.tryAgain} onPress={retryWebSources} />
                <Button label={discoveryCopy.webSources.close} variant="secondary" onPress={close} />
              </ButtonPair>
            </>
          ) : preview.length ? (
            <>
              <Caption>{discoveryCopy.webSources.checkAddresses}</Caption>
              {preview.map(source => (
                <Card key={source.url}>
                  <View style={styles.source}>
                    <Text style={styles.previewName}>{source.name}</Text>
                    <Text style={styles.address}>{source.url}</Text>
                    <Caption>{source.kind === 'directory'
                      ? discoveryCopy.webSources.directoryPreview
                      : source.kind === 'search'
                        ? discoveryCopy.webSources.searchPreview
                        : discoveryCopy.webSources.websitePreview}</Caption>
                  </View>
                </Card>
              ))}
              {error ? <Banner tone="danger" title={error} /> : null}
              <ButtonPair>
                <Button label={discoveryCopy.webSources.importCount(preview.length)} onPress={confirm} />
                <Button label={discoveryCopy.webSources.cancel} variant="secondary" onPress={backToList} />
              </ButtonPair>
            </>
          ) : adding ? (
            <>
              <SegmentedControl<WebSource['kind']> value={kind} onChange={setKind} accessibilityLabel={discoveryCopy.webSources.sourceType}
                options={[{ value: 'directory', label: discoveryCopy.webSources.kinds.directory }, { value: 'search', label: discoveryCopy.webSources.kinds.search }, { value: 'website', label: discoveryCopy.webSources.kinds.website }]} />
              <TextField label={discoveryCopy.webSources.nameLabel} onSurface value={name} onChangeText={setName} maxLength={60} placeholder={discoveryCopy.webSources.namePlaceholder} />
              <TextField label={discoveryCopy.webSources.addressLabel} mono onSurface keyboardType="url" value={url} onChangeText={setUrl} maxLength={2048}
                placeholder={kind === 'directory' ? 'https://example.org/files/' : 'https://example.org/search?q={query}' /* i18n-ok: example addresses */}
                error={url && !valid ? (kind === 'directory' ? discoveryCopy.webSources.directoryAddressError : discoveryCopy.webSources.queryAddressError({ token: '{query}' })) : undefined}
                help={kind === 'directory' ? discoveryCopy.webSources.directoryHelp : discoveryCopy.webSources.queryHelp({ token: '{query}' })} />
              <Caption>{kind === 'website'
                ? discoveryCopy.webSources.websiteNewNote
                : discoveryCopy.webSources.fileNewNote}</Caption>
              {error ? <Banner tone="danger" title={error} /> : null}
              <ButtonPair>
                <Button label={discoveryCopy.webSources.addSource} disabled={!valid || !name.trim()} onPress={save} />
                <Button label={discoveryCopy.webSources.cancel} variant="secondary" onPress={backToList} />
              </ButtonPair>
            </>
          ) : (
            <>
              <Caption>{discoveryCopy.webSources.sectionNote}</Caption>
              <ButtonPair keepOrder>
                <Button label={discoveryCopy.webSources.addTitle} icon="plus" variant="secondary" disabled={reading} onPress={start} />
                <Button label={discoveryCopy.webSources.importJson} variant="secondary" loading={reading} onPress={pick} />
              </ButtonPair>
              {error ? <Banner tone="danger" title={error} /> : null}
              <NamedChoices items={rows} placeholder={discoveryCopy.webSources.find}>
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
  previewName: { color: colors.text, ...type.heading, fontSize: type.size.md },
  address: { color: colors.textMuted, ...type.mono, fontSize: type.size.sm },
  notice: { color: colors.text, ...type.body, fontSize: type.size.sm },
});
