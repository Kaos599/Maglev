import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useWebViewAvailable, type FilterListState, type FilterUpdateResult } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { haptic } from '../../constants/haptics';
import { browserSettingsCopy } from '../../constants/browserSettingsCopy';
import { filterListName, filterListsCopy } from '../../constants/filterListsCopy';
import { notices } from '../../constants/copy';
import { joinList } from '../../constants/joinedListCopy';
import { Banner, Button, ButtonPair, Dialog, ListRow } from '../../components/ui';
import { Caption, Card, InputSheet, Section, SettingsPage } from '../../components/settings/SettingsParts';
import { FilterListRow, type FilterMetaPart } from '../../components/settings/FilterListRow';
import { useBrowserPrefs } from '../../utils/prefs/browser';
import { useListPrefs } from '../../utils/prefs/lists';
import { FILTER_LISTS, customListId, displayName, toggleFilterList, updateFiltersNow, useFilterStatus, useUboLists, type UboList } from '../../utils/filters';
import { relativeTime } from '../../utils/feeds';
import { afterSheetCloses } from '../../components/browser/FloatingSheet';
import { hostOf, isHttpsUrl } from '../../utils/browserUrl';

const c = filterListsCopy;
const LIST_BY_ID = new Map(FILTER_LISTS.map((l) => [l.id, l]));

const listErrorText = (code: string): string =>
  (notices.browser.listError as Record<string, string>)[code] ?? notices.browser.listError.OTHER;

/** The row's last line: what is happening to the list, else when its text in use was updated. */
function metaOf(id: string, on: boolean, st: FilterListState | undefined): FilterMetaPart[] {
  if (st?.downloading) return [{ text: c.row.downloading, tone: 'download' }];
  if (st?.failed === 'waiting') return [{ text: c.row.waiting }];
  if (st?.failed === 'download') return [{ text: on ? c.row.couldntDownloadRetry : c.row.couldntDownload, tone: 'danger' }];
  if (st?.failed === 'refused') return [{ text: on ? c.row.unusableRetry : c.row.unusable, tone: 'danger' }];
  if (st?.failed === 'load') return [{ text: c.row.couldntLoad, tone: 'danger' }];
  const parts: FilterMetaPart[] = [];
  if (st?.updatedAt != null) parts.push({ text: c.row.updated(relativeTime(st.updatedAt)) });
  if (st?.failed === 'update') parts.push({ text: c.row.couldntUpdate, tone: 'danger' });
  if (st?.rules != null && st.onPhone) parts.unshift({ text: c.row.rules(st.rules) });
  const def = LIST_BY_ID.get(id);
  if (!parts.length && def && !def.bundled && !st?.onPhone && !on) parts.push({ text: c.notOnPhone });
  return parts;
}

/**
 * Settings › Browser › Blocking › Filter lists. A switch rebuilds the engine from the texts on the phone at once, with no
 * download; while it runs, the line under the title says so and a page opened meanwhile waits. Update now checks every
 * list that is on; "Updated" moves only for a list whose new text went live.
 */
export default function FilterListsSettings() {
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useEngineActions();
  const [prefs, setPrefs] = useBrowserPrefs();
  const [listPrefs] = useListPrefs();
  const status = useFilterStatus();
  const hasWebView = useWebViewAvailable();
  const [running, setRunning] = useState(false);
  // Update now's own result line: not stored, and not a time.
  const [result, setResult] = useState<FilterUpdateResult | null>(null);
  const [pending, setPending] = useState<{ id: string; url: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [regionsOpen, setRegionsOpen] = useState(false);
  const catalog = useUboLists();
  // uBlock Origin's own group sits with Maglev's lists; the rest follow in its order.
  const groups = useMemo(() => {
    const byGroup = new Map<UboList['group'], { id: string; name: string; line?: string }[]>();
    for (const list of catalog) {
      const { name, codes } = displayName(list.title);
      const rows = byGroup.get(list.group) ?? [];
      rows.push({ id: list.id, name, line: codes.length ? c.regions.codes(codes) : undefined });
      byGroup.set(list.group, rows);
    }
    return byGroup;
  }, [catalog]);
  const regions = groups.get('regions') ?? [];

  const states = useMemo(() => new Map((status?.lists ?? []).map((l) => [l.id, l])), [status]);
  const enabled = useMemo(() => new Set(prefs.filterLists), [prefs.filterLists]);
  const onCount = enabled.size;
  const customLists = useMemo(() => {
    // Distinguish lists on one host without exposing private subscription paths or query strings.
    const counts = new Map<string, number>();
    const rows = prefs.customLists.map((url) => {
      const id = customListId(url);
      const host = hostOf(url) || filterListName(id);
      const position = (counts.get(host) ?? 0) + 1;
      counts.set(host, position);
      return { id, url, host, position };
    });
    return rows.map(({ id, url, host, position }) => ({
      id, url, name: counts.get(host) === 1 ? host : `${host} (${position})`,
    }));
  }, [prefs.customLists]);
  const removing = pending && customLists.find(row => row.url === pending.url && row.id === pending.id);
  const meta = useMemo(() => {
    const byId = new Map<string, FilterMetaPart[]>();
    for (const { id } of [...FILTER_LISTS, ...catalog, ...customLists]) {
      byId.set(id, metaOf(id, enabled.has(id), states.get(id)));
    }
    return byId;
  }, [catalog, customLists, enabled, states]);
  const regionOnCount = regions.reduce((count, { id }) => count + Number(enabled.has(id)), 0);
  // A change native couldn't apply: the switch already moved back; say which list.
  const seenRevert = useRef(status?.revertCount ?? 0);
  useEffect(() => {
    if (!status) return;
    if (status.revertCount > seenRevert.current && status.reverted?.length) {
      const names = joinList(status.reverted.map((id) => filterListName(id, states.get(id)?.url)));
      showNotice({ message: c.couldntApply(names) }, 5000);
    }
    seenRevert.current = status.revertCount;
  }, [status, states, showNotice]);

  const toggle = useCallback((id: string, on: boolean) => {
    haptic('select');
    setResult(null);
    toggleFilterList(id, on);
  }, []);
  const remove = useCallback((id: string, url: string) => {
    haptic('warn');
    setPending({ id, url });
  }, []);
  const confirmRemove = () => {
    if (!removing) return;
    const { id, url } = removing;
    setPending(null);
    setResult(null);
    setPrefs((p) => ({ customLists: p.customLists.filter((x) => x !== url), filterLists: p.filterLists.filter((x) => x !== id) }));
  };
  const catalogRow = ({ id, name, line }: { id: string; name: string; line?: string }) => (
    <FilterListRow key={id} id={id} name={name} line={line} meta={meta.get(id)} on={enabled.has(id)} onToggle={toggle} />
  );

  const update = async () => {
    haptic('tap');
    setResult(null);
    setRunning(true);
    const res = await updateFiltersNow();
    setRunning(false);
    if (!res.ok) {
      haptic('fail');
      showNotice({ message: listErrorText(res.code) });
      return;
    }
    if (res.result.kind === 'failed' || res.result.kind === 'refused') haptic('fail');
    else haptic('done');
    setResult(res.result);
  };

  const applying = status?.state === 'applying';
  const updating = running || status?.state === 'updating';
  const head = updating && status?.state === 'starting'
    ? { bold: c.status.updating(onCount), rest: c.status.updatingBody }
    : !status
    ? { bold: null, rest: c.status.starting }
    : status.state === 'starting'
      ? { bold: null, rest: !hasWebView ? c.status.noBrowser : status.loadsWithBrowser ? c.status.loadsWithBrowser : c.status.starting }
      : applying
      ? { bold: c.status.applying, rest: c.status.applyingBody }
      : updating
        ? { bold: c.status.updating(onCount), rest: c.status.updatingBody }
        : { bold: null, rest: c.status.ready(onCount, listPrefs.listsAutoCheck) };

  const nameOf = (id: string) => filterListName(id, states.get(id)?.url);
  const resultLine =
    result?.kind === 'upToDate' ? c.upToDate : result?.kind === 'refused' ? c.refused(joinList(result.lists.map(nameOf))) : null;

  return (
    <SettingsPage title={browserSettingsCopy.sections.blocklists}>
      <Stack.Screen options={{ headerShown: false }} />

      <Text style={s.statusLine}>
        {head.bold ? <Text style={s.statusBold}>{`${head.bold}\n`}</Text> : null}
        {head.rest}
      </Text>

      {result?.kind === 'failed' ? (
        <Banner
          tone="danger"
          title={c.failedTitle(result.lists.length)}
          body={result.hosts.length ? c.failedBody(joinList(result.hosts)) : c.failedBodyNoHost}
          actionLabel={c.tryAgain}
          onAction={() => void update()}
        />
      ) : null}

      <Section title={c.groups.builtIn}>
        <Card>
          {FILTER_LISTS.map((l) => (
            <FilterListRow
              key={l.id}
              id={l.id}
              name={c.lists[l.id].name}
              line={c.lists[l.id].line}
              meta={meta.get(l.id)}
              on={enabled.has(l.id)}
              onToggle={toggle}
            />
          ))}
          {groups.get('default')?.map(catalogRow)}
          {customLists.map(({ id, url, name }) => (
            <FilterListRow
              key={id}
              id={id}
              name={name}
              line={c.customLine}
              meta={meta.get(id)}
              on={enabled.has(id)}
              onToggle={toggle}
              removeLabel={c.remove(name)}
              customUrl={url}
              onRemove={remove}
            />
          ))}
          <ListRow icon="plus" title={c.addList} onPress={() => setAddOpen(true)} />
        </Card>
      </Section>

      {(['ads', 'privacy', 'malware', 'annoyances', 'multipurpose'] as const).map((g) => {
        const rows = groups.get(g) ?? [];
        return rows.length ? (
          <Section key={g} title={c.groups[g]}>
            <Card>{rows.map(catalogRow)}</Card>
          </Section>
        ) : null;
      })}

      {regions.length ? (
        <Section title={c.groups.regions}>
          <Card>
            <ListRow
              title={c.regions.count(regions.length)}
              subtitle={regionOnCount ? c.regions.on(regionOnCount) : undefined}
              expanded={regionsOpen}
              value={regionsOpen ? c.regions.hide : c.regions.show}
              onPress={() => {
                haptic('select');
                setRegionsOpen((o) => !o);
              }}
              accessibilityHint={regionsOpen ? undefined : settingsACopy.browserBlocklists.regionsHint}
            />
            {regionsOpen ? regions.map(catalogRow) : null}
          </Card>
        </Section>
      ) : null}

      <View style={s.footer}>
        {resultLine ? <Text style={s.result}>{resultLine}</Text> : null}
        <Button
          label={updating ? c.updating : c.updateNow}
          icon="download"
          variant="secondary"
          fullWidth
          loading={updating}
          disabled={!status || updating || applying}
          onPress={() => void update()}
        />
        {status?.lists.some((l) => l.on && l.failed === 'waiting') ? <Caption>{c.updateNowHint}</Caption> : null}
        <Caption>{c.credit}</Caption>
        <Caption>{c.downloadedNote}</Caption>
      </View>

      <Dialog
        visible={!!removing}
        title={c.removeTitle}
        onClose={() => setPending(null)}
        actions={
          <ButtonPair>
            <Button label={c.removeAction} variant="dangerFilled" guardKey={removing?.id} fullWidth onPress={confirmRemove} />
            <Button label={c.cancel} variant="secondary" fullWidth onPress={() => setPending(null)} />
          </ButtonPair>
        }
      >
        <Text style={s.result}>{c.removeNote}</Text>
        <Text style={s.address}>{removing?.name}</Text>
      </Dialog>

      <InputSheet
        visible={addOpen}
        inputKind="url"
        title={c.addList}
        subtitle={c.addListSubtitle}
        initial="https://"
        placeholder="https://" // i18n-ok: HTTPS URL scheme example
        submitLabel={settingsACopy.browserBlocklists.add}
        validate={(raw) => (isHttpsUrl(raw) ? null : c.addListInvalid)}
        onClose={() => setAddOpen(false)}
        onSubmit={(raw) => {
          setAddOpen(false);
          const id = customListId(raw);
          setPrefs((p) => ({
            customLists: p.customLists.includes(raw) ? p.customLists : [...p.customLists, raw],
            filterLists: p.filterLists.includes(id) ? p.filterLists : [...p.filterLists, id],
          }));
          afterSheetCloses(() => showNotice({ message: notices.browser.listAddressAdded }, 2500));
        }}
      />
    </SettingsPage>
  );
}

const makeStyles = (col: ThemeColors) =>
  StyleSheet.create({
    statusLine: { ...type.body, fontSize: type.size.sm, lineHeight: 18, color: col.textMuted },
    statusBold: { ...type.body, fontSize: type.size.sm, color: col.text },
    footer: { gap: spacing.sm },
    address: { ...type.mono, fontSize: type.size.md, color: col.text },
    result: { ...type.body, fontSize: type.size.sm, color: col.textMuted },
  });
