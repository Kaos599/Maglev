import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { FocusAnchor, rowKey } from '../../components/settings/settingsFocus';
import { spacing } from '../../constants/theme';
import { haptic } from '../../constants/haptics';
import { useEngineActions } from '../../context/EngineContext';
import { afterSheetCloses } from '../../components/browser/FloatingSheet';
import { Button, ButtonPair, IconButton, Sheet, EmptyBlock, ListRow, SectionHeader, SegmentedControl, TextField, Toggle } from '../../components/ui';
import { Caption, Card, ChipGroup, SettingsPage } from '../../components/settings/SettingsParts';
import { ProviderRow } from '../../components/search-providers/ProviderRow';
import { ProviderSheet, TestOutcome } from '../../components/search-providers/ProviderSheet';
import { TorznabDraft, TorznabSheet } from '../../components/search-providers/TorznabSheet';
import { CATEGORY_LABEL, ProviderInfo, TORZNAB_PREFIX, allProviderInfo, providerMap, coverage, formatSeconds } from '../../components/search/meta';
import { loadExtraProviders } from '../../components/search/extra';
import { clearCookies, cookiesLeft } from 'maglev-engine';
import { SearchPrefs, clearSiteChecks, deleteTorznabApiKey, setTorznabApiKey, useSearchPrefs } from '../../utils/prefs/search';
import { empty, listsCopy, refusedSourceCopy, sourceCheckCopy } from '../../constants/copy';
import { useListsVersion } from '../../utils/lists/hooks';
import { CloudflareSolverSheet } from '../../components/search/CloudflareSolverSheet';
import { testProvider } from '../../utils/search/aggregate';
import { checkPage, hasRefusals, notePassed, refusesAfterCheck, searchAddress } from '../../utils/search/siteCheck';
import { useRefusalsVersion } from '../../components/search/useRefusals';
import { openBrowser } from '../../utils/browser/openBrowser';
import { returnFocusTo } from '../../utils/lastPressed';
import { CATEGORY_ORDER, type Category } from '../../utils/search/types';
import { providerCovers } from '../../utils/search/providerFilter';
import { SourceLists } from '../../components/search/SourceLists';
import { enabledWebIds, useWebSources } from '../../utils/prefs/webSources';
import { SavedWebRows, WebSources } from '../../components/search/WebSources';

const WAITS = [
  { value: 5, label: '5 s' },
  { value: 8, label: '8 s' },
  { value: 15, label: '15 s' },
] as const;
const LIMITS = [
  { value: 25, label: '25' },
  { value: 50, label: '50' },
  { value: 100, label: '100' },
] as const;
const RESULT_NAME_LINES = [
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 0, label: 'Full name' },
] as const;

/** Torznab entries default to every category except adult; the user narrows it per source. */
const TORZNAB_DEFAULT_CATEGORIES: Category[] = ['movies', 'tv', 'anime', 'music', 'apps', 'games', 'books', 'other'];

function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    return (ch === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

/** A ref callback that keeps a row's node in `map` under `id` while it is mounted. */
const keep = (map: Map<string, any>, id: string) => (node: any) => {
  if (node) map.set(id, node);
  else map.delete(id);
};

export default function SearchProvidersSettings() {
  const [prefs, update] = useSearchPrefs();
  const { showNotice } = useEngineActions();
  const [confirmClear, setConfirmClear] = useState(false);
  const clearTrigger = useRef<View>(null);
  const optionsTrigger = useRef<View>(null);
  const clearReturnRef = useMemo(() => ({
    get current() { return clearTrigger.current ?? optionsTrigger.current; },
  }), []);
  const [openId, setOpenId] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>('all');
  const [group, setGroup] = useState<'on' | 'off' | 'risky'>('on');
  const [query, setQuery] = useState('');
  const { focus, add } = useLocalSearchParams<{ focus?: string; add?: string }>();
  const initialPanel = add === '1' || focus === 'search-jackett' || focus === 'search-web' || focus?.startsWith('search-add-')
    ? 'add' : focus && !['search-lists', 'search-manage', 'search-category'].includes(focus) ? 'options' : null;
  const [panel, setPanel] = useState<'add' | 'options' | null>(initialPanel);
  useEffect(() => {
    if (focus || add === '1') setPanel(initialPanel);
  }, [focus, add, initialPanel]);
  const togglePanel = (next: 'add' | 'options') => {
    Keyboard.dismiss();
    setPanel(current => current === next ? null : next);
  };
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<View>(null);
  const [torznabOpen, setTorznabOpen] = useState(false);
  const [tests, setTests] = useState<Record<string, TestOutcome>>({});
  const [testing, setTesting] = useState<string | null>(null);
  // Sources whose check was passed on this screen: a test that failed before that says nothing about the check.
  const [passedHere, setPassedHere] = useState<ReadonlySet<string>>(() => new Set());
  const router = useRouter();
  // Another screen may have found out that a source refuses Maglev.
  useRefusalsVersion();
  // The source whose check is open, and the page it opens on: kept from the tap, so nothing reloads it meanwhile.
  const [solving, setSolving] = useState<{ id: string; page: string } | null>(null);
  // When the check closes, TalkBack focus goes back to the source's "?" button, or, once it answered and moved under On,
  // to its row there. The On tab remains available if a filter hides the row.
  const checked = useRef<string | null>(null);
  if (solving) checked.current = solving.id;
  const checkBtns = useRef(new Map<string, any>());
  const onGroupRef = useRef(null);
  const onRows = useRef(new Map<string, any>());
  const checkReturnRef = useMemo(
    () => ({
      get current() {
        const id = checked.current ?? '';
        return checkBtns.current.get(id) ?? onRows.current.get(id) ?? onGroupRef.current;
      },
    }),
    [],
  );

  // A new source list changes mirrors, warnings and which sources are turned off.
  const listsVersion = useListsVersion();
  const web = useWebSources();
  const listProviders = useMemo(() => providerMap(prefs, web), [prefs, web, listsVersion]);
  const all = useMemo(() => allProviderInfo(prefs), [prefs, listsVersion]);
  const byId = useMemo(() => new Map(all.map((p) => [p.id, p])), [all]);
  // Sources that last sat behind a Cloudflare check get their own section on top and are not listed twice.
  const position = useMemo(() => new Map(prefs.enabled.map((id, i) => [id, i + 1])), [prefs.enabled]);
  const checkList = useMemo(
    () => prefs.needsCheck.filter((id) => position.has(id) && !byId.get(id)?.turnedOff).map((id) => byId.get(id)).filter((p): p is ProviderInfo => !!p?.cloudflare),
    [prefs.needsCheck, position, byId],
  );
  const checkIds = useMemo(() => new Set(checkList.map((p) => p.id)), [checkList]);
  const onList = useMemo(() => prefs.enabled.filter((id) => !checkIds.has(id)).map((id) => byId.get(id)).filter((p): p is ProviderInfo => !!p && !p.turnedOff), [prefs.enabled, byId, checkIds]);
  const offList = useMemo(
    () => all.filter((p) => (!position.has(p.id) || !!p.turnedOff) && (prefs.adult || !p.nsfw)),
    [all, position, prefs.adult],
  );
  // The category filter narrows On and Off; sources needing a check always show.
  const covers = (p: ProviderInfo) => providerCovers(p, category);
  const riskyList = all.filter((p) => !!p.unsafeReason && (prefs.adult || !p.nsfw));
  const needle = query.trim().toLocaleLowerCase();
  const matching = <T extends { name: string }>(rows: readonly T[]) =>
    needle ? rows.filter(row => row.name.toLocaleLowerCase().includes(needle)) : rows;
  const shownOn = matching(onList.filter(covers));
  const shownOff = matching(offList.filter(covers));
  const shownRisky = matching(riskyList.filter(covers));
  const shownChecks = matching(checkList);
  const webMatches = matching(web.filter(site => category === 'all' || (category === 'other' && site.kind !== 'website')));
  const webOn = webMatches.filter(site => site.enabled);
  const webOff = webMatches.filter(site => !site.enabled);

  const setEnabled = useCallback(
    (id: string, on: boolean) =>
      update((p) => ({ enabled: on ? (p.enabled.includes(id) ? p.enabled : [...p.enabled, id]) : p.enabled.filter((x) => x !== id) })),
    [update],
  );

  const move = useCallback(
    (id: string, delta: -1 | 1) =>
      update((p) => {
        const i = p.enabled.indexOf(id);
        const j = i + delta;
        if (i < 0 || j < 0 || j >= p.enabled.length) return {};
        const next = [...p.enabled];
        [next[i], next[j]] = [next[j], next[i]];
        return { enabled: next };
      }),
    [update],
  );

  const runTest = useCallback(
    async (id: string) => {
      setTesting(id);
      try {
        const extraProviders = await loadExtraProviders(prefs.torznab);
        const r = await testProvider(id, { extraProviders, mirrorOverride: prefs.mirrorOverride, waitSeconds: prefs.waitSeconds });
        setTests((t) => ({ ...t, [id]: { ok: r.ok, ms: r.ms, message: r.message } }));
        // Asked for a check again (by another of its sites, say): the pass given here says nothing about that one.
        if (r.state === 'challenge') setPassedHere((s) => new Set([...s].filter((x) => x !== id)));
        // Only an answer takes the mark away. A check that was passed says nothing about the search.
        if (r.ok) update((p) => ({ needsCheck: p.needsCheck.filter((x) => x !== id) }));
        return r;
      } catch {
        setTests((t) => ({ ...t, [id]: { ok: false, ms: 0, message: "Didn't answer" } }));
        return null;
      } finally {
        setTesting(null);
      }
    },
    [prefs, update],
  );

  const refuses = (p: ProviderInfo) => refusesAfterCheck(p.id, searchAddress(p, prefs.mirrorOverride[p.id]));
  const sitePage = (p: ProviderInfo) => checkPage(p, prefs.mirrorOverride[p.id]);
  const checkNote = (p: ProviderInfo): string => {
    if (testing === p.id) return sourceCheckCopy.asking;
    if (refuses(p)) return refusedSourceCopy.line(p.name);
    return passedHere.has(p.id) && tests[p.id]?.ok === false ? sourceCheckCopy.noAnswer : sourceCheckCopy.tap;
  };
  /** After a check was passed: ask the source once, and say what came of it. The mark goes only when it answered. */
  const askAfterCheck = async (p: ProviderInfo, page: string) => {
    const address = searchAddress(p, prefs.mirrorOverride[p.id]);
    notePassed(p.id, page);
    setPassedHere((s) => new Set(s).add(p.id));
    const r = await runTest(p.id);
    AccessibilityInfo.announceForAccessibility(
      r?.ok
        ? sourceCheckCopy.answered(p.name)
        : refusesAfterCheck(p.id, address)
          ? refusedSourceCopy.line(p.name)
          : r?.state === 'challenge'
            ? sourceCheckCopy.tap
            : sourceCheckCopy.noAnswer,
    );
    // Its row moved under On, or its button changed, so focus follows it.
    returnFocusTo(checkReturnRef);
  };

  const addTorznab = useCallback(
    async (draft: TorznabDraft) => {
      const id = uuid();
      await setTorznabApiKey(id, draft.apiKey);
      update((p) => ({
        torznab: [...p.torznab, { id, name: draft.name, url: draft.url, categories: TORZNAB_DEFAULT_CATEGORIES }],
        enabled: [...p.enabled, `${TORZNAB_PREFIX}${id}`],
      }));
      setTorznabOpen(false);
    },
    [update],
  );

  const removeTorznab = useCallback(
    (providerId: string) => {
      const bare = providerId.slice(TORZNAB_PREFIX.length);
      void deleteTorznabApiKey(bare);
      update((p) => {
        const useFor = { ...p.useFor };
        delete useFor[providerId];
        return {
          torznab: p.torznab.filter((t) => t.id !== bare),
          enabled: p.enabled.filter((x) => x !== providerId),
          useFor,
        };
      });
      setOpenId(null);
    },
    [update],
  );

  const setAddress = useCallback(
    (p: ProviderInfo, value: string) => {
      if (p.custom) {
        if (!value) return;
        const bare = p.id.slice(TORZNAB_PREFIX.length);
        update((s) => ({ torznab: s.torznab.map((t) => (t.id === bare ? { ...t, url: value } : t)) }));
        return;
      }
      update((s) => {
        const mirrorOverride = { ...s.mirrorOverride };
        if (value) mirrorOverride[p.id] = value;
        else delete mirrorOverride[p.id];
        return { mirrorOverride };
      });
    },
    [update],
  );

  const setUseFor = useCallback(
    (id: string, cats: Category[] | null) =>
      update((s: SearchPrefs) => {
        const useFor = { ...s.useFor };
        if (cats) useFor[id] = cats;
        else delete useFor[id];
        return { useFor };
      }),
    [update],
  );

  const note = (p: ProviderInfo): { text: string; tone: 'normal' | 'warning' | 'danger' } => {
    if (p.turnedOff) return { text: p.turnedOff.note ? listsCopy.providers.turnedOffWithNote(p.turnedOff.note) : listsCopy.providers.turnedOff, tone: 'warning' };
    const t = tests[p.id];
    const sourceType = p.custom ? 'Torznab' : p.id === 'gutenberg' || p.id === 'librivox' ? 'Files' : 'Torrents';
    const summary = `${sourceType} · ${coverage(p)}`;
    if (t && !t.ok) return { text: `${summary} · not responding`, tone: 'danger' };
    if (p.unsafeReason) return { text: p.unsafeReason, tone: 'warning' };
    return { text: t?.ok ? `${summary} · ${formatSeconds(t.ms)}` : summary, tone: 'normal' };
  };

  const solvingProvider = solving ? byId.get(solving.id) : undefined;
  const open = openId ? byId.get(openId) ?? null : null;
  const openPos = open ? prefs.enabled.indexOf(open.id) : -1;

  return (
    <SettingsPage title="Search sources">
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.section}>
        <View style={styles.actions}>
          <View style={styles.field}>
            <FocusAnchor anchorKey={rowKey('Add sources')}>
              <Button label={panel === 'add' ? 'Close' : 'Add'} accessibilityLabel={panel === 'add' ? 'Close add sources' : 'Add sources'}
                icon={panel === 'add' ? 'close' : 'plus'} expanded={panel === 'add'} stacked variant="ghost" onPress={() => togglePanel('add')} />
            </FocusAnchor>
          </View>
          <View style={styles.field}>
            <SourceLists title="Source lists" providers={listProviders} enabled={[...prefs.enabled, ...enabledWebIds(web)]} adult={prefs.adult} />
          </View>
          <View style={styles.field}>
            <FocusAnchor anchorKey={rowKey('Search options')}>
              <Button label={panel === 'options' ? 'Close' : 'Options'} accessibilityLabel={panel === 'options' ? 'Search options, close' : 'Search options'}
                buttonRef={optionsTrigger} icon={panel === 'options' ? 'close' : 'settings'} expanded={panel === 'options'} stacked variant="ghost" onPress={() => togglePanel('options')} />
            </FocusAnchor>
          </View>
        </View>
        {panel === 'add' ? (
          <Card>
            <WebSources title="Web sources" />
            <ListRow icon="network" title="Connect Jackett or Prowlarr" onPress={() => setTorznabOpen(true)} />
          </Card>
        ) : null}
        {panel === 'options' ? (
          <>
            <View style={styles.section}>
              <SectionHeader title="What sources to show" />
              <Card>
                <ListRow
                  title="Show adult sources"
                  subtitle={prefs.adult ? 'Adult sources are listed under Off' : 'Hidden until you turn this on'}
                  accessory={<Toggle value={prefs.adult} accessibilityLabel="Show adult sources" onValueChange={(adult) => {
                    if (!adult && category === 'adult') setCategory('all');
                    update({ adult });
                  }} />}
                />
                {prefs.adult ? (
                  <ListRow
                    title="Include adult results in All"
                    subtitle="Off keeps adult results under the Adult chip only."
                    accessory={<Toggle value={prefs.adultInAll} onValueChange={(adultInAll) => update({ adultInAll })} accessibilityLabel="Include adult results in All" />}
                  />
                ) : null}
                <ListRow
                  title="Warn about risky sources"
                  subtitle="Mark results from sources known for fake or harmful uploads."
                  accessory={<Toggle value={prefs.warnUnsafe} onValueChange={(warnUnsafe) => update({ warnUnsafe })} accessibilityLabel="Warn about risky sources" />}
                />
                {prefs.clearances.length > 0 || hasRefusals() ? (
                  <ListRow
                    icon="trash"
                    title="Clear robot-check passes"
                    subtitle={sourceCheckCopy.clear(prefs.clearances.length)}
                    destructive
                    pressableRef={clearTrigger}
                    onPress={() => {
                      haptic('warn');
                      setConfirmClear(true);
                    }}
                  />
                ) : null}
              </Card>
            </View>

            <View style={styles.section}>
              <SectionHeader title="How search behaves" />
              <Card>
                <ListRow
                  title="Search provider picker"
                  subtitle="Switch between files and torrents, YouTube, SoundCloud and Bilibili in the search bar."
                  accessory={<Toggle value={prefs.providerPicker} onValueChange={(providerPicker) => update({ providerPicker })} accessibilityLabel="Search provider picker" />}
                />
                <ChipGroup
                  label="Wait for slow sources"
                  options={WAITS}
                  value={prefs.waitSeconds}
                  onChange={(waitSeconds) => update({ waitSeconds })}
                />
                <ChipGroup label="Results per source" options={LIMITS} value={prefs.limit} onChange={(limit) => update({ limit })} />
                <ListRow
                  title="Hide dead torrents"
                  subtitle="Results no one is sharing"
                  accessory={<Toggle value={prefs.hideDead} onValueChange={(hideDead) => update({ hideDead })} accessibilityLabel="Hide dead torrents" />}
                />
                <ListRow
                  title="Trusted uploaders only"
                  subtitle="Hide Pirate Bay uploads from ordinary members"
                  accessory={<Toggle value={prefs.trustedUploadersOnly} onValueChange={(trustedUploadersOnly) => update({ trustedUploadersOnly })} accessibilityLabel="Trusted uploaders only" />}
                />
              </Card>
            </View>

            <View style={styles.section}>
              <SectionHeader title="Results" />
              <Card>
                <ChipGroup
                  label="Result name lines"
                  options={RESULT_NAME_LINES}
                  value={prefs.resultNameLines}
                  onChange={(resultNameLines) => update({ resultNameLines })}
                />
              </Card>
              <Caption>How many lines a long result name can use in Search.</Caption>
            </View>
          </>
        ) : null}
        <View style={styles.searchRow}>
          <View style={styles.field}>
            <TextField leadingIcon="search" clearable clearLabel="Clear source search" value={query} onChangeText={setQuery} placeholder="Find a source" accessibilityLabel="Find a source" autoCapitalize="none" autoCorrect={false} />
          </View>
          <FocusAnchor anchorKey={rowKey('Show sources for')}>
            <IconButton icon="filter" pressableRef={filterRef} selected={category !== 'all'}
              accessibilityLabel={`Show sources for ${CATEGORY_LABEL[category]}`}
              onPress={() => { Keyboard.dismiss(); setFilterOpen(true); }} />
          </FocusAnchor>
        </View>
        {category !== 'all' ? <Caption>{`Showing sources for ${CATEGORY_LABEL[category]}`}</Caption> : null}
        <SegmentedControl
          variant="underline"
          accessibilityLabel="Source groups"
          value={group}
          onChange={setGroup}
          options={[
            { value: 'on', label: 'On', count: shownOn.length + shownChecks.length + webOn.length, pressableRef: onGroupRef },
            { value: 'off', label: 'Off', count: shownOff.length + webOff.length },
            { value: 'risky', label: 'Risky', count: shownRisky.length },
          ]}
        />
      </View>

      {group === 'on' && shownChecks.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader title="Needs a quick check" />
          <Card>
            {shownChecks.map((p, i) => (
              <ProviderRow
                key={p.id}
                provider={p}
                enabled
                note={checkNote(p)}
                noteTone={refuses(p) ? 'normal' : 'accent'}
                wholeNote
                first={i === 0}
                onOpen={() => setOpenId(p.id)}
                onToggle={(on) => setEnabled(p.id, on)}
                onCheck={refuses(p) ? undefined : () => testing === p.id || setSolving({ id: p.id, page: sitePage(p) })}
                onOpenSite={refuses(p) ? () => openBrowser(router, { url: searchAddress(p, prefs.mirrorOverride[p.id]) }) : undefined}
                checkRef={keep(checkBtns.current, p.id)}
              />
            ))}
          </Card>
        </View>
      ) : null}

      {group !== 'risky' ? <SavedWebRows rows={group === 'on' ? webOn : webOff} /> : null}

      {group === 'on' && (shownOn.length > 0 || (shownChecks.length === 0 && webOn.length === 0)) ? <View style={styles.section}>
        <Card>
          {shownOn.length === 0 && shownChecks.length === 0 ? (
            query.trim() ? <EmptyBlock icon="search" title={empty.settingsSourcesMissing.title} body={empty.settingsSourcesMissing.body} /> : onList.length === 0 && checkList.length === 0 ? (
              <EmptyBlock icon="search" title={empty.settingsSourcesNoneOn.title} body={empty.settingsSourcesNoneOn.body} />
            ) : <EmptyBlock icon="search" title={empty.settingsSourcesNoneCover(CATEGORY_LABEL[category]).title} body={empty.settingsSourcesNoneCover(CATEGORY_LABEL[category]).body} />
          ) : null}
          {shownOn.map((p, i) => {
            const n = note(p);
            return (
              <ProviderRow
                key={p.id}
                provider={p}
                enabled
                position={position.get(p.id)}
                note={n.text}
                noteTone={n.tone}
                first={i === 0}
                onOpen={() => setOpenId(p.id)}
                onToggle={(on) => setEnabled(p.id, on)}
                rowRef={keep(onRows.current, p.id)}
              />
            );
          })}
        </Card>
      </View> : null}

      {group === 'off' && (shownOff.length > 0 || webOff.length === 0) ? (
        <View style={styles.section}>
          <Card>
            {shownOff.length === 0 ? <EmptyBlock icon="search" title={empty.settingsSourcesMissing.title} body={empty.settingsSourcesMissing.body} /> : null}
            {shownOff.map((p, i) => {
              const n = note(p);
              return (
                <ProviderRow
                  key={p.id}
                  provider={p}
                  enabled={false}
                  note={n.text}
                  noteTone={n.tone}
                  first={i === 0}
                  locked={!!p.turnedOff}
                  onOpen={() => setOpenId(p.id)}
                  onToggle={(on) => setEnabled(p.id, on)}
                />
              );
            })}
          </Card>
        </View>
      ) : null}

      {group === 'risky' ? (
        <View style={styles.section}>
          <Card>
            {shownRisky.length === 0 ? <EmptyBlock icon="search" title={empty.settingsRiskyMissing.title} body={empty.settingsRiskyMissing.body} /> : null}
            {shownRisky.map((p, i) => {
              const n = note(p);
              return <ProviderRow key={p.id} provider={p} enabled={prefs.enabled.includes(p.id) && !p.turnedOff} note={n.text} noteTone={n.tone} first={i === 0} locked={!!p.turnedOff} onOpen={() => setOpenId(p.id)} onToggle={(on) => setEnabled(p.id, on)} />;
            })}
          </Card>
        </View>
      ) : null}

      <Caption>Maglev doesn't host or index anything. Sources are third-party websites; you're responsible for what you download.</Caption>

      <Sheet title={sourceCheckCopy.confirmClear} visible={confirmClear} onClose={() => setConfirmClear(false)}
        returnFocusRef={clearReturnRef}
        subtitle={prefs.clearances.length ? sourceCheckCopy.clearCookies : sourceCheckCopy.clear(0)}>
        <ButtonPair>
          <Button label="Clear" variant="dangerFilled" guardKey="clear-site-checks" onPress={async () => {
            const hosts = clearSiteChecks();
            setPassedHere(new Set());
            const urls = hosts.map(h => `https://${h.host}/`);
            setConfirmClear(false);
            await clearCookies(urls);
            const incomplete = (await Promise.all(urls.map(url => cookiesLeft(url)))).some(Boolean);
            if (incomplete) haptic('fail');
            afterSheetCloses(() => showNotice({
              message: incomplete ? sourceCheckCopy.cookiesRemain : sourceCheckCopy.cleared, error: incomplete,
            }));
          }} />
          <Button label="Cancel" variant="secondary" onPress={() => setConfirmClear(false)} />
        </ButtonPair>
      </Sheet>
      <Sheet title="Show sources for" visible={filterOpen} onClose={() => setFilterOpen(false)} returnFocusRef={filterRef}>
        <View accessibilityRole="radiogroup" accessibilityLabel="Show sources for">
          <Card>
            {CATEGORY_ORDER.filter((c) => c !== 'adult' || prefs.adult).map((c) => (
              <ListRow key={c} title={CATEGORY_LABEL[c]} selected={category === c}
                onPress={() => { setCategory(c); setFilterOpen(false); }} />
            ))}
          </Card>
        </View>
      </Sheet>
      <ProviderSheet
        provider={open}
        prefs={prefs}
        enabled={!!open && prefs.enabled.includes(open.id) && !open.turnedOff}
        position={openPos}
        onCount={prefs.enabled.length}
        test={open ? tests[open.id] : undefined}
        testing={!!open && testing === open.id}
        onClose={() => setOpenId(null)}
        onTest={() => open && runTest(open.id)}
        onToggle={(on) => open && setEnabled(open.id, on)}
        onMove={(d) => open && move(open.id, d)}
        onUseFor={(cats) => open && setUseFor(open.id, cats)}
        onAddress={(v) => open && setAddress(open, v)}
        onRemove={open?.custom ? () => removeTorznab(open.id) : undefined}
      />
      {solving && solvingProvider?.cloudflare ? (
        <CloudflareSolverSheet
          visible
          providerName={solvingProvider.name}
          solverUrl={solving.page}
          onClose={() => setSolving(null)}
          returnFocusRef={checkReturnRef}
          onSolved={() => {
            setSolving(null);
            void askAfterCheck(solvingProvider, solving.page);
          }}
          onOpenSite={() => {
            setSolving(null);
            openBrowser(router, { url: solving.page });
          }}
        />
      ) : null}
      <TorznabSheet visible={torznabOpen} onClose={() => setTorznabOpen(false)} onAdd={addTorznab} />
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: spacing.sm },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  field: { flex: 1 },
  section: { gap: spacing.sm },
});
