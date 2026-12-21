package com.maglev.engine.ui.screens.browser.bookmarks

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.browser.BookmarkRow
import com.maglev.engine.browser.bookmarksFileName
import com.maglev.engine.browser.filterBookmarks
import com.maglev.engine.browser.findBookmark
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.BookmarksStore
import com.maglev.engine.ui.data.TabPrefs
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay

/**
 * The system file pickers and the page hand-off, as the screen needs them. The Android
 * implementation is rememberBookmarkFiles() (BookmarksFileHost.kt); a test stubs it.
 */
internal interface BookmarkFiles {
    /** Pick a bookmarks file and read it. The answer comes once, on the main thread. */
    fun pick(onResult: (BookmarkFileRead) -> Unit)

    /** Save [html] as [fileName] where the person picks. [count] is the rows it holds, for the notice. */
    fun save(html: String, fileName: String, count: Int, onResult: (BookmarkFileWrite) -> Unit)
}

/**
 * Bookmarks (US10), the full list with search: app/browser-bookmarks.tsx. The rows come from the
 * one [BookmarksStore] (the same `maglev.browser.bookmarks.v1` payload the React Native store
 * writes); this screen keeps no list of its own.
 *
 * States: Empty (nothing saved, with Import), NoResults (the search matched nothing) and the
 * list. The header's menu holds Import and Export; a row's menu holds open in a new tab, move to
 * top, rename and remove (with Undo); a long press opens the same menu.
 */
@Composable
internal fun BookmarksScreen(
    navigation: ComposeNavigation,
    store: BookmarksStore,
    tabPrefs: TabPrefs,
    files: BookmarkFiles,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val bookmarks by store.bookmarks.collectAsState()

    var text by remember { mutableStateOf("") }
    var optionsOpen by remember { mutableStateOf(false) }
    var menuFor by remember { mutableStateOf<BookmarkRow?>(null) }
    var renaming by remember { mutableStateOf<BookmarkRow?>(null) }
    var notice by remember { mutableStateOf<BookmarksNotice?>(null) }
    var openCounter by remember { mutableIntStateOf(0) }

    val shown = remember(bookmarks, text) { filterBookmarks(bookmarks, text) }
    val state = bookmarksState(bookmarks, shown)

    // One notice at a time, gone after its own time (5 s with Undo, 3 s for an add).
    LaunchedEffect(notice) {
        val current = notice ?: return@LaunchedEffect
        delay(current.durationMs)
        if (notice == current) notice = null
    }

    fun openPage(url: String, newTab: Boolean) {
        openCounter++
        val token = "${System.currentTimeMillis().toString(36)}-$openCounter"
        when (val target = openPageTarget(url, newTab, browseTabShown(tabPrefs), token)) {
            is OpenPageTarget.Browse ->
                if (navigation.open("/browse")) navigation.setParams(target.params)
            is OpenPageTarget.Browser -> navigation.dismissTo(Href.Named("/browser", target.params))
        }
    }

    fun readFile() {
        files.pick { read ->
            when (read) {
                BookmarkFileRead.Cancelled -> Unit
                is BookmarkFileRead.Failed -> notice = bookmarkReadFailureNotice(read.reason)
                is BookmarkFileRead.Text ->
                    when (val step = importStep(read.html)) {
                        is ImportStep.Notice -> notice = step.notice
                        is ImportStep.Merge -> {
                            val outcome = store.importLinks(step.links)
                            notice = importDoneNotice(outcome.merge, outcome.addedIds, step.truncated)
                        }
                    }
            }
        }
    }

    fun writeFile() {
        val html = store.html()
        val count = bookmarks.size
        files.save(html, bookmarksFileName(System.currentTimeMillis()), count) { write ->
            bookmarkWriteNotice(write)?.let { notice = it }
        }
    }

    fun runAction(action: NoticeAction) {
        notice = null
        when (action) {
            is NoticeAction.UndoRemove -> store.restore(action.bookmark, action.index)
            is NoticeAction.UndoImport -> notice = undoImportNotice(store.undoImport(action.ids))
            NoticeAction.RetryImport -> readFile()
            NoticeAction.RetryExport -> writeFile()
        }
    }

    fun openMenu(b: BookmarkRow) {
        menuFor = b
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)),
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(
                icon = "back",
                accessibilityLabel = BookmarksCopy.goBack,
                onPress = { if (navigation.canGoBack()) navigation.back() else navigation.replace(Href.Path("/")) },
            )
            KitText(
                BookmarksCopy.screenTitle,
                type.heading,
                colors.text,
                Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
                MaglevTypeSize.xl,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            IconButton(
                icon = "more",
                accessibilityLabel = BookmarksCopy.menuButtonLabel,
                onPress = { optionsOpen = true },
            )
        }

        if (showBookmarkSearch(bookmarks)) {
            Box(Modifier.padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.sm)) {
                TextField(
                    value = text,
                    onValueChange = { text = it },
                    leadingIcon = "search",
                    clearable = true,
                    clearLabel = BookmarksCopy.clearSearch,
                    placeholder = BookmarksCopy.searchPlaceholder,
                    accessibilityLabel = BookmarksCopy.searchLabel,
                    keyboardOptions =
                        KeyboardOptions(
                            capitalization = KeyboardCapitalization.None,
                            autoCorrectEnabled = false,
                            imeAction = ImeAction.Search,
                        ),
                    testID = "bookmark-search",
                )
            }
        }

        Box(Modifier.weight(1f)) {
            when (val s = state) {
                BookmarksState.Empty ->
                    EmptyBlock(
                        icon = "bookmark",
                        title = BookmarksCopy.emptyTitle,
                        body = BookmarksCopy.emptyBody,
                        primary = EmptyBlockAction(BookmarksCopy.importRow, onPress = { readFile() }, icon = "download"),
                    )
                BookmarksState.NoResults ->
                    EmptyBlock(
                        icon = "search",
                        title = BookmarksCopy.noResultsTitle,
                        body = BookmarksCopy.noResultsBody,
                    )
                is BookmarksState.Rows ->
                    LazyColumn(Modifier.fillMaxSize()) {
                        items(s.rows, key = { it.id }) { b ->
                            BookmarkListRow(
                                bookmark = b,
                                onOpen = { openPage(b.url, newTab = false) },
                                onMenu = { openMenu(b) },
                            )
                        }
                    }
            }
            notice?.let { n ->
                NoticeBar(
                    notice = n,
                    onAction = { a -> runAction(a) },
                    modifier = Modifier.align(Alignment.BottomCenter).padding(MaglevSpacing.lg),
                )
            }
        }
    }

    // The header menu: Import always, Export once there is something to export.
    Sheet(visible = optionsOpen, onClose = { optionsOpen = false }, title = BookmarksCopy.screenTitle) {
        ListRow(
            icon = "download",
            title = BookmarksCopy.importRow,
            subtitle = BookmarksCopy.importSubtitle,
            onPress = {
                optionsOpen = false
                readFile()
            },
        )
        if (showBookmarkExport(bookmarks)) {
            ListRow(
                icon = "upload",
                title = BookmarksCopy.exportRow,
                subtitle = BookmarksCopy.exportSubtitle,
                onPress = {
                    optionsOpen = false
                    writeFile()
                },
            )
        }
    }

    // A row's menu, from a long press or the more button.
    val menu = menuFor
    Sheet(visible = menu != null, onClose = { menuFor = null }, title = menu?.title ?: BookmarksCopy.screenTitle, subtitle = menu?.host) {
        if (menu != null) {
            ListRow(
                icon = "plus",
                title = BookmarksCopy.openNewTab,
                onPress = {
                    menuFor = null
                    openPage(menu.url, newTab = true)
                },
            )
            if (showMoveToTop(bookmarks, menu)) {
                ListRow(
                    icon = "arrow-up",
                    title = BookmarksCopy.moveToTop,
                    onPress = {
                        menuFor = null
                        store.move(menu.id, 0)
                    },
                )
            }
            ListRow(
                icon = "pencil",
                title = BookmarksCopy.rename,
                onPress = {
                    menuFor = null
                    renaming = menu
                },
            )
            ListRow(
                icon = "trash",
                title = BookmarksCopy.remove,
                destructive = true,
                onPress = {
                    menuFor = null
                    store.remove(menu.id)?.let { r -> notice = removeNotice(r.bookmark, r.index) }
                },
            )
        }
    }

    // Add or edit one bookmark. The address can't change: a different address is a different bookmark.
    val editing = renaming
    BookmarkSheet(
        visible = editing != null,
        url = editing?.url ?: "",
        title = editing?.title ?: "",
        existing = editing?.let { findBookmark(bookmarks, it.url) },
        onClose = { renaming = null },
        onSave = { name ->
            val existing = editing?.let { findBookmark(bookmarks, it.url) }
            if (existing != null) {
                store.rename(existing.id, name)
            } else if (editing != null) {
                notice = addNotice(store.add(editing.url, name).reason)
            }
            renaming = null
        },
        onRemove = {
            val b = editing
            if (b != null) store.remove(b.id)?.let { r -> notice = removeNotice(r.bookmark, r.index) }
            renaming = null
        },
    )
}

/** One bookmark: the page (tap opens, long press opens the menu) and its own more button. */
@Composable
private fun BookmarkListRow(bookmark: BookmarkRow, onOpen: () -> Unit, onMenu: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().padding(start = MaglevSpacing.lg, end = MaglevSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PressableScale(
            onPress = onOpen,
            onLongPress = onMenu,
            haptic = MaglevHaptic.Tap,
            modifier =
                Modifier
                    .weight(1f)
                    .heightIn(min = 56.dp)
                    .semantics {
                        // The RN Pressable is one element with this label and hint; its text is not read twice.
                        // Compose 1.7 has no hint property, so the hint rides with the label (the kit's rule too).
                        contentDescription = "${bookmarkRowLabel(bookmark)}. ${BookmarksCopy.tileHint}"
                    },
        ) {
            Column(Modifier.fillMaxWidth().a11yHidden()) {
                KitText(
                    bookmark.title,
                    type.body,
                    colors.text,
                    fontSize = MaglevTypeSize.md,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                KitText(
                    bookmark.host,
                    type.mono,
                    colors.textMuted,
                    fontSize = MaglevTypeSize.sm,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        IconButton(
            icon = "more",
            accessibilityLabel = BookmarksCopy.moreLabel(bookmark.title),
            onPress = onMenu,
        )
    }
}

/**
 * The one notice line at the bottom of the screen, with its action (Undo, Pick another file).
 * The React Native app has one notice host above every screen; the Compose host has none yet, so
 * this screen draws its own while it is open. Same copy, same timeout, same action.
 */
@Composable
private fun NoticeBar(notice: BookmarksNotice, onAction: (NoticeAction) -> Unit, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = MaglevTouch.min)
            .background(colors.surfaceRaised, shape)
            .padding(horizontal = MaglevSpacing.md, vertical = MaglevSpacing.sm)
            .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(notice.message, type.body, colors.text, Modifier.weight(1f), MaglevTypeSize.md)
        val action = notice.action
        val label = notice.actionLabel
        if (action != null && label != null) {
            PressableScale(
                onPress = { onAction(action) },
                shape = shape,
                modifier = Modifier.heightIn(min = MaglevTouch.min),
            ) {
                KitText(label, type.bodyStrong, colors.accentText, fontSize = MaglevTypeSize.md)
            }
        }
    }
}
