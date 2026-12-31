import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Keyboard, StyleSheet, Text, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useIsFocused } from 'expo-router';
import { radius, spacing, touch, type, type ThemeColors } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { mediaDuration, mediaNames, searchMedia, type MediaApi, type MediaItem, type MediaScope, type MediaSearchHandle, type MediaUpdate } from '../../utils/search/mediaLab';
import { openMediaLabDownload } from '../../utils/search/mediaLabAdd';
import { PixelIcon } from '../PixelIcon';
import { Button, ButtonPair, IconButton, ListRow, LoadingDots, PressableScale, Sheet, TextField, type TextFieldRef, useNarrowText } from '../ui';
import { Card } from '../settings/SettingsParts';
import { MediaLabThumbnail } from './MediaLabThumbnail';

const destinations: Record<MediaScope, string> = {
  all: 'YouTube and SoundCloud', youtube: 'youtube.com', soundcloud: 'soundcloud.com', bilibili: 'bilibili.com',
};
const shortNames: Record<MediaScope, string> = { youtube: 'YT', soundcloud: 'SC', bilibili: 'Bili', all: 'Media' };
const api = requireOptionalNativeModule<MediaApi>('MaglevEngine');
const summary = (item: MediaItem) => [mediaNames[item.provider], mediaDuration(item.duration)].filter(Boolean).join(' · ');

type Destination = MediaScope | 'files';
interface SearchBarProps {
  scope: Destination;
  pickerEnabled?: boolean;
  onSelect: (scope: Destination) => void;
  query: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  onOpenPicker?: () => void;
  inputRef?: React.RefObject<TextFieldRef | null>;
  onFocus?: () => void;
  onBlur?: () => void;
}

/** The same destination picker and field for file, torrent and media searches. */
export function SearchBar({ scope, pickerEnabled = true, onSelect, query, onChange, onSubmit, onStop, onOpenPicker, inputRef, onFocus, onBlur }: SearchBarProps) {
  const compact = useNarrowText();
  const { colors } = useTheme();
  const s = useMemo(() => styles(colors), [colors]);
  const [picker, setPicker] = useState(false);
  const [editing, setEditing] = useState(false);
  const self = useRef<TextFieldRef>(null);
  const ref = inputRef ?? self;
  if (!pickerEnabled) {
    return (
      <TextField ref={ref} leadingIcon="search" clearable clearLabel="Clear search" size="lg"
        value={query} onChangeText={onChange} onSubmitEditing={onSubmit} onFocus={onFocus} onBlur={onBlur}
        placeholder="Search files and torrents" accessibilityLabel="Search files and torrents"
        autoCapitalize="none" autoCorrect={false} returnKeyType="search" />
    );
  }
  const files = scope === 'files';
  const label = files ? 'Files and torrents' : mediaNames[scope];
  const choose = (id: Destination) => {
    setPicker(false);
    if (id !== scope) onSelect(id);
  };
  return (
    <View style={[s.bar, editing && { borderColor: colors.accent }]}>
      <PressableScale accessibilityRole="button" accessibilityLabel={`Search with ${label}`}
        onPress={() => { onOpenPicker?.(); Keyboard.dismiss(); setPicker(true); }} style={s.picker}>
        {!compact ? <PixelIcon name={scope === 'soundcloud' ? 'file-audio' : files || scope === 'all' ? 'grid' : 'play'}
          color={colors.accentText} size={20} /> : null}
        <Text style={s.name} numberOfLines={1}>{files ? 'All' : compact ? shortNames[scope] : label}</Text>
        <PixelIcon name="chevron-down" size={16} color={colors.textMuted} />
      </PressableScale>
      <View style={s.field}>
        <TextField bare ref={ref} value={query} onChangeText={onChange} style={s.input}
          onFocus={() => { setEditing(true); onFocus?.(); }} onBlur={() => { setEditing(false); onBlur?.(); }}
          placeholder={files && !compact ? 'Files and torrents' : 'Search'}
          accessibilityLabel={files ? 'Search files and torrents' : 'Search media'}
          autoCapitalize="none" autoCorrect={false} maxLength={files ? undefined : 200}
          returnKeyType="search" onSubmitEditing={onSubmit} />
      </View>
      {query && !onStop ? <IconButton icon="close" size={16} accessibilityLabel="Clear search"
        onPress={() => { onChange(''); ref.current?.focus(); }} /> : null}
      {!files ? <IconButton icon={onStop ? 'stop' : 'forward'} accessibilityLabel={onStop ? 'Stop search' : 'Search now'}
        color={colors.accentText} disabled={!onStop && !query.trim()} onPress={onStop ?? onSubmit} /> : null}
      <Sheet visible={picker} title="Search with" onClose={() => setPicker(false)}>
        <Card>
          <ListRow title="Files and torrents" subtitle="Your enabled sources" selected={files}
            icon="grid" onPress={() => choose('files')} />
          {(Object.keys(destinations) as MediaScope[]).map(id => (
            <ListRow key={id} title={mediaNames[id]} subtitle={destinations[id]} selected={scope === id}
              icon={id === 'soundcloud' ? 'file-audio' : id === 'all' ? 'grid' : 'play'}
              experimental={id === 'bilibili'} onPress={() => choose(id)} />
          ))}
        </Card>
      </Sheet>
    </View>
  );
}

/** Media requests run only after explicit submission to the selected destination. */
export function MediaLab({ scope, query, onSelect, onChange }: Pick<SearchBarProps, 'query' | 'onSelect' | 'onChange'> & { scope: MediaScope }) {
  const focused = useIsFocused();
  const { colors } = useTheme();
  const s = useMemo(() => styles(colors), [colors]);
  const [result, setResult] = useState<MediaUpdate | null>(null);
  const [paging, setPaging] = useState(false);
  const [detail, setDetail] = useState<MediaItem | null>(null);
  const cancel = useRef<MediaSearchHandle | null>(null);
  const opening = useRef(false);
  const busy = !!result?.pending;
  const stop = useCallback(() => {
    cancel.current?.();
    cancel.current = null;
    setPaging(false);
    setResult(null);
    setDetail(null);
  }, []);
  const pause = useCallback(() => {
    cancel.current?.();
    setDetail(null);
    setResult(prev => prev?.pending ? {
      ...prev, pending: 0, hasMore: true, errors: [...prev.errors, 'Search paused.'],
    } : prev);
  }, []);
  useEffect(() => {
    if (!focused) pause();
    else opening.current = false;
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') pause();
    });
    return () => { listener.remove(); cancel.current?.(); };
  }, [focused, pause]);
  const submit = () => {
    if (!query.trim() || !focused || busy) return;
    Keyboard.dismiss();
    stop();
    if (!api?.mediaLabSearch) {
      setResult({ items: [], pending: 0, errors: ['Media search is unavailable. Choose Files and torrents.'] });
      return;
    }
    setResult({ items: [], pending: scope === 'all' ? 2 : 1, errors: [] });
    cancel.current = searchMedia(api, scope, query, setResult);
  };
  const add = (item: MediaItem) => {
    if (!focused || opening.current) return;
    opening.current = true;
    setDetail(null);
    try {
      if (openMediaLabDownload(item.url)) return;
    } catch {
      // A failed route must leave the row available for another attempt.
    }
    opening.current = false;
    const message = 'Could not open the download. Try again.';
    setResult(prev => prev && !prev.errors.includes(message) ? { ...prev, errors: [...prev.errors, message] } : prev);
  };
  const count = result?.items.length ?? 0;
  const issues = result?.errors.map(error => <Text key={error} style={s.warning}>{error}</Text>);
  const loadMore = () => {
    if (!focused || busy || !result?.hasMore) return;
    setPaging(true);
    cancel.current?.more();
  };
  return (
    <>
      <View style={s.pad}>
        <SearchBar scope={scope} query={query} onSelect={onSelect}
          onChange={value => { stop(); onChange(value); }} onSubmit={submit} onStop={busy ? pause : undefined} />
      </View>
      <FlatList data={result?.items ?? []} keyExtractor={item => item.url} keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.content} style={s.fill}
        ListHeaderComponent={result ? <View style={s.status}>
          <View style={s.row}>
            <Text style={s.name} accessibilityLiveRegion="polite">{busy && !paging ? 'Searching ' + destinations[scope] + '…' :
              count ? `${count} ${count === 1 ? 'result' : 'results'}` : result.errors.length ? 'Search incomplete' : 'No matches'}</Text>
            {busy && !paging ? <LoadingDots color={colors.accentText} /> : null}
          </View>
          {!paging ? issues : null}
        </View> : undefined}
        ListFooterComponent={paging || result?.hasMore ? (
          <View style={s.status}>
            {paging ? issues : null}
            {busy ? (
              <View style={s.row}>
                <LoadingDots color={colors.accentText} />
                <Text style={s.name} accessibilityLiveRegion="polite">Loading more…</Text>
                <Button variant="ghost" label="Stop" onPress={pause} />
              </View>
            ) : result?.hasMore ? (
              <Button label={result.errors.length ? 'Try again' : 'Load more'} variant="secondary" fullWidth onPress={loadMore} />
            ) : null}
          </View>
        ) : undefined}
        ListEmptyComponent={!result ? <View style={s.empty}>
          <PixelIcon name="search" size={48} color={colors.textMuted} />
          <Text style={s.title}>Search {mediaNames[scope]}</Text>
          <Text style={s.meta}>{destinations[scope]}</Text>
        </View> : undefined}
        renderItem={({ item }) => (
          <View style={s.card}>
            <PressableScale accessibilityRole="button" accessibilityLabel={[item.title, item.creator, summary(item)].filter(Boolean).join(', ')}
              onPress={() => setDetail(item)} style={s.body}>
              <MediaLabThumbnail provider={item.provider} url={item.thumbnail} title={item.title} />
              <View style={s.copy}>
                <Text style={s.name} numberOfLines={2}>{item.title}</Text>
                {item.creator ? <Text style={s.meta} numberOfLines={1}>{item.creator}</Text> : null}
                <Text style={s.meta}>{summary(item)}</Text>
              </View>
            </PressableScale>
            <IconButton icon="download" color={colors.accentText} accessibilityLabel={`Download ${item.title}`} onPress={() => add(item)} />
          </View>
        )}
      />
      <Sheet visible={!!detail} title="Details" onClose={() => setDetail(null)}>
        {detail ? <View style={s.status}>
          <MediaLabThumbnail expanded provider={detail.provider} url={detail.thumbnail} title={detail.title} />
          <Text style={s.title}>{detail.title}</Text>
          {detail.creator ? <Text style={s.name}>{detail.creator}</Text> : null}
          <Text style={s.meta}>{summary(detail)}</Text>
          <Text selectable style={s.meta}>{detail.url}</Text>
          <ButtonPair>
            <Button icon="download" label="Download" fullWidth onPress={() => add(detail)} />
            <Button variant="secondary" label="Cancel" fullWidth onPress={() => setDetail(null)} />
          </ButtonPair>
        </View> : undefined}
      </Sheet>
    </>
  );
}

const styles = (c: ThemeColors) => StyleSheet.create({
  pad: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  fill: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: touch.min + spacing.xs, borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.md, backgroundColor: c.surface },
  picker: { minHeight: touch.min, maxWidth: '45%', paddingHorizontal: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  input: { minHeight: touch.min },
  field: { flex: 1, minWidth: 0, paddingLeft: spacing.sm, borderLeftWidth: 1, borderLeftColor: c.border },
  card: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, borderRadius: radius.md },
  body: { flex: 1, padding: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  copy: { flex: 1, gap: spacing.xs },
  status: { gap: spacing.sm, paddingVertical: spacing.sm },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.lg },
  title: { ...type.heading, fontSize: type.size.lg, color: c.text },
  name: { ...type.heading, fontSize: type.size.md, color: c.text, flexShrink: 1 },
  meta: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
  warning: { ...type.body, fontSize: type.size.sm, color: c.warning },
});
