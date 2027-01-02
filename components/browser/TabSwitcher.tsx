import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TabThumbnail } from 'maglev-engine';
import { FlatList, Keyboard, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { browserCopy as bc } from '../../constants/browserCopy';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { browserTabs } from '../../constants/copy';
import { joinList } from '../../constants/joinedListCopy';
import { haptic } from '../../constants/haptics';
import { useBrowserPrefs } from '../../utils/prefs/browser';
import { usePageIcons } from '../../utils/browser/siteIcons';
import { hostOf } from '../../utils/browserUrl';
import {
  getGroup,
  getTab,
  groupTabs,
  isBlank,
  nextGroupColor,
  pickerGroups,
  startPageOnly,
  switcherOrder,
  type SwitcherEntry,
  type Tab,
  type TabGroup,
  type TabsState,
} from '../../utils/browser/tabs';
import { Button, ButtonPair, EmptyBlock, IconButton, ListRow, PressableScale, SegmentedControl, Sheet, TextField } from '../ui';
import { FloatingActionButton } from '../FloatingActionButton';
import { afterSheetCloses } from './FloatingSheet';
import { overlayComing, returnFocusTo } from '../../utils/lastPressed';
import { GroupDot, colourName, groupTitle } from './groupParts';
import { GroupMenu, GroupPage, type TabRowPart } from './GroupPage';
import { GroupPicker } from './GroupPicker';
import { GroupSheet } from './GroupSheet';
import { previewTitle, tabGrid, TabPreviewCard } from './TabPreviewCard';
import { siteInitial } from './SiteIcon';
import { TabSelection } from './TabSelection';
import { TabIcon } from './TabIcon';
import { TabMenu } from './TabMenu';
import type { GroupActions } from './useGroupActions';

const G = browserTabs.groups;

export interface TabSwitcherProps {
  state: TabsState;
  /** Newest first, a group as one entry (`switcherEntries`). */
  entries: SwitcherEntry[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  /** A new tab, in `groupId` when given ("+" on a group page). */
  onNewTab: (groupId?: string, replacement?: Tab) => void;
  onPrivateChange: (next: boolean) => void;
  onCloseAll: (section: Section, onUndo: () => void) => void;
  /** Live document ids are tied to this render's tab records, never restored by address. */
  previewDocuments?: ReadonlyMap<Tab, string>;
  /** Leaves the switcher without choosing. */
  onDismiss: () => void;
  backRef?: React.RefObject<(() => void) | null>;
  /** Opens straight on this group's page (the strip's group button); Back then leaves the switcher. */
  initialGroup?: string | null;
  groups: GroupActions;
  /** False for a tab that may never join a group (a sign-in tab). */
  canGroup: (tabId: string) => boolean;
}

export const titleOf = previewTitle;

type Section = 'tabs' | 'groups';
const S = browserTabs.switcher;

/** Search the names people see. A matching member keeps its whole group together. */
function shownEntries(entries: SwitcherEntry[], section: Section, query: string) {
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const tabMatches = (tab: Tab) => matches(titleOf(tab)) || matches(hostOf(tab.url));
  return entries.filter((entry) => entry.kind === 'tab'
    ? section === 'tabs' && tabMatches(entry.tab)
    : matches(groupTitle(entry.group, entry.tabs.length)) || entry.tabs.some(tabMatches));
}

/** The hosts of a group's first tabs, for the second line of its card. */
function hostsOf(tabs: Tab[]): string {
  const hosts = [...new Set(tabs.map((t) => (isBlank(t) ? '' : hostOf(t.url))).filter(Boolean))].slice(0, 4);
  return hosts.length ? joinList(hosts) : browserTabs.switcher.blankTitle;
}

type SheetState =
  | null
  | { mode: 'create'; tabId: string | null }
  | { mode: 'edit'; groupId: string; focus: 'name' | 'colour' };

/** The full-screen tab list, and the group page over it. The parent unmounts it when closed. */
export function TabSwitcher({ state, entries, activeId, onSelect, onClose, onNewTab, onCloseAll, onPrivateChange, onDismiss, backRef, initialGroup, groups, canGroup, previewDocuments }: TabSwitcherProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const [prefs] = useBrowserPrefs();
  const [section, setSection] = useState<Section>('tabs');
  const [selecting, setSelecting] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const query = search ?? '';
  const searchRef = useRef<View>(null);
  const closeSearch = useCallback(() => {
    Keyboard.dismiss();
    setSearch(null);
    returnFocusTo(searchRef);
  }, []);
  const { width, fontScale } = useWindowDimensions();
  const grid = tabGrid(width - insets.left - insets.right, fontScale);
  const library = section === 'groups';
  const tabSection = prefs.privateBrowsing ? 'private' : 'tabs';
  const searchLabel = library ? S.searchGroups : S.searchTabs;
  const columns = library ? 1 : grid.columns;
  const recent = library && prefs.saveHistory && !prefs.privateBrowsing ? groups.recent ?? [] : [];
  const closed = shownEntries(recent.map(({ group, tabs }) => ({ kind: 'group', group, tabs })), section, query);
  const replacement = startPageOnly(state);
  const openCount = replacement ? 0 : state.tabs.length;
  const newLooseTab = () => onNewTab(undefined, replacement);
  const open = openCount ? shownEntries(entries, section, query) : [];
  const results = [...open, ...closed];
  const groupCount = entries.filter(e => e.kind === 'group').length;
  // Only a normal web page can supply a site icon. Sign-in tabs are ephemeral.
  const hosts = prefs.showSiteIcons && !prefs.privateBrowsing
    ? state.tabs.filter((t) => !t.private && canGroup(t.id)).map((t) => hostOf(t.url)).filter(Boolean)
    : [];
  const icons = usePageIcons(hosts);
  const [menu, setMenu] = useState<'options' | { target: string } | null>(null);
  const [groupMenu, setGroupMenu] = useState<string | null>(null);
  const savedGroup = recent.find(r => r.group.id === groupMenu);
  const menuGroup = getGroup(state, groupMenu) ?? savedGroup?.group;
  const closeLabel = library ? S.closeAllGroups : browserTabs.switcher.closeAll;
  const canClose = library ? groupCount > 0 : openCount > 0;
  // A background tab or a changed group should not silently join a close the user already reviewed.
  const target = menu ? JSON.stringify([section, state.tabs.filter(t => !library || getGroup(state, t.group)).map(t => [t.id, t.group])]) : '';
  const confirming = !!menu && menu !== 'options' && menu.target === target && canClose;
  useEffect(() => {
    if (menu && menu !== 'options' && !confirming) setMenu(null);
    if (groupMenu && !menuGroup) setGroupMenu(null);
  }, [menu, confirming, groupMenu, menuGroup]);
  const question = library ? S.confirmGroups(groupCount) : S.confirmAll(state.tabs.length);
  const detail = library
    ? G.count(state.tabs.filter(tab => getGroup(state, tab.group)).length) + '. ' + S.groupsOnly
    : groupCount ? S.includesGroups : undefined;
  const menuRef = useRef<any>(null);
  const [page, setPage] = useState<string | null>(initialGroup ?? null);
  const [tabMenu, setTabMenu] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState>(null);
  const editorBackRef = useRef<(() => boolean) | null>(null);
  const dotRef = useRef<any>(null);
  const titleRef = useRef<any>(null);
  // Each tab row's node by tab id. The list re-renders rows while the menu is up, so the node pressed to open the menu can
  // be gone by the time it closes; the menu and the group picker hand TalkBack focus back to the tab's row as it is now.
  const rowRefs = useRef(new Map<string, any>());
  const moreRefs = useRef(new Map<string, any>());
  // The same for each group's card in the list, and each row's main button and ⋮ on the group page.
  const cardRefs = useRef(new Map<string, any>());
  const groupMoreRefs = useRef(new Map<string, any>());
  const focusGroup = useRef<string | null>(null);
  const groupMenuRef = useMemo(() => ({
    get current() {
      const id = focusGroup.current ?? '';
      return groupMoreRefs.current.get(id) ?? cardRefs.current.get(id) ?? menuRef.current;
    },
  }), []);
  const pageRows = useRef(new Map<string, Partial<Record<TabRowPart, any>>>());
  const onPageRowNode = (id: string, part: TabRowPart, node: any) => {
    const parts = pageRows.current.get(id) ?? {};
    if (node) parts[part] = node;
    else delete parts[part];
    if (parts.row || parts.more) pageRows.current.set(id, parts);
    else pageRows.current.delete(id);
  };
  const focusTab = useRef<string | null>(null);
  // Which control of a group page row opened its menu: focus goes back to that one while the row is still there.
  const menuFrom = useRef<TabRowPart>('row');
  if (tabMenu) focusTab.current = tabMenu;
  if (picker) focusTab.current = picker;
  // Read when focus moves, so they hold what is on screen then, not when the menu opened.
  const latest = useRef({ state, page: null as string | null });
  const tabRowRef = useMemo(
    () => ({
      get current() {
        const id = focusTab.current ?? '';
        const { state: now, page: onPage } = latest.current;
        const tab = getTab(now, id);
        // In the list: the tab's row, or the card of the group it just joined.
        if (!onPage && menuFrom.current === 'more' && moreRefs.current.has(id)) return moreRefs.current.get(id);
        if (!onPage) return rowRefs.current.get(id) ?? (tab?.group ? cardRefs.current.get(tab.group) : null) ?? null;
        // On a group page the list under it is hidden from TalkBack, so never its rows. While the tab is still in the
        // group, the control of its row that opened the menu takes focus back (the ⋮ says the new place after a move);
        // once the tab left (removed, moved to another group, closed), the page's title does.
        if (tab?.group !== onPage) return titleRef.current;
        const parts = pageRows.current.get(id);
        return parts?.[menuFrom.current] ?? parts?.row ?? parts?.more ?? titleRef.current;
      },
    }),
    [],
  );
  // Opens a sheet once the menu that asked for it is gone. The menu's own hand-back waits for it, so its tab row is not
  // read just before the new sheet's title.
  const openNext = (fn: () => void) => {
    overlayComing();
    afterSheetCloses(fn);
  };
  // A row taken out of the group with no menu (the screen reader's action, or a drop on "Remove from group") leaves
  // focus on nothing, so it goes to the page's title, or to the tab's row once the emptied page has closed.
  const removeFromPage = (id: string) => {
    focusTab.current = id;
    groups.removeFromGroup(id);
    returnFocusTo(tabRowRef);
  };
  const openTabMenu = (id: string, from: TabRowPart) => {
    menuFrom.current = from;
    setTabMenu(id);
  };

  const pageGroup = getGroup(state, page);
  latest.current = { state, page: pageGroup?.id ?? null };
  // The group page is drawn over this list, not in a modal, so while it is open the list and its header are hidden
  // from a screen reader; otherwise it would walk the covered tabs behind the group.
  // Accessibility flags alone still leave the covered buttons in the keyboard's Tab order.
  const covered = pageGroup && styles.covered;
  const underGroup = pageGroup ? ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const) : null;
  // The group went (deleted, emptied, ungrouped): back to the list, or out when the page was opened from the strip.
  useEffect(() => {
    if (page && !pageGroup) {
      setSelecting(false);
      if (initialGroup) onDismiss();
      else setPage(null);
    }
  }, [page, pageGroup, initialGroup, onDismiss]);

  const back = () => {
    if (initialGroup) onDismiss();
    else setPage(null);
  };
  // The owning screen has the only focused Back listener. Rendering a page update cannot change its priority.
  useLayoutEffect(() => {
    if (!backRef) return;
    backRef.current = () => {
      if (editorBackRef.current?.()) return;
      if (selecting) setSelecting(false);
      else if (page && !initialGroup) setPage(null);
      else if (search !== null) closeSearch();
      else onDismiss();
    };
    return () => { backRef.current = null; };
  }, [backRef, page, initialGroup, selecting, search, closeSearch, onDismiss]);

  const menuTab = tabMenu ? getTab(state, tabMenu) : undefined;
  // On a group page the menu also moves the tab one place, the same as a drag or the screen reader's actions. Focus then
  // goes back to the row's ⋮ button, whose label says the new position, so nothing is announced over it.
  const pageTabs = pageGroup ? groupTabs(state, pageGroup.id) : [];
  const menuAt = menuTab ? pageTabs.findIndex((t) => t.id === menuTab.id) : -1;
  const moveMenuTab = (to: number) => {
    const tab = menuTab;
    setTabMenu(null);
    if (!tab) return;
    groups.moveInGroup(tab.id, to);
  };
  const pickerTab = picker ? getTab(state, picker) : undefined;
  const editGroup = sheet?.mode === 'edit' ? getGroup(state, sheet.groupId) : undefined;
  // Hidden sheets must forget targets that vanished, even if Undo later reuses the id.
  useLayoutEffect(() => {
    if (tabMenu && !menuTab) setTabMenu(null);
    if (picker && !pickerTab) setPicker(null);
    if (sheet?.mode === 'edit' && !editGroup) setSheet(null);
    if (sheet?.mode === 'create' && sheet.tabId && !getTab(state, sheet.tabId)) setSheet(null);
  }, [tabMenu, menuTab, picker, pickerTab, sheet, editGroup, state]);
  const sheetInitial = editGroup ? { name: editGroup.name, color: editGroup.color } : { name: '', color: nextGroupColor(state) };

  const editFromMenu = (focus: 'name' | 'colour') => {
    if (!menuGroup) return;
    const edit = () => setSheet({ mode: 'edit', groupId: menuGroup.id, focus });
    openNext(edit);
  };

  const submitSheet = (meta: { name?: string; color?: TabGroup['color'] }) => {
    const cur = sheet;
    setSheet(null);
    if (!cur) return;
    if (cur.mode === 'edit') groups.updateGroup(cur.groupId, meta);
    else if (cur.tabId) groups.addToNewGroup(cur.tabId, meta);
    else {
      const id = !openCount && replacement ? groups.moveSelected([replacement.id], meta) : groups.createGroup(meta);
      if (id) setPage(id);
    }
  };

  const renderTabIcon = (tab: Tab) => {
    if (!prefs.showSiteIcons) return null;
    return <TabIcon tab={tab} icons={!prefs.privateBrowsing && !tab.private && canGroup(tab.id) ? icons : {}} />;
  };

  const previewFor = (tab: Tab) => {
    if (prefs.hideTabPreviews || (!prefs.privateBrowsing && !prefs.saveHistory) || tab.private !== prefs.privateBrowsing || isBlank(tab) || !canGroup(tab.id)) return null;
    if (tab.state !== 'live') return <TabThumbnail tabId={tab.id} privateMode={tab.private} address={tab.url} />;
    const document = previewDocuments?.get(tab);
    return document ? <TabThumbnail tabId={tab.id} privateMode={tab.private} documentId={document} /> : null;
  };

  const renderTab = (item: Tab) => (
    <TabPreviewCard
      tab={item}
      icon={renderTabIcon(item)}
      preview={!pageGroup && previewFor(item)}
      compact={columns === 1}
      active={item.id === activeId}
      mainRef={(node) => {
        if (node) rowRefs.current.set(item.id, node);
        else rowRefs.current.delete(item.id);
      }}
      moreRef={(node) => {
        if (node) moreRefs.current.set(item.id, node);
        else moreRefs.current.delete(item.id);
      }}
      onSelect={() => {
        haptic('select');
        onSelect(item.id);
      }}
      onClose={() => {
        haptic('tap');
        onClose(item.id);
      }}
      onMore={() => openTabMenu(item.id, 'more')}
      moreLabel={S.optionsFor(titleOf(item))}
      onLongPress={() => {
        haptic('tap');
        openTabMenu(item.id, 'row');
      }}
      accessibilityActions={canGroup(item.id) ? [{ name: 'longpress', label: G.addToGroup }] : []}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'longpress') openTabMenu(item.id, 'row');
      }}
    />
  );

  const openGroup = (id: string, saved: boolean) => {
    Keyboard.dismiss();
    if (!saved || groups.reopenGroup(id)) setPage(id);
  };

  const renderGroup = (group: TabGroup, tabs: Tab[], saved: boolean) => {
    const active = tabs.some(t => t.id === activeId);
    const compact = columns === 1;
    const name = groupTitle(group, tabs.length);
    const first = tabs.slice(0, 4);
    // Always four squares: a group of two keeps the shape of a group, with room left in it.
    const cells = [[first[0], first[1]], [first[2], first[3]]];
    const mosaic = (
      <View style={[styles.mosaic, compact ? styles.small : styles.stretch]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {cells.map((line, i) => (
          <View key={i} style={styles.pair}>
            {line.map((tab, j) => tab ? (
              <View key={tab.id} style={styles.tile}>
                <View style={compact && styles.tileIcon}>{renderTabIcon(tab) ?? (
                  <Text style={styles.tileTitle} numberOfLines={1}>{compact ? siteInitial(hostOf(tab.url) || titleOf(tab)) : hostOf(tab.url) || titleOf(tab)}</Text>
                )}</View>
                {!saved && !pageGroup && previewFor(tab)}
                {!compact && tab === first[3] && tabs.length > 4 ? (
                  <View style={styles.moreCount}><Text style={styles.count}>+{tabs.length - 4}</Text></View>
                ) : null}
              </View>
            ) : <View key={'empty' + j} style={[styles.tile, styles.tileEmpty]} />)}
          </View>
        ))}
      </View>
    );
    return (
      <View style={[styles.row, compact && styles.compact, active && styles.rowActive]}>
        <PressableScale
          pressableRef={(node: any) => {
            if (node) cardRefs.current.set(group.id, node);
            else cardRefs.current.delete(group.id);
          }}
          onPress={() => {
            Keyboard.dismiss();
            haptic('select');
            openGroup(group.id, saved);
          }}
          accessibilityRole="button"
          accessibilityLabel={saved ? G.reopenLabel(name, tabs.length) : G.cardLabel(group.name, tabs.length, colourName(group))}
          accessibilityState={{ selected: active }}
          style={[styles.rowMain, compact && styles.compactMain]}
        >
          {compact && mosaic}
          <View style={[styles.labels, compact && styles.compactLabels]}>
            <View style={styles.groupLine}>
              <GroupDot group={group} size={8} />
              <Text style={styles.groupName} numberOfLines={1}>{name}</Text>
            </View>
            {compact && <Text style={styles.count}>{G.count(tabs.length)}{library ? ' · ' + (saved ? G.reopen : G.open) : ''}</Text>}
            {library ? <Text style={styles.host} numberOfLines={1}>{hostsOf(tabs)}</Text> : null}
          </View>
          {!compact && mosaic}
        </PressableScale>
        <View style={[styles.controls, compact && styles.compactControls]}>
          <IconButton icon="more" accessibilityLabel={S.optionsFor(name)}
            pressableRef={(node: any) => {
              if (node) groupMoreRefs.current.set(group.id, node);
              else groupMoreRefs.current.delete(group.id);
            }}
            onPress={() => {
              focusGroup.current = group.id;
              setGroupMenu(group.id);
            }}
          />
          {!library && <IconButton
            icon="close"
            accessibilityLabel={G.deleteGroupLabel(group.name)}
            onPress={() => {
              haptic('warn');
              groups.closeGroup(group.id);
            }}
          />}
        </View>
      </View>
    );
  };

  const beginSelection = () => {
    Keyboard.dismiss();
    setMenu(null);
    setSelecting(true);
  };
  if (selecting && (!page || pageGroup)) {
    const scope = pageGroup ? pageTabs : switcherOrder(state);
    return (
      <TabSelection
        state={state} tabs={scope.filter(tab => canGroup(tab.id))} groups={groups}
        renderTabIcon={renderTabIcon} previewFor={previewFor}
        onFinish={(destination) => {
          setSelecting(false);
          if (destination) setPage(destination);
        }}
      />
    );
  }

  return (
    // accessibilityViewIsModal only works on iOS. On Android the browser screen hides everything behind this list with
    // importantForAccessibility, and the list hides its own header and tabs while a group page is open.
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]} accessibilityViewIsModal>
      <View style={[styles.header, covered]} {...underGroup}>
        <IconButton icon="back" accessibilityLabel={search === null ? S.close : S.closeSearch} onPress={search === null ? onDismiss : closeSearch} />
        <View style={styles.center}>
          {search === null ? (
            <SegmentedControl<Section | 'private'>
              variant="underline"
              accessibilityLabel={S.view}
              options={[
                { value: 'tabs', label: S.title, accessibilityLabel: prefs.privateBrowsing ? S.title : bc.itemWithDetails({ title: S.title, details: S.openCount(openCount) }) },
                { value: 'groups', label: S.groups, accessibilityLabel: S.groupCount(groupCount) },
                { value: 'private', label: S.private, accessibilityLabel: prefs.privateBrowsing ? bc.itemWithDetails({ title: S.private, details: S.openCount(openCount) }) : S.private },
              ]}
              value={library ? 'groups' : tabSection}
              onChange={next => {
                if (next === 'groups') setSection('groups');
                else if (next === tabSection) setSection('tabs');
                else onPrivateChange(next === 'private');
              }}
            />
          ) : (
            <TextField
              autoFocus
              leadingIcon="search"
              clearable
              clearLabel={S.clearSearch}
              value={query}
              onChangeText={setSearch}
              placeholder={searchLabel}
              accessibilityLabel={searchLabel}
              autoCorrect={false}
              autoCapitalize="none"
              spellCheck={false}
              autoComplete="off"
              importantForAutofill="no"
              returnKeyType="search"
            />
          )}
        </View>
        {search === null && <IconButton icon="search" accessibilityLabel={searchLabel} pressableRef={searchRef} onPress={() => setSearch('')} />}
        <IconButton icon="more" accessibilityLabel={browserTabs.switcher.menuLabel} pressableRef={menuRef} onPress={() => setMenu('options')} />
      </View>
      <FlatList
        style={covered}
        {...underGroup}
        key={section + columns}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
        keyboardShouldPersistTaps="handled"
        data={results}
        keyExtractor={(e) => (e.kind === 'tab' ? 't-' + e.tab.id : 'g-' + e.group.id)}
        extraData={activeId}
        contentContainerStyle={styles.list}
        ListHeaderComponent={library && !groupCount && closed.length > 0 && !query.trim()
          ? <EmptyBlock icon="grid-3x2" title={S.noGroups} /> : undefined}
        ListEmptyComponent={!library && !openCount
          ? <EmptyBlock icon="browser" title={S.noTabs} primary={{ label: S.newTab, icon: 'plus', onPress: () => newLooseTab() }} />
          : library && !groupCount && !recent.length
          ? <EmptyBlock icon="grid-3x2" title={S.noGroups} primary={{ label: G.newGroup, icon: 'plus', onPress: () => setSheet({ mode: 'create', tabId: null }) }} />
          : <EmptyBlock icon="search" title={S.noResults} primary={{ label: S.clearSearch, onPress: () => setSearch('') }} />}
        renderItem={({ item, index }) => (
          <View style={columns === 1 && item.kind === 'group' ? undefined : { width: grid.cardWidth, height: grid.rowHeight }}>
            {index === open.length && library && <Text style={styles.shelf} accessibilityRole="header">{G.recent}</Text>}
            {item.kind === 'tab' ? renderTab(item.tab) : renderGroup(item.group, item.tabs, index >= open.length)}
          </View>
        )}
      />
      {!pageGroup && search === null && (library ? groupCount > 0 || recent.length > 0 : openCount > 0) && (
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { right: insets.right, bottom: insets.bottom }]}>
          <FloatingActionButton
            accessibilityLabel={library ? G.newGroup : S.newTab}
            onPress={library ? () => setSheet({ mode: 'create', tabId: null }) : newLooseTab}
          />
        </View>
      )}
      <Sheet visible={menu === 'options' || confirming} onClose={() => setMenu(null)} returnFocusRef={menuRef}
        title={confirming ? question : browserTabs.switcher.menuLabel}
        subtitle={confirming ? detail : undefined}
        footer={confirming ? <ButtonPair>
          <Button icon="trash" label={closeLabel} variant="dangerFilled" guardKey={target} fullWidth onPress={() => {
            setMenu(null);
            haptic('warn');
            onCloseAll(section, () => {
              setSection(section);
              setSearch(search);
            });
            setSearch(null);
          }} />
          <Button label={S.cancel} variant="secondary" fullWidth onPress={() => setMenu(null)} />
        </ButtonPair> : undefined}>
        {!confirming ? <>
          <ListRow icon="plus" title={S.newTab} onPress={() => { setMenu(null); newLooseTab(); }} />
          <ListRow icon="grid-3x2" title={G.newGroup} onPress={() => {
            setMenu(null);
            haptic('select');
            openNext(() => setSheet({ mode: 'create', tabId: null }));
          }} />
          {!library && canClose && state.tabs.some(tab => canGroup(tab.id)) && (
            <ListRow icon="select" title={S.selectTabs} onPress={beginSelection} />
          )}
          {canClose && <ListRow icon="trash" title={closeLabel} destructive onPress={() => { haptic('warn'); setMenu({ target }); }} />}
        </> : null}
      </Sheet>
      {menuGroup && <GroupMenu visible group={menuGroup} tabs={savedGroup?.tabs ?? groupTabs(state, menuGroup.id)}
        library={library} recent={!!savedGroup} onOpen={() => openGroup(menuGroup.id, !!savedGroup)}
        returnFocusRef={groupMenuRef} onClose={() => setGroupMenu(null)}
        onRename={() => editFromMenu('name')}
        onChangeColour={() => editFromMenu('colour')}
        onUngroup={() => menuGroup && groups.ungroup(menuGroup.id)}
        onCloseGroup={() => groups.closeGroup(menuGroup.id)}
        onDelete={() => savedGroup ? groups.forgetGroup(menuGroup.id) : groups.deleteGroup(menuGroup.id)} />}
      {pageGroup ? (
        <GroupPage
          group={pageGroup}
          tabs={pageTabs}
          renderTabIcon={renderTabIcon}
          previewFor={previewFor}
          activeId={activeId}
          onBack={back}
          onSelect={onSelect}
          onCloseTab={onClose}
          onNewTab={() => onNewTab(pageGroup.id)}
          onSelectTabs={pageTabs.some(tab => canGroup(tab.id)) ? beginSelection : undefined}
          onUpdateGroup={(meta) => groups.updateGroup(pageGroup.id, meta)}
          editorBackRef={editorBackRef}
          onUngroup={() => groups.ungroup(pageGroup.id)}
          onCloseGroup={() => groups.closeGroup(pageGroup.id)}
          onDelete={() => groups.deleteGroup(pageGroup.id)}
          onTabMenu={openTabMenu}
          onMove={groups.moveInGroup}
          onRemove={removeFromPage}
          onRowNode={onPageRowNode}
          dotRef={dotRef}
          titleRef={titleRef}
        />
      ) : null}
      <TabMenu
        visible={!!menuTab}
        title={menuTab ? titleOf(menuTab) : ''}
        grouped={!!getGroup(state, menuTab?.group)}
        canGroup={!!menuTab && canGroup(menuTab.id)}
        onAddToGroup={() => {
          const id = tabMenu;
          setTabMenu(null);
          openNext(() => setPicker(id));
        }}
        onRemoveFromGroup={() => {
          if (tabMenu) groups.removeFromGroup(tabMenu);
          setTabMenu(null);
        }}
        onOpen={() => {
          if (tabMenu) onSelect(tabMenu);
          setTabMenu(null);
        }}
        onCloseTab={() => {
          if (tabMenu) onClose(tabMenu);
          setTabMenu(null);
        }}
        onMoveUp={menuAt > 0 ? () => moveMenuTab(menuAt - 1) : undefined}
        onMoveDown={menuAt >= 0 && menuAt < pageTabs.length - 1 ? () => moveMenuTab(menuAt + 1) : undefined}
        onClose={() => setTabMenu(null)}
        returnFocusRef={tabRowRef}
      />
      <GroupPicker
        visible={!!pickerTab}
        returnFocusRef={tabRowRef}
        tabTitle={pickerTab ? titleOf(pickerTab) : ''}
        groups={pickerTab ? pickerGroups(state, pickerTab.id).map((group) => ({ group, count: groupTabs(state, group.id).length })) : []}
        currentId={pickerTab?.group ?? null}
        onPick={(groupId) => {
          if (picker) groups.addToGroup(picker, groupId);
          setPicker(null);
        }}
        onNewGroup={() => {
          const id = picker;
          setPicker(null);
          openNext(() => setSheet({ mode: 'create', tabId: id }));
        }}
        onClose={() => setPicker(null)}
      />
      <GroupSheet
        visible={sheet !== null && (sheet.mode === 'create' || !!editGroup)}
        mode={sheet?.mode === 'edit' ? 'edit' : 'create'}
        initial={sheetInitial}
        focus={sheet?.mode === 'edit' ? sheet.focus : undefined}
        onSubmit={submitSheet}
        onClose={() => setSheet(null)}
        returnFocusRef={sheet?.mode !== 'edit' ? undefined : !pageGroup ? groupMenuRef : sheet.focus === 'colour' ? dotRef : titleRef}
      />
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: { ...StyleSheet.absoluteFill, backgroundColor: c.bg, zIndex: 10 },
    covered: { display: 'none' },
    header: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
    center: { flex: 1 },
    shelf: { ...type.bodyStrong, color: c.textMuted, paddingVertical: spacing.sm },
    list: { padding: spacing.md, paddingBottom: 56 + spacing.lg * 2, gap: spacing.sm },
    gridRow: { gap: spacing.sm },
    row: { flex: 1, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.md },
    compact: { flexDirection: 'row', alignItems: 'center', flex: 0, flexGrow: 1 },
    rowActive: { borderWidth: 2, borderColor: c.accent },
    rowMain: { flex: 1 },
    compactMain: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', minHeight: touch.min, gap: spacing.md, padding: spacing.md },
    controls: { position: 'absolute', end: 0, top: 0, flexDirection: 'row' },
    compactControls: { position: 'relative' },
    mosaic: { minHeight: 0, overflow: 'hidden', gap: spacing.xs },
    stretch: { flex: 1, paddingHorizontal: spacing.xs, paddingBottom: spacing.xs },
    small: { width: 80, height: 80, padding: spacing.xs, borderRadius: radius.md, backgroundColor: c.surfaceRaised },
    pair: { flex: 1, minHeight: 0, flexDirection: 'row', gap: spacing.xs },
    moreCount: { position: 'absolute', end: 0, bottom: 0, backgroundColor: c.surface, padding: spacing.xs, borderRadius: radius.sm },
    tile: { flex: 1, minHeight: 0, backgroundColor: c.bg, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    tileEmpty: { opacity: 0.5 },
    tileIcon: { transform: [{ scale: 0.6 }] },
    tileTitle: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    labels: { height: touch.min, paddingStart: spacing.xs, paddingEnd: touch.min * 2, justifyContent: 'center' },
    compactLabels: { flex: 1, height: 'auto', gap: spacing.xs, paddingStart: 0, paddingEnd: 0 },
    host: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    groupLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: touch.min / 2 },
    groupName: { ...type.bodyStrong, fontSize: type.size.sm, color: c.text, flexShrink: 1 },
    count: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
  });
