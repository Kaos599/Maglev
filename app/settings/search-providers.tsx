import React, { useCallback, useMemo, useRef, useState } from 'react';
import { decisionCopy } from '../../constants/decisionCopy.ts';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { AccessibilityInfo, Keyboard, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { FocusAnchor, rowKey } from '../../components/settings/settingsFocus';
import { spacing } from '../../constants/theme';
import { haptic } from '../../constants/haptics';
import { useEngineActions } from '../../context/EngineContext';
import { Button, ButtonPair, Dialog, IconButton, Sheet, EmptyBlock, ListRow, SectionHeader, SegmentedControl, TextField, Toggle } from '../../components/ui';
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
import { useNamedPage } from '../../components/search/NamedChoices';
import { SourceLists } from '../../components/search/SourceLists';
import { enabledWebIds, useWebSources } from '../../utils/prefs/webSources';
import { WebSources } from '../../components/search/WebSources';

const WAITS = ([5, 8, 15] as const).map((value) => ({ value, label: settingsBCopy.searchProviders.testSeconds({ seconds: value }) }));
const LIMITS = [
  { value: 25, label: '25' },
  { value: 50, label: '50' },
  { value: 100, label: '100' },
] as const;
const RESULT_NAME_LINES = [
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 0, label: settingsBCopy.searchProviders.unlimitedNameLines },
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
  const [openId, setOpenId] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>('all');
  const [group, setGroup] = useState<'on' | 'off' | 'risky'>('on');
  const [query, setQuery] = useState('');
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const [managing, setManaging] = useState(!!focus && focus !== 'search-category');
  const [showOptions, setShowOptions] = useState(!!focus && !['search-web', 'search-jackett', 'search-lists', 'search-options', 'search-manage', 'search-category'].includes(focus));
  const { showNotice } = useEngineActions();
  const [confirmClear, setConfirmClear] = useState(false);
  const cleared = useRef<Promise<boolean> | null>(null);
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
  // to its row there. The On tab remains available if paging or a filter hides the row.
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
  const { rows: shownOn, controls: onPages } = useNamedPage(onList.filter(covers), query, category);
  const { rows: shownOff, controls: offPages } = useNamedPage(offList.filter(covers), query, category);
  const { rows: shownRisky, controls: riskyPages } = useNamedPage(riskyList.filter(covers), query, category);
  const { rows: shownChecks, controls: checkPages } = useNamedPage(checkList, query);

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
        setTests((t) => ({ ...t, [id]: { ok: false, ms: 0, message: settingsBCopy.searchProviders.didNotAnswer } }));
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
    if (t && !t.ok) return { text: settingsBCopy.searchProviders.notResponding({ coverage: coverage(p) }), tone: 'danger' };
    if (p.unsafeReason) return { text: p.unsafeReason, tone: 'warning' };
    return { text: t?.ok ? `${coverage(p)} · ${formatSeconds(t.ms)}` : coverage(p), tone: 'normal' };
  };

  const solvingProvider = solving ? byId.get(solving.id) : undefined;
  const open = openId ? byId.get(openId) ?? null : null;
  const openPos = open ? prefs.enabled.indexOf(open.id) : -1;

  return (
    <SettingsPage title={settingsBCopy.searchProviders.title}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.section}>
        <Card>
          <ListRow title={settingsBCopy.searchProviders.manageSources} expanded={managing} value={managing ? settingsBCopy.searchProviders.hide : undefined}
            accessibilityHint={managing ? settingsBCopy.searchProviders.hideSettingsHint : settingsBCopy.searchProviders.manageHint}
            onPress={() => setManaging(value => !value)} />
        </Card>
        {managing ? (
          <>
            <WebSources title={settingsBCopy.searchProviders.webSources} />
            <Card>
              <ListRow icon="plus" title={settingsBCopy.searchProviders.connectIndexer} subtitle={settingsBCopy.searchProviders.connectIndexerCaption} onPress={() => setTorznabOpen(true)} />
            </Card>
            <SourceLists title={settingsBCopy.searchProviders.sourceLists} providers={listProviders} enabled={[...prefs.enabled, ...enabledWebIds(web)]} adult={prefs.adult} />
            <Card><ListRow title={settingsBCopy.searchProviders.searchOptions} expanded={showOptions} subtitle={showOptions ? settingsBCopy.searchProviders.hideOptions : settingsBCopy.searchProviders.optionsSummary} onPress={() => setShowOptions((v) => !v)} /></Card>
            {showOptions ? (
              <>
                <View style={styles.section}>
                  <SectionHeader title={settingsBCopy.searchProviders.visibility} />
                  <Card>
                    <ListRow
                      title={settingsBCopy.searchProviders.showAdultSources}
                      subtitle={prefs.adult ? settingsBCopy.searchProviders.adultSourcesVisible : settingsBCopy.searchProviders.adultSourcesHidden}
                      accessory={<Toggle value={prefs.adult} accessibilityLabel={settingsBCopy.searchProviders.showAdultSources} onValueChange={(adult) => {
                        if (!adult && category === 'adult') setCategory('all');
                        update({ adult });
                      }} />}
                    />
                    {prefs.adult ? (
                      <ListRow
                        title={settingsBCopy.searchProviders.includeAdultInAll}
                        subtitle={settingsBCopy.searchProviders.includeAdultCaption}
                        accessory={<Toggle value={prefs.adultInAll} onValueChange={(adultInAll) => update({ adultInAll })} accessibilityLabel={settingsBCopy.searchProviders.includeAdultInAll} />}
                      />
                    ) : null}
                    <ListRow
                      title={settingsBCopy.searchProviders.warnUnsafe}
                      subtitle={settingsBCopy.searchProviders.warnUnsafeCaption}
                      accessory={<Toggle value={prefs.warnUnsafe} onValueChange={(warnUnsafe) => update({ warnUnsafe })} accessibilityLabel={settingsBCopy.searchProviders.warnUnsafe} />}
                    />
                    {prefs.clearances.length > 0 || hasRefusals() ? (
                      <ListRow
                        icon="trash"
                        destructive
                        title={settingsBCopy.searchProviders.clearSiteChecks}
                        subtitle={sourceCheckCopy.clear(prefs.clearances.length)}
                        onPress={() => {
                          haptic('warn');
                          setConfirmClear(true);
                        }}
                      />
                    ) : null}
                  </Card>
                </View>

                <View style={styles.section}>
                  <SectionHeader title={settingsBCopy.searchProviders.behavior} />
                  <Card>
                    <ChipGroup
                      label={settingsBCopy.searchProviders.waitForSlowSources}
                      options={WAITS}
                      value={prefs.waitSeconds}
                      onChange={(waitSeconds) => update({ waitSeconds })}
                    />
                    <ChipGroup label={settingsBCopy.searchProviders.resultsPerSource} options={LIMITS} value={prefs.limit} onChange={(limit) => update({ limit })} />
                    <ListRow
                      title={settingsBCopy.searchProviders.hideDead}
                      subtitle={settingsBCopy.searchProviders.hideDeadCaption}
                      accessory={<Toggle value={prefs.hideDead} onValueChange={(hideDead) => update({ hideDead })} accessibilityLabel={settingsBCopy.searchProviders.hideDead} />}
                    />
                    <ListRow
                      title={settingsBCopy.searchProviders.trustedOnly}
                      subtitle={settingsBCopy.searchProviders.trustedOnlyCaption}
                      accessory={<Toggle value={prefs.trustedUploadersOnly} onValueChange={(trustedUploadersOnly) => update({ trustedUploadersOnly })} accessibilityLabel={settingsBCopy.searchProviders.trustedOnly} />}
                    />
                  </Card>
                </View>

                <View style={styles.section}>
                  <SectionHeader title={settingsBCopy.searchProviders.results} />
                  <Card>
                    <ChipGroup
                      label={settingsBCopy.searchProviders.resultNameLines}
                      options={RESULT_NAME_LINES}
                      value={prefs.resultNameLines}
                      onChange={(resultNameLines) => update({ resultNameLines })}
                    />
                  </Card>
                  <Caption>{settingsBCopy.searchProviders.resultNameLinesCaption}</Caption>
                </View>
              </>
            ) : null}
          </>
        ) : null}
        <View style={styles.searchRow}>
          <View style={styles.field}>
            <TextField leadingIcon="search" clearable clearLabel={settingsBCopy.searchProviders.clearSearch} value={query} onChangeText={setQuery} placeholder={settingsBCopy.searchProviders.findSource} accessibilityLabel={settingsBCopy.searchProviders.findSource} autoCapitalize="none" autoCorrect={false} />
          </View>
          <FocusAnchor anchorKey={rowKey(settingsBCopy.searchProviders.mediaKinds)}>
            <IconButton icon="filter" pressableRef={filterRef} selected={category !== 'all'}
              accessibilityLabel={settingsBCopy.searchProviders.showSourcesForCategory({ category: CATEGORY_LABEL[category] })}
              onPress={() => { Keyboard.dismiss(); setFilterOpen(true); }} />
          </FocusAnchor>
        </View>
        {category !== 'all' ? <Caption>{settingsBCopy.searchProviders.showingSourcesFor({ category: CATEGORY_LABEL[category] })}</Caption> : null}
        <SegmentedControl
          variant="underline"
          accessibilityLabel={settingsBCopy.searchProviders.sourceGroups}
          value={group}
          onChange={setGroup}
          options={[
            { value: 'on', label: settingsBCopy.states.on, count: onList.length + checkList.length, pressableRef: onGroupRef },
            { value: 'off', label: settingsBCopy.searchProviders.disabledSources, count: offList.length },
            { value: 'risky', label: settingsBCopy.searchProviders.riskySources, count: riskyList.length },
          ]}
        />
      </View>

      {group === 'on' && shownChecks.length > 0 ? (
        <View style={styles.section}>
          <SectionHeader title={settingsBCopy.searchProviders.needsSiteCheck} />
          {checkPages}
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

      {group === 'on' && (shownOn.length > 0 || shownChecks.length === 0) ? <View style={styles.section}>
        {onPages}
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

      {group === 'off' ? (
        <View style={styles.section}>
          {offPages}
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
          {riskyPages}
          <Card>
            {shownRisky.length === 0 ? <EmptyBlock icon="search" title={empty.settingsRiskyMissing.title} body={empty.settingsRiskyMissing.body} /> : null}
            {shownRisky.map((p, i) => {
              const n = note(p);
              return <ProviderRow key={p.id} provider={p} enabled={prefs.enabled.includes(p.id) && !p.turnedOff} note={n.text} noteTone={n.tone} first={i === 0} locked={!!p.turnedOff} onOpen={() => setOpenId(p.id)} onToggle={(on) => setEnabled(p.id, on)} />;
            })}
          </Card>
        </View>
      ) : null}

      <Caption>{settingsBCopy.searchProviders.thirdPartyNotice}</Caption>

      <Sheet title={settingsBCopy.searchProviders.mediaKinds} visible={filterOpen} onClose={() => setFilterOpen(false)} returnFocusRef={filterRef}>
        <View accessibilityRole="radiogroup" accessibilityLabel={settingsBCopy.searchProviders.mediaKinds}>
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
      <Dialog
        visible={confirmClear}
        title={sourceCheckCopy.clearTitle}
        icon="warning"
        onClose={() => setConfirmClear(false)}
        onExited={() => {
          void cleared.current?.then((remaining) => showNotice({
            message: remaining ? sourceCheckCopy.remaining : sourceCheckCopy.cleared,
            error: remaining,
          }, remaining ? 5000 : 2500));
          cleared.current = null;
        }}
        actions={
          <ButtonPair>
            <Button label={settingsBCopy.searchProviders.clearPasses} variant="dangerFilled" fullWidth guardKey="clear-passes" onPress={() => {
              const hosts = clearSiteChecks();
              setPassedHere(new Set());
              const urls = hosts.map((h) => `https://${h.host}/`);
              cleared.current = clearCookies(urls)
                .then(() => Promise.all(urls.map((url) => cookiesLeft(url))))
                .then((remaining) => remaining.some(Boolean));
              setConfirmClear(false);
            }} />
            <Button label={decisionCopy.cancel.robotChecks} variant="secondary" fullWidth onPress={() => setConfirmClear(false)} />
          </ButtonPair>
        }
      >
        <Caption>{sourceCheckCopy.clearNote}</Caption>
      </Dialog>
      <TorznabSheet visible={torznabOpen} onClose={() => setTorznabOpen(false)} onAdd={addTorznab} />
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  field: { flex: 1 },
  section: { gap: spacing.sm },
});
