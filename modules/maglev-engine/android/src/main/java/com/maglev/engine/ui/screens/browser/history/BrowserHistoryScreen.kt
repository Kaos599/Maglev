package com.maglev.engine.ui.screens.browser.history

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.HISTORY_NOTICE_MS
import com.maglev.engine.ui.data.HISTORY_PAGE_SIZE
import com.maglev.engine.ui.data.HISTORY_SEARCH_DEBOUNCE_MS
import com.maglev.engine.ui.data.HISTORY_UNDO_MS
import com.maglev.engine.ui.data.HistoryEntry
import com.maglev.engine.ui.data.HistoryStore
import com.maglev.engine.ui.data.HistoryWindow
import com.maglev.engine.ui.data.TabId
import com.maglev.engine.ui.data.TabPrefsStore
import com.maglev.engine.ui.data.historyAppend
import com.maglev.engine.ui.data.historyFromWindow
import com.maglev.engine.ui.data.historyHasMore
import com.maglev.engine.ui.data.visibleTabs
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.Notice
import com.maglev.engine.ui.kit.NoticeHost
import com.maglev.engine.ui.kit.NoticeHostState
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.theme.LocalHapticsEnabled
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.TimeZone

/** What the body shows: Loading, then Ready (empty or a list) or Failed (app/browser-history.tsx Status). */
internal enum class HistoryStatus { LOADING, READY, FAILED }

/** The window one page load was made for: a later page may only extend that list. */
internal data class PagedWindow(val sequence: Int, val window: HistoryWindow)

private val PAGE = HISTORY_PAGE_SIZE
private val UNDO_MS = HISTORY_UNDO_MS
private val NOTICE_MS = HISTORY_NOTICE_MS

/**
 * Browser History (app/browser-history.tsx): search, time-range chips, the pages grouped by
 * day with collapsible headers, paging, a row menu (Remove, Remove all from host), Clear
 * history and Undo after a removal.
 *
 * The rows are the one history database through [HistoryStore]; the screen never keeps a
 * second copy. Copy and the pure decisions are in HistoryCopy.kt and HistoryLogic.kt.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun BrowserHistoryScreen(
    navigation: ComposeNavigation,
    history: HistoryStore,
    tabPrefs: TabPrefsStore?,
    assistantEnabled: Boolean = false,
) {
    val colors = MaglevTheme.colors
    val scope = rememberCoroutineScope()
    val notices = remember { NoticeHostState() }
    val haptics = LocalHapticFeedback.current
    val hapticsEnabled = LocalHapticsEnabled.current
    fun buzz(feedback: HapticFeedbackType) {
        if (hapticsEnabled) haptics.performHapticFeedback(feedback)
    }

    val version by history.version.collectAsState()

    var status by remember { mutableStateOf(HistoryStatus.LOADING) }
    var rows by remember { mutableStateOf<List<HistoryEntry>>(emptyList()) }
    var more by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var menuFor by remember { mutableStateOf<HistoryEntry?>(null) }
    var clearOpen by remember { mutableStateOf(false) }
    var range by remember { mutableStateOf<RangeId?>(null) }
    var collapsed by remember { mutableStateOf<Set<Long>>(emptySet()) }
    var attempt by remember { mutableIntStateOf(0) }
    var openCounter by remember { mutableIntStateOf(0) }

    // The sequence of the current load, and the window it was made for: a page request can only
    // extend the list that loaded it, never one from another chip or search.
    var sequence by remember { mutableIntStateOf(0) }
    var paged by remember { mutableStateOf<PagedWindow?>(null) }
    var first by remember { mutableStateOf(true) }
    var prevQuery by remember { mutableStateOf("") }
    var prevRange by remember { mutableStateOf<RangeId?>(null) }

    val listState = rememberLazyListState()

    // Search: the list follows the text after a short pause.
    LaunchedEffect(text) {
        delay(HISTORY_SEARCH_DEBOUNCE_MS)
        query = text.trim()
    }

    // Loading and the list. Runs again for a new search, a store write (a removal, Undo, a
    // clear) and Retry. init is idempotent; a cold start stays on Loading while it prunes.
    LaunchedEffect(query, range, version, attempt) {
        val mine = ++sequence
        // A new search or a first load asks for one page; a store write keeps what is listed.
        val fresh = first || prevQuery != query || prevRange != range
        prevQuery = query
        prevRange = range
        val window = rangeBounds(range, System.currentTimeMillis())
        paged = null
        val keep = if (fresh) PAGE else maxOf(PAGE, rows.size)
        if (first) status = HistoryStatus.LOADING
        try {
            val page =
                withContext(Dispatchers.IO) {
                    history.init()
                    history.list(query.ifEmpty { null }, keep, window.to)
                }
            if (mine != sequence) return@LaunchedEffect
            first = false
            paged = PagedWindow(mine, window)
            rows = historyFromWindow(page, window)
            more = historyHasMore(page.size, keep, window, page.lastOrNull())
            status = HistoryStatus.READY
        } catch (c: java.util.concurrent.CancellationException) {
            throw c
        } catch (_: Throwable) {
            if (mine != sequence) return@LaunchedEffect
            first = true
            status = HistoryStatus.FAILED
        }
    }

    // Paging: when the end of the list shows, the next page is asked for once.
    LaunchedEffect(listState, more, loadingMore, status, paged, query, rows.size) {
        if (status != HistoryStatus.READY) return@LaunchedEffect
        snapshotFlow { listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1 }
            .distinctUntilChanged()
            .collect { last ->
                val window = paged ?: return@collect
                val total = listState.layoutInfo.totalItemsCount
                if (!more || loadingMore || total == 0 || last < total - 3) return@collect
                val lastRow = rows.lastOrNull() ?: return@collect
                loadingMore = true
                try {
                    val page = withContext(Dispatchers.IO) { history.listAfter(query.ifEmpty { null }, PAGE, lastRow) }
                    if (paged != window) return@collect
                    val next = historyAppend(rows, page, window.window)
                    val grew = next.size > rows.size
                    rows = next
                    // RN asked again on the next scroll; stopping when nothing new arrived is
                    // the same end, without a loop on rows the window already has.
                    more = grew && historyHasMore(page.size, PAGE, window.window, page.lastOrNull())
                } catch (_: Throwable) {
                    more = false
                } finally {
                    loadingMore = false
                }
            }
    }

    fun offerUndo(message: String, removed: List<HistoryEntry>) {
        if (removed.isEmpty()) return
        notices.show(
            Notice(
                message = message,
                actionLabel = "Undo",
                onAction = {
                    scope.launch {
                        try {
                            withContext(Dispatchers.IO) { history.restorePages(removed) }
                        } catch (_: Throwable) {
                            notices.show(Notice(HistoryCopy.restoreFailed, durationMs = NOTICE_MS))
                        }
                    }
                },
                durationMs = UNDO_MS,
            ),
        )
    }

    fun removeOne(entry: HistoryEntry) {
        menuFor = null
        scope.launch {
            try {
                val removed = withContext(Dispatchers.IO) { history.removePages(listOf(entry.url)) }
                buzz(HapticFeedbackType.LongPress)
                offerUndo(HistoryCopy.removed, removed)
            } catch (_: Throwable) {
                buzz(HapticFeedbackType.LongPress)
                notices.show(Notice(HistoryCopy.removeFailed, durationMs = NOTICE_MS))
            }
        }
    }

    fun removeAllFrom(entry: HistoryEntry) {
        menuFor = null
        scope.launch {
            try {
                val removed = withContext(Dispatchers.IO) { history.removeHost(entry.host) }
                buzz(HapticFeedbackType.LongPress)
                offerUndo(HistoryCopy.hostRemoved(removed.size, entry.host), removed)
            } catch (_: Throwable) {
                buzz(HapticFeedbackType.LongPress)
                notices.show(Notice(HistoryCopy.removeFailed, durationMs = NOTICE_MS))
            }
        }
    }

    // The browser opens on its tab when that tab shows, else on the browser route (openBrowser.ts).
    fun openPage(url: String) {
        val prefs = tabPrefs?.prefs?.value
        val browseShown = prefs != null && TabId.BROWSE in visibleTabs(prefs, assistantEnabled)
        val params =
            mapOf(
                "url" to url,
                "open" to openParam(System.currentTimeMillis(), ++openCounter),
                "relink" to "",
            )
        if (browseShown) navigation.navigate(Href.Named("/browse", params)) else navigation.dismissTo(Href.Named("/browser", params))
    }

    val now = remember(rows, collapsed, more) { System.currentTimeMillis() }
    val sections =
        remember(rows, collapsed, more, now) {
            group(rows, now, collapsed, more, titleOf = { day -> dayLabel(day, now, TimeZone.getDefault()) { d -> HistoryDate.date(d, now) } })
        }
    val searching = query.isNotEmpty()

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
            HistoryHeader(
                title = HistoryCopy.title,
                canClear = status == HistoryStatus.READY,
                onBack = {
                    if (navigation.canGoBack()) navigation.back() else navigation.replace(Href.Path("/"))
                },
                onClear = {
                    buzz(HapticFeedbackType.LongPress)
                    clearOpen = true
                },
            )
            Box(Modifier.padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.sm)) {
                TextField(
                    value = text,
                    onValueChange = { text = it },
                    leadingIcon = "search",
                    clearable = true,
                    clearLabel = HistoryCopy.searchClearLabel,
                    placeholder = HistoryCopy.searchPlaceholder,
                    accessibilityLabel = HistoryCopy.searchLabel,
                    // RN: autoCapitalize none, autoCorrect off, return key Search. Compose has no spellcheck flag.
                    keyboardOptions =
                        KeyboardOptions(
                            capitalization = KeyboardCapitalization.None,
                            autoCorrectEnabled = false,
                            imeAction = ImeAction.Search,
                        ),
                )
            }
            if (status == HistoryStatus.READY && (rows.isNotEmpty() || range != null)) {
                RangeChips(range) { next -> range = next }
            }
            Box(Modifier.weight(1f)) {
                when {
                    status == HistoryStatus.LOADING -> Box(Modifier.fillMaxSize().semantics { liveRegion = LiveRegionMode.Polite })
                    status == HistoryStatus.FAILED ->
                        EmptyBlock(
                            icon = "warning",
                            title = HistoryCopy.failed.title,
                            body = HistoryCopy.failed.body,
                            error = true,
                            primary =
                                EmptyBlockAction(HistoryCopy.retry, onPress = {
                                    status = HistoryStatus.LOADING
                                    attempt++
                                }),
                        )
                    rows.isEmpty() -> {
                        val state = emptyCopy(searching, range, history.keepsHistory())
                        EmptyBlock(icon = "clock", title = state.title, body = state.body)
                    }
                    else ->
                        HistoryList(
                            sections = sections,
                            collapsed = collapsed,
                            loadingMore = loadingMore,
                            listState = listState,
                            onToggleDay = { day -> collapsed = if (day in collapsed) collapsed - day else collapsed + day },
                            onOpen = { url -> openPage(url) },
                            onMenu = { entry -> menuFor = entry },
                        )
                }
            }
        }
        NoticeHost(notices, Modifier.align(Alignment.BottomCenter).navigationBarsPadding())
    }

    val menu = menuFor
    Sheet(
        visible = menu != null,
        onClose = { menuFor = null },
        title = menu?.let { it.title.ifEmpty { it.host } } ?: HistoryCopy.title,
        subtitle = menu?.host,
    ) {
        ListRow(icon = "trash", title = HistoryCopy.remove, onPress = { menu?.let { removeOne(it) } })
        ListRow(
            icon = "trash",
            title = HistoryCopy.removeHost(menu?.host.orEmpty()),
            destructive = true,
            onPress = { menu?.let { removeAllFrom(it) } },
        )
    }

    ClearHistorySheet(
        visible = clearOpen,
        onClose = { clearOpen = false },
        history = history,
        onCleared = { notices.show(Notice(HistoryCopy.cleared, durationMs = NOTICE_MS)) },
    )
}

/** 56 dp header: Back, the title, and Clear history (dead until the list is ready). */
@Composable
private fun HistoryHeader(title: String, canClear: Boolean, onBack: () -> Unit, onClear: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(icon = "back", accessibilityLabel = HistoryCopy.backLabel, onPress = onBack)
        KitText(
            title,
            type.heading,
            colors.text,
            Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
            MaglevTypeSize.xl,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        IconButton(icon = "trash", accessibilityLabel = HistoryCopy.clearLabel, onPress = onClear, disabled = !canClear)
    }
}

/** The five time-range chips: one radio group, a chip pressed again clears it. */
@Composable
private fun RangeChips(range: RangeId?, onRange: (RangeId?) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(bottom = MaglevSpacing.xs)
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = MaglevSpacing.lg)
            .selectableGroup()
            .semantics { contentDescription = HistoryCopy.rangesLabel },
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        HISTORY_FILTER_RANGES.forEach { option ->
            Chip(
                label = HistoryCopy.range(option),
                selected = range == option,
                role = ChipRole.Radio,
                onPress = { onRange(if (range == option) null else option) },
            )
        }
    }
}

/**
 * The days of pages, newest first. A day header is pinned while its rows scroll under it and
 * folds its day; the header is opaque so a row never shows through.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HistoryList(
    sections: List<DaySection>,
    collapsed: Set<Long>,
    loadingMore: Boolean,
    listState: LazyListState,
    onToggleDay: (Long) -> Unit,
    onOpen: (String) -> Unit,
    onMenu: (HistoryEntry) -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = MaglevSpacing.xxxl),
    ) {
        sections.forEach { section ->
            stickyHeader(key = "h:${section.key}") {
                DayHeader(section, collapsed = section.day in collapsed, onToggle = { onToggleDay(section.day) })
            }
            items(section.rows, key = { it.url }) { entry ->
                HistoryRow(entry, onOpen = { onOpen(entry.url) }, onMenu = { onMenu(entry) })
            }
        }
        if (loadingMore) {
            item(key = "footer") {
                KitText(
                    HistoryCopy.loadMore,
                    type.mono,
                    colors.textMuted,
                    Modifier.fillMaxWidth().padding(MaglevSpacing.lg),
                    MaglevTypeSize.sm,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

/** One day: its date, "12 pages" (or "100+"), and the fold chevron. Pressing folds the day. */
@Composable
private fun DayHeader(section: DaySection, collapsed: Boolean, onToggle: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val count = HistoryCopy.pageCount(section.count, section.more)
    PressableScale(
        onPress = onToggle,
        haptic = MaglevHaptic.Select,
        // Where TalkBack reads the RN accessibilityHint (Compose 1.7 has no hint property).
        onClickLabel = if (collapsed) HistoryCopy.expandHint else HistoryCopy.collapseHint,
        modifier =
            Modifier
                .fillMaxWidth()
                .background(colors.bg)
                .semantics {
                    contentDescription = dayHeaderLabel(section.title, section.count, section.more)
                    // Compose 1.7 has no expanded property; the spoken state carries it instead.
                    stateDescription = if (dayExpanded(collapsed)) "Expanded" else "Collapsed"
                },
    ) { _ ->
        Row(
            Modifier.fillMaxWidth().heightIn(min = MaglevTouch.min).padding(horizontal = MaglevSpacing.lg),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            KitText(
                section.title,
                type.heading,
                colors.textMuted,
                Modifier.weight(1f),
                MaglevTypeSize.md,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            KitText(count, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
            PixelIcon(if (collapsed) "chevron-right" else "chevron-down", size = 16.dp, color = colors.textFaint)
        }
    }
}

/** One page: name over host · time, the whole main area opens it, and the row menu beside it. */
@Composable
private fun HistoryRow(entry: HistoryEntry, onOpen: () -> Unit, onMenu: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val time = remember(entry.lastVisited) { HistoryDate.time(entry.lastVisited) }
    Row(
        Modifier.fillMaxWidth().padding(start = MaglevSpacing.lg, end = MaglevSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PressableScale(
            onPress = onOpen,
            haptic = MaglevHaptic.Tap,
            modifier =
                Modifier
                    .weight(1f)
                    .heightIn(min = 56.dp)
                    .semantics { contentDescription = rowLabel(entry, time) },
        ) { _ ->
            Column(Modifier.fillMaxWidth().padding(vertical = MaglevSpacing.sm)) {
                KitText(
                    entry.title.ifEmpty { entry.host },
                    type.body,
                    colors.text,
                    fontSize = MaglevTypeSize.md,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                KitText(
                    "${entry.host} · $time",
                    type.mono,
                    colors.textMuted,
                    fontSize = MaglevTypeSize.sm,
                    maxLines = 1,
                )
            }
        }
        IconButton("more", HistoryCopy.rowMenuLabel(entry.title.ifEmpty { entry.host }), onPress = onMenu)
    }
}
