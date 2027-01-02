import React, { useCallback, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, FlatList, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../context/ThemeContext';
import { useEngineActions } from '../context/EngineContext';
import { ThemeColors, radius, spacing, touch, type } from '../constants/theme';
import { browserCopy as bc } from '../constants/browserCopy.ts';
import { haptic } from '../constants/haptics';
import { bookmarkCopy } from '../constants/bookmarkCopy';
import { PixelIcon } from '../components/PixelIcon';
import { Button, EmptyBlock, IconButton, ListRow, PressableScale, Screen, SelectionRow, Sheet, TextField } from '../components/ui';
import { noticeObstaclesChanged, useNoticeObstacle } from '../components/ui/noticeObstacles';
import { BookmarkSheet } from '../components/browser/BookmarkSheet';
import { FolderNameSheet } from '../components/browser/FolderNameSheet';
import { FolderPicker } from '../components/browser/FolderPicker';
import { SiteIcon } from '../components/browser/SiteIcon';
import { afterSheetCloses } from '../components/browser/FloatingSheet';
import { BOOKMARK_UNDO_MS, removeWithUndo } from '../components/browser/bookmarkActions';
import {
  deleteFolder,
  type BookmarkSearch,
  filterBookmarks,
  folderCounts,
  folderLookup,
  moveBookmark,
  moveToFolder,
  removeBookmarks,
  restoreBookmarks,
  restoreFolder,
  useBookmarks,
  useFolders,
  type Bookmark,
} from '../utils/browser/bookmarks';
import { openBrowser } from '../utils/browser/openBrowser';
import { useSiteIcons } from '../utils/browser/siteIcons';
import { useBrowserPrefs } from '../utils/prefs/browser';
import { exportBookmarksToFile, importBookmarksFromFile } from '../utils/browser/bookmarkTransfer';

/** The bar at the bottom. The app's notice, Undo above all, sits above it. */
function BottomBar({ style, children }: { style: ViewStyle | ViewStyle[]; children: ReactNode }) {
  const bar = useRef<ComponentRef<typeof View>>(null);
  useNoticeObstacle(bar, (y, h) => ({ top: y, bottom: y + h }), '');
  return <View ref={bar} collapsable={false} onLayout={noticeObstaclesChanged} style={style}>{children}</View>;
}

type Row = { folder: string; count: number; bookmark?: undefined } | { bookmark: Bookmark; folder?: undefined };

/**
 * Folders, then the bookmarks outside them; inside a folder, its bookmarks; with a search, every match in every folder.
 * States: Empty (nothing saved), List, Selecting, NoResults, EmptyFolder. Back leaves selection, then the folder, then
 * the screen.
 */
export default function BrowserBookmarksScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const params = useLocalSearchParams<{ folder?: string }>();
  const { showNotice } = useEngineActions();
  const bookmarks = useBookmarks();
  const folders = useFolders();
  const [prefs] = useBrowserPrefs();
  const icons = useSiteIcons(null, prefs.showSiteIcons);
  const [text, setText] = useState('');
  const [openName, setOpenName] = useState(params.folder ?? '');
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [menuFor, setMenuFor] = useState<Bookmark | null>(null);
  const [folderMenu, setFolderMenu] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<Bookmark | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [moving, setMoving] = useState(false);

  // A folder deleted meanwhile leaves the screen at the top level.
  const lookup = useMemo(() => folderLookup(folders), [folders]);
  const current = lookup(openName);
  const searching = text.trim() !== '';
  const selected = useMemo(() => bookmarks.filter((b) => picked.has(b.id)), [bookmarks, picked]);
  const selecting = selected.length > 0;
  const search = useMemo<BookmarkSearch>(() => ({}), [searching, bookmarks]);
  const shown = useMemo(
    () => (searching ? filterBookmarks(bookmarks, text, Infinity, search) : bookmarks.filter((b) => lookup(b.folder) === current)),
    [bookmarks, lookup, current, searching, text, search],
  );
  const top = useMemo<Row[]>(() => {
    if (searching || current) return [];
    const counts = folderCounts(bookmarks, folders);
    return folders.map((f) => ({ folder: f, count: counts.get(f) ?? 0 }));
  }, [bookmarks, folders, current, searching]);
  const rows = useMemo<Row[]>(() => [...top, ...shown.map((bookmark) => ({ bookmark }))], [top, shown]);
  const nothingSaved = bookmarks.length === 0 && folders.length === 0;
  /** The bar with New folder. The menu offers it wherever the bar doesn't. */
  const folderBar = !selecting && !nothingSaved && !current && !searching;

  const M = bookmarkCopy.menu;
  const T = bookmarkCopy.transfer;
  const F = bookmarkCopy.folders;
  const S = bookmarkCopy.select;
  // The system picker opens over this screen, so the sheet is closed first.
  const runAfterClose = (run: () => void) => {
    setOptionsOpen(false);
    afterSheetCloses(run);
  };

  const clearSelection = () => setPicked(new Set());
  /** True when Back was used up inside the screen. */
  const stepBack = useCallback(() => {
    if (selecting) {
      setPicked(new Set());
      return true;
    }
    if (current) {
      setOpenName('');
      return true;
    }
    return false;
  }, [selecting, current]);
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', stepBack);
      return () => sub.remove();
    }, [stepBack]),
  );

  // A page opens in the browser (a new tab unless the current one is blank), then this screen is left.
  const open = useCallback(
    (url: string, newTab?: boolean) => {
      haptic('tap');
      openBrowser(router, newTab ? { url, newTab: true } : { url }, 'dismissTo');
    },
    [router],
  );
  const openMenu = (b: Bookmark) => {
    haptic('select');
    setMenuFor(b);
  };
  const select = (id: string, on: boolean) =>
    setPicked((now) => {
      const next = new Set(now);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const move = (folder: string) => {
    const ids = selected.map((b) => b.id);
    setMoving(false);
    moveToFolder(ids, folder);
    clearSelection();
    haptic('done');
    showNotice({ message: S.moved(ids.length, folder) }, 3000);
  };
  const removeSelected = () => {
    const removed = removeBookmarks(selected.map((b) => b.id));
    clearSelection();
    showNotice(
      { message: S.removed(removed.length), actionLabel: bookmarkCopy.notices.undo, onAction: () => restoreBookmarks(removed) },
      BOOKMARK_UNDO_MS,
    );
  };
  const removeFolder = (name: string) => {
    const removed = deleteFolder(name);
    if (removed) showNotice({ message: F.deleted(removed.name), actionLabel: bookmarkCopy.notices.undo, onAction: () => restoreFolder(removed) }, BOOKMARK_UNDO_MS);
  };

  // The folder every selected bookmark is in, or null when they differ.
  const homes = new Set(selected.map((b) => lookup(b.folder)));
  const selectedFolder = homes.size === 1 ? [...homes][0] : null;

  const meta = (b: Bookmark) => {
    const folder = searching ? lookup(b.folder) : '';
    return folder ? `${b.host} · ${folder}` : b.host;
  };

  const renderRow = ({ item }: { item: Row }) => {
    if (item.folder !== undefined) {
      const name = item.folder;
      return (
        <View style={styles.row}>
          <PressableScale
            onPress={() => {
              haptic('select');
              setOpenName(name);
            }}
            disabled={selecting}
            accessibilityRole="button"
            accessibilityLabel={F.rowLabel(name, item.count)}
            containerStyle={styles.rowOuter}
            style={styles.rowMain}
          >
            <View style={styles.folderBox}>
              <PixelIcon name="folder" size={24} color={colors.accentText} />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.title} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {F.pages(item.count)}
              </Text>
            </View>
          </PressableScale>
          {selecting ? null : <IconButton icon="more" accessibilityLabel={F.moreLabel(name)} onPress={() => setFolderMenu(name)} />}
        </View>
      );
    }
    const b = item.bookmark;
    const siteIcon = prefs.showSiteIcons ? <SiteIcon host={b.host} uri={icons[b.host]} /> : null;
    if (selecting) {
      return (
        <SelectionRow
          checked={picked.has(b.id)}
          onChange={(on) => select(b.id, on)}
          title={b.title}
          subtitle={meta(b)}
          titleLines={1}
          subtitleLines={1}
          subtitleMono
          checkboxPosition="trailing"
          leading={siteIcon}
        />
      );
    }
    return (
      <View style={styles.row}>
        <PressableScale
          onPress={() => open(b.url)}
          onLongPress={() => {
            haptic('select');
            select(b.id, true);
          }}
          accessibilityRole="button"
          accessibilityLabel={bc.itemWithDetails({ title: b.title, details: meta(b) })}
          accessibilityHint={S.hint}
          containerStyle={styles.rowOuter}
          style={styles.rowMain}
        >
          {siteIcon}
          <View style={styles.rowText}>
            <Text style={styles.title} numberOfLines={1}>
              {b.title}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {meta(b)}
            </Text>
          </View>
        </PressableScale>
        <IconButton icon="more" accessibilityLabel={bookmarkCopy.moreLabel(b.title)} onPress={() => openMenu(b)} />
      </View>
    );
  };

  const body = () => {
    if (nothingSaved) {
      return (
        <EmptyBlock
          icon="bookmark"
          title={bookmarkCopy.empty.title}
          body={bookmarkCopy.empty.body}
          primary={{ label: T.importRow, icon: 'download', onPress: () => void importBookmarksFromFile(showNotice) }}
        />
      );
    }
    if (rows.length === 0) {
      return searching ? (
        <EmptyBlock icon="search" title={bookmarkCopy.noResults.title} body={bookmarkCopy.noResults.body} />
      ) : (
        <EmptyBlock icon="folder" title={F.empty.title} body={F.empty.body} />
      );
    }
    return (
      <FlatList
        data={rows}
        extraData={[picked, icons, prefs.showSiteIcons]}
        keyExtractor={(r) => (r.folder !== undefined ? `folder:${r.folder}` : r.bookmark.id)}
        keyboardShouldPersistTaps="handled"
        renderItem={renderRow}
      />
    );
  };

  return (
    <Screen
      title={selecting ? S.count(selected.length) : current || bookmarkCopy.screenTitle}
      onBack={() => {
        if (!stepBack()) router.canGoBack() ? router.back() : router.replace('/');
      }}
      edges={['top', 'left', 'right', 'bottom']}
      actions={selecting ? undefined : <IconButton icon="more" accessibilityLabel={bookmarkCopy.menuButtonLabel} onPress={() => setOptionsOpen(true)} />}
    >
      {bookmarks.length > 0 ? (
        <View style={styles.search}>
          <TextField
            leadingIcon="search"
            clearable
            clearLabel={bc.filter.clearSearch}
            value={text}
            onChangeText={setText}
            placeholder={bookmarkCopy.searchPlaceholder}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="search"
            accessibilityLabel={bookmarkCopy.searchLabel}
          />
        </View>
      ) : null}
      <View style={styles.fill}>{body()}</View>
      {selecting ? (
        <BottomBar style={styles.footer}>
          {/* A toolbar with no main action, so not a ButtonPair. Remove stays out of the Cancel place; it has Undo. */}
          <View style={styles.selectionBar}>
            <View style={styles.selectionCell}>
              <Button label={S.moveTo} variant="secondary" fullWidth onPress={() => setMoving(true)} />
            </View>
            <View style={styles.selectionCell}>
              <Button label={S.remove} variant="danger" fullWidth onPress={removeSelected} />
            </View>
          </View>
        </BottomBar>
      ) : folderBar ? (
        <BottomBar style={[styles.footer, styles.footerEnd]}>
          <Button label={F.newFolder} icon="folder" variant="secondary" onPress={() => setNaming('')} />
        </BottomBar>
      ) : null}

      <Sheet visible={optionsOpen} onClose={() => setOptionsOpen(false)} title={bookmarkCopy.screenTitle}>
        {folderBar ? null : (
          <ListRow
            icon="folder"
            title={F.newFolder}
            onPress={() => {
              setOpenName('');
              runAfterClose(() => setNaming(''));
            }}
          />
        )}
        <ListRow icon="download" title={T.importRow} subtitle={T.importSubtitle} onPress={() => runAfterClose(() => void importBookmarksFromFile(showNotice))} />
        {bookmarks.length > 0 ? (
          <ListRow icon="upload" title={T.exportRow} subtitle={T.exportSubtitle} onPress={() => runAfterClose(() => void exportBookmarksToFile(showNotice))} />
        ) : null}
      </Sheet>

      <Sheet visible={menuFor != null} onClose={() => setMenuFor(null)} title={menuFor?.title ?? bookmarkCopy.screenTitle} subtitle={menuFor?.host}>
        <ListRow
          icon="plus"
          title={M.openNewTab}
          onPress={() => {
            const b = menuFor;
            setMenuFor(null);
            if (b) open(b.url, true);
          }}
        />
        {menuFor && shown[0]?.id !== menuFor.id ? (
          <ListRow
            icon="arrow-up"
            title={M.moveToTop}
            onPress={() => {
              const b = menuFor;
              setMenuFor(null);
              if (b) moveBookmark(b.id, 0);
            }}
          />
        ) : null}
        <ListRow
          icon="pencil"
          title={M.rename}
          onPress={() => {
            const b = menuFor;
            setMenuFor(null);
            if (b) afterSheetCloses(() => setRenaming(b));
          }}
        />
        <ListRow
          icon="check"
          title={S.row}
          onPress={() => {
            const b = menuFor;
            setMenuFor(null);
            if (b) select(b.id, true);
          }}
        />
        <ListRow
          icon="trash"
          title={M.remove}
          destructive
          onPress={() => {
            const b = menuFor;
            setMenuFor(null);
            if (b) removeWithUndo(b.id, showNotice);
          }}
        />
      </Sheet>

      <Sheet visible={folderMenu !== null} onClose={() => setFolderMenu(null)} title={folderMenu ?? bookmarkCopy.screenTitle}>
        <ListRow
          icon="pencil"
          title={F.rename}
          onPress={() => {
            const name = folderMenu;
            setFolderMenu(null);
            if (name) afterSheetCloses(() => setNaming(name));
          }}
        />
        <ListRow
          icon="trash"
          title={F.remove}
          subtitle={F.removeSubtitle}
          destructive
          onPress={() => {
            const name = folderMenu;
            setFolderMenu(null);
            if (name) removeFolder(name);
          }}
        />
      </Sheet>

      <Sheet visible={moving} onClose={() => setMoving(false)} title={S.moveTitle}>
        <FolderPicker selected={selectedFolder} onPick={move} />
      </Sheet>
      <FolderNameSheet folder={naming} onClose={() => setNaming(null)} />
      <BookmarkSheet visible={renaming != null} onClose={() => setRenaming(null)} url={renaming?.url ?? ''} title={renaming?.title ?? ''} />
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    search: { marginHorizontal: spacing.lg, marginBottom: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.lg, paddingRight: spacing.xs },
    rowOuter: { flex: 1, minWidth: 0 },
    rowMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
    rowText: { flex: 1, minWidth: 0 },
    folderBox: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
    title: { ...type.body, fontSize: type.size.md, color: c.text },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    selectionBar: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    selectionCell: { flex: 1, minWidth: 120 },
    footer: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: c.border },
    footerEnd: { alignItems: 'flex-end' },
  });
