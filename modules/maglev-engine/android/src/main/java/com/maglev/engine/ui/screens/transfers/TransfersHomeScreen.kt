package com.maglev.engine.ui.screens.transfers

import android.content.ClipboardManager
import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.TorrentRow
import com.maglev.engine.ui.data.TransfersStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.FieldSize
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.LocalProgressMotion
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.ProgressMotion
import com.maglev.engine.ui.kit.ProgressTone
import com.maglev.engine.ui.kit.SegmentOption
import com.maglev.engine.ui.kit.SegmentedControl
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlin.math.roundToInt

/**
 * The Transfers home, the Compose port of app/(tabs)/index.tsx (US04).
 *
 * The screen draws the one list model of TransfersHomeLogic from the one data source,
 * [TransfersStore] (fed by the host with the same telemetry event JavaScript gets), and asks
 * [TransfersActions] for anything that changes the engine. It keeps no copy of the transfers.
 *
 * Landed in this slice: the header (and its selection form), the name filter, the filter chips
 * with counts, the Done filter's Clear finished row, the merged list with the not-started group,
 * the teaching empty state, the no-match block, a link download's card, a torrent's and a
 * debrid job's card line, the + menu, the sort, more, clear-finished and delete sheets.
 * Not landed yet (listed in the port notes): the message bar and its arrivals, the speed totals,
 * pull to refresh, swipe actions, the bulk bar's per-row debrid pause, the subtitle sheet, Stop
 * Maglev, and the clipboard offer above the list.
 */
@Composable
internal fun TransfersHomeScreen(
    params: Map<String, String>,
    navigation: ComposeNavigation,
    transfers: TransfersStore,
    actions: TransfersActions,
) {
    val colors = MaglevTheme.colors
    val state by transfers.state.collectAsState()
    val androidContext = LocalContext.current

    // A `filter` route param (from assistant links) is applied once, then left alone.
    var filter by rememberSaveable { mutableStateOf(transferFilter(params["filter"]) ?: TransferFilter.All) }
    var query by rememberSaveable { mutableStateOf("") }
    var searchOpen by rememberSaveable { mutableStateOf(false) }
    var sortKey by rememberSaveable { mutableStateOf(DEFAULT_TRANSFER_SORT.key.id) }
    var sortDir by rememberSaveable { mutableStateOf(DEFAULT_TRANSFER_SORT.dir.id) }
    val sort = remember(sortKey, sortDir) { transferSortOf(sortKey, sortDir) }
    var sortOpen by rememberSaveable { mutableStateOf(false) }
    var moreOpen by rememberSaveable { mutableStateOf(false) }
    var clearOpen by rememberSaveable { mutableStateOf(false) }
    var deleteOpen by rememberSaveable { mutableStateOf(false) }
    var addMenuOpen by rememberSaveable { mutableStateOf(false) }
    var clipboard by remember { mutableStateOf<String?>(null) }
    var pasteNotice by remember { mutableStateOf<String?>(null) }
    // A set of "kind:id" keys, saved as a list so a rotation during a selection keeps it.
    var selectedIds by rememberSaveable(stateSaver = listSaver(save = { it.toList() }, restore = { it.toSet() })) { mutableStateOf<Set<String>>(emptySet()) }
    val selectionMode = selectedIds.isNotEmpty()

    // Everything the screen shows is derived here, on every telemetry tick, from the one answer.
    val split = remember(state.debridJobs, state.downloads) { splitDebridChildren(state.debridJobs, state.downloads) }
    val debridRows = split.rows
    val plainDownloads = split.plain
    val finished = remember(state.torrents, plainDownloads, debridRows) { finishedTransfers(state.torrents, plainDownloads, debridRows) }
    val finishedCount = finished.count
    val counts = remember(state.torrents, plainDownloads, debridRows) { countByFilter(state.torrents, plainDownloads, debridRows) }
    val nothingHere = state.torrents.isEmpty() && state.downloads.isEmpty() && debridRows.isEmpty()
    val q = query.trim().lowercase()
    val visible = remember(state.torrents, filter, q, sort) {
        sortTorrents(state.torrents.filter { matchesFilter(it, filter) && (q.isEmpty() || it.name.lowercase().contains(q)) }, sort)
    }
    val shownDownloads = remember(plainDownloads, filter, q) {
        plainDownloads.filter { downloadMatchesFilter(it, filter) && (q.isEmpty() || it.name.lowercase().contains(q)) }
    }
    val shownDebrid = remember(debridRows, filter, q) {
        debridRows.filter { debridMatchesFilter(it, filter) && (q.isEmpty() || it.job.name.lowercase().contains(q)) }
    }
    val rows = remember(visible, shownDownloads, shownDebrid, sort) {
        groupNotStarted(mergeTransfers(visible, shownDownloads, sort, shownDebrid))
    }
    val empty = emptyStateOf(nothingHere, visible.size + shownDownloads.size + shownDebrid.size, filter, query)
    val selectableCount = visible.size + shownDownloads.size + shownDebrid.size
    // With exactly one card selected, the bar above Pause, Resume and Delete shows its whole name.
    val selectedName = remember(selectedIds, state.torrents, plainDownloads, debridRows) {
        if (selectedIds.size != 1) {
            null
        } else {
            val key = selectedIds.first()
            val id = key.substringAfter(':')
            when (key.substringBefore(':')) {
                "t" -> state.torrents.firstOrNull { it.id == id }?.name
                "d" -> plainDownloads.firstOrNull { it.id == id }?.name
                "b" -> debridRows.firstOrNull { it.job.id == id }?.job?.name
                else -> null
            }
        }
    }
    val blockCtx = BlockContext()
    val config = LocalConfiguration.current
    val stackClear = stackClearRow(config.fontScale, config.screenWidthDp)

    val exitSelection = { selectedIds = emptySet() }
    // Android Back leaves selection mode before anything else (the RN screen's BackHandler).
    BackHandler(enabled = selectionMode) { exitSelection() }
    // Drop selections that no longer exist (deleted or removed elsewhere).
    LaunchedEffect(state.torrents, plainDownloads, debridRows, selectedIds) {
        if (selectedIds.isEmpty()) return@LaunchedEffect
        val live =
            state.torrents.map { selectionKey('t', it.id) }.toSet() +
                plainDownloads.map { selectionKey('d', it.id) }.toSet() +
                debridRows.map { selectionKey('b', it.job.id) }.toSet()
        val next = selectedIds.filter { it in live }.toSet()
        if (next.size != selectedIds.size) selectedIds = next
    }
    val toggleSelected: (String) -> Unit = { key -> selectedIds = if (key in selectedIds) selectedIds - key else selectedIds + key }
    val selectAll: () -> Unit = {
        selectedIds =
            if (selectedIds.size == selectableCount) {
                emptySet()
            } else {
                visible.map { selectionKey('t', it.id) }.toSet() +
                    shownDownloads.map { selectionKey('d', it.id) }.toSet() +
                    shownDebrid.map { selectionKey('b', it.job.id) }.toSet()
            }
    }

    // A .torrent file picked here goes to the add screen as its source, like the RN document picker.
    val filePicker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri != null) navigation.push(Href.Named("/add-torrent", mapOf("source" to uri.toString())))
        }
    val openFile: () -> Unit = { filePicker.launch(arrayOf("application/x-bittorrent", "application/octet-stream", "*/*")) }

    /** Pause reaches a debrid job's files: the row itself has no pause. */
    fun pauseSelection() {
        val sel = splitSelection(selectedIds)
        sel.torrents.forEach { actions.pauseTorrent(it) }
        sel.downloads.forEach { actions.pauseDownload(it) }
        sel.debrid.forEach { id -> debridRows.firstOrNull { it.job.id == id }?.children?.forEach { actions.pauseDownload(it.id) } }
        exitSelection()
    }

    fun resumeSelection() {
        val sel = splitSelection(selectedIds)
        sel.torrents.forEach { actions.resumeTorrent(it) }
        sel.downloads.forEach { actions.resumeDownload(it) }
        sel.debrid.forEach { id -> debridRows.firstOrNull { it.job.id == id }?.children?.forEach { actions.resumeDownload(it.id) } }
        exitSelection()
    }

    /** Remove or delete everything selected: torrents, link downloads and debrid jobs (whose files go with them). */
    fun removeSelection(deleteFiles: Boolean) {
        val sel = splitSelection(selectedIds)
        exitSelection()
        sel.torrents.forEach { actions.removeTorrent(it, deleteFiles) }
        sel.downloads.forEach { actions.removeDownload(it, deleteFiles) }
        debridRows.filter { it.job.id in sel.debrid }.forEach { actions.removeDebridJob(it, deleteFiles) }
    }

    /** Clear finished keeps every file: the same three kinds leave the list, as in the RN screen. */
    fun clearFinished() {
        finished.torrents.forEach { actions.removeTorrent(it, deleteFiles = false) }
        finished.downloads.forEach { actions.removeDownload(it, deleteFiles = false) }
        debridRows.filter { it.job.id in finished.debrid }.forEach { actions.removeDebridJob(it, deleteFiles = false) }
    }

    CompositionLocalProvider(LocalProgressMotion provides ProgressMotion()) {
        // The tab bar clears the navigation bar, so this screen only takes the top inset (RN: paddingTop insets.top).
        Column(Modifier.fillMaxSize().background(colors.bg).statusBarsPadding()) {
            TransfersHeader(
                selectionCount = if (selectionMode) selectedIds.size else null,
                allSelected = selectedIds.size == selectableCount,
                onExitSelection = exitSelection,
                onSelectAll = selectAll,
                onSort = { sortOpen = true },
                searchOpen = searchOpen,
                onToggleSearch = {
                    searchOpen = !searchOpen
                    if (!searchOpen) query = ""
                },
                onMore = { moreOpen = true },
            )

            if (searchOpen && !selectionMode) {
                // autoFocus and the search key wait on the kit's TextField growing a FocusRequester parameter.
                TextField(
                    value = query,
                    onValueChange = { query = it },
                    modifier = Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm),
                    leadingIcon = "search",
                    clearable = true,
                    clearLabel = TransfersHomeCopy.clearFilterText,
                    size = FieldSize.Lg,
                    mono = true,
                    placeholder = TransfersHomeCopy.searchPlaceholder,
                    accessibilityLabel = TransfersHomeCopy.filterByName,
                )
            }

            // The list area, with the + button floating over its bottom corner as in the RN screen.
            Box(Modifier.weight(1f).fillMaxWidth()) {
                if (nothingHere) {
                    TeachingEmpty(
                        onAdd = { navigation.open("/add-torrent") },
                        onOpenFile = openFile,
                        onSearch = { navigation.open("/search") },
                        onBrowse = { navigation.open("/browser") },
                        // The search prefs live in the JS store; no Kotlin reader exists yet, so the
                        // tile does not claim a count it cannot know.
                        searchSources = null,
                    )
                } else {
                    Column(Modifier.fillMaxSize()) {
                        FilterRow(value = filter, counts = counts, onChange = { filter = it })
                        if (filter == TransferFilter.Done && finishedCount > 0 && !selectionMode) {
                            ClearFinishedRow(count = finishedCount, stacked = stackClear, onClear = { clearOpen = true })
                        }
                        when (val e = empty) {
                            is TransfersEmpty.NoMatch ->
                                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                                    EmptyBlock(
                                        icon = "filter",
                                        title = e.title,
                                        body = e.body,
                                        primary =
                                            if (e.filtering) {
                                                EmptyBlockAction(TransfersHomeCopy.clearFilters, {
                                                    filter = TransferFilter.All
                                                    query = ""
                                                })
                                            } else {
                                                null
                                            },
                                    )
                                }
                            else ->
                                TransferList(
                                    rows = rows,
                                    selectedIds = selectedIds,
                                    selectionMode = selectionMode,
                                    blockCtx = blockCtx,
                                    onTorrentPress = { id -> if (selectionMode) toggleSelected(selectionKey('t', id)) else navigation.push(Href.Named("/torrent/[id]", mapOf("id" to id))) },
                                    onTorrentSelect = { id -> selectedIds = selectedIds + selectionKey('t', id) },
                                    onDownloadPress = { id -> if (selectionMode) toggleSelected(selectionKey('d', id)) else navigation.push(Href.Named("/download/[id]", mapOf("id" to id))) },
                                    onDownloadSelect = { id -> selectedIds = selectedIds + selectionKey('d', id) },
                                    onDownloadAction = { d, action -> runDownloadAction(d, action, actions, navigation) },
                                    onDebridPress = { id -> if (selectionMode) toggleSelected(selectionKey('b', id)) else navigation.push(Href.Named("/debrid/[id]", mapOf("id" to id))) },
                                    onDebridSelect = { id -> selectedIds = selectedIds + selectionKey('b', id) },
                                    onStartAll = { queued -> actions.startQueued(queued) },
                                    modifier = Modifier.weight(1f),
                                )
                        }
                    }
                }
                if (!selectionMode) {
                    AddFab(
                        modifier = Modifier.align(Alignment.BottomEnd),
                        onPress = {
                            clipboard = clipboardText(androidContext)
                            pasteNotice = null
                            addMenuOpen = true
                        },
                    )
                }
            }
            if (selectionMode) {
                BulkBar(name = selectedName, onPause = ::pauseSelection, onResume = ::resumeSelection, onDelete = { deleteOpen = true })
            }
        }

        if (addMenuOpen) {
            AddMenuSheet(
                clipboard = clipboard,
                notice = pasteNotice,
                onDismissNotice = { pasteNotice = null },
                onPaste = {
                    // Read again on the tap: a link copied inside Maglev's browser came after the menu opened.
                    val clip = clipboardText(androidContext)
                    when {
                        clip.isNullOrEmpty() -> pasteNotice = TransfersHomeCopy.clipboardEmpty
                        !isAddableLink(clip) -> pasteNotice = TransfersHomeCopy.clipboardNoLink
                        else -> {
                            addMenuOpen = false
                            navigation.push(Href.Named("/add-torrent", mapOf("source" to clip)))
                        }
                    }
                },
                onType = {
                    addMenuOpen = false
                    navigation.open("/add-torrent")
                },
                onAddMultiple = {
                    addMenuOpen = false
                    navigation.push(Href.Named("/add-torrent", mapOf("multiple" to "1")))
                },
                onOpenFile = {
                    addMenuOpen = false
                    openFile()
                },
                onSearch = {
                    addMenuOpen = false
                    navigation.open("/search")
                },
                onBrowse = {
                    addMenuOpen = false
                    navigation.open("/browser")
                },
                onClose = { addMenuOpen = false },
            )
        }

        if (sortOpen) {
            SortSheet(
                sort = sort,
                finishedCount = finishedCount,
                onChange = { next ->
                    sortKey = next.key.id
                    sortDir = next.dir.id
                },
                onClearFinished = {
                    sortOpen = false
                    clearOpen = true
                },
                onClose = { sortOpen = false },
            )
        }

        if (moreOpen) {
            MoreSheet(
                canPause = state.torrents.any { it.state == "DOWNLOADING" || it.state == "SEEDING" || it.state == "QUEUED" } ||
                    state.downloads.any { it.state == "downloading" || it.state == "queued" },
                // Rows added with Add to queue are left out: their header has Start all.
                canResume = state.torrents.any { it.state == "PAUSED" && !it.notStarted } || state.downloads.any { it.state == "paused" && !it.notStarted },
                canSelect = rows.isNotEmpty(),
                finishedCount = finishedCount,
                onPauseAll = {
                    moreOpen = false
                    actions.pauseAll()
                },
                onResumeAll = {
                    moreOpen = false
                    actions.resumeAll()
                },
                onSelect = {
                    moreOpen = false
                    when (val first = (rows.firstOrNull { it is TransferListRow.Item } as? TransferListRow.Item)?.item) {
                        is TransferItem.Torrent -> selectedIds = setOf(selectionKey('t', first.torrent.id))
                        is TransferItem.Download -> selectedIds = setOf(selectionKey('d', first.download.id))
                        is TransferItem.Debrid -> selectedIds = setOf(selectionKey('b', first.row.job.id))
                        null -> Unit
                    }
                },
                onClearFinished = {
                    moreOpen = false
                    clearOpen = true
                },
                onOpenFolder = {
                    moreOpen = false
                    actions.openDownloadFolder()
                },
                onClose = { moreOpen = false },
            )
        }

        if (clearOpen) {
            ClearFinishedSheet(
                count = finishedCount,
                onConfirm = {
                    clearOpen = false
                    clearFinished()
                },
                onClose = { clearOpen = false },
            )
        }

        if (deleteOpen) {
            val selection = splitSelection(selectedIds)
            val bytes =
                state.torrents.filter { it.id in selection.torrents }.sumOf { it.heldBytes } +
                    plainDownloads.filter { it.id in selection.downloads }.sumOf { it.downloaded } +
                    debridRows.filter { it.job.id in selection.debrid }.sumOf { row -> row.children.sumOf { it.downloaded } }
            DeleteSheet(
                count = selectedIds.size,
                bytes = bytes,
                noFiles =
                    selection.torrents.isEmpty() && selection.debrid.isEmpty() && selection.downloads.isNotEmpty() &&
                        selection.downloads.all { id ->
                            val d = plainDownloads.firstOrNull { it.id == id }
                            d != null && (d.state == "error" || d.state == "needs_link") && d.downloaded <= 0
                        },
                onConfirm = { deleteFiles ->
                    deleteOpen = false
                    removeSelection(deleteFiles)
                },
                onClose = { deleteOpen = false },
            )
        }
    }
}

// ---------------------------------------------------------------------------------------------
// What the screen may ask of the host
// ---------------------------------------------------------------------------------------------

/**
 * The engine and list actions the screen needs. The host implements it (HostTransfersActions in
 * ComposeScreens.kt, over EngineHost); the screen never calls NativeCore or a module directly.
 */
internal interface TransfersActions {
    fun pauseTorrent(id: String)
    fun resumeTorrent(id: String)
    fun pauseDownload(id: String)
    fun resumeDownload(id: String)
    fun resumeAnyway(id: String)
    fun retryDownload(id: String)
    fun openDownload(id: String)
    fun allowDevice(id: String)
    fun removeTorrent(id: String, deleteFiles: Boolean)
    fun removeDownload(id: String, deleteFiles: Boolean)
    fun removeDebridJob(row: DebridItem, deleteFiles: Boolean)
    fun refreshDebridLink(jobId: String)
    fun pauseAll()
    fun resumeAll()
    fun openDownloadFolder()
    fun startQueued(rows: List<QueuedRow>)
}

/**
 * What a card's action button does, the same switch as useDownloadActions.ts `run`: routes go
 * to navigation, engine calls to the host, Remove to the sheet that asks about the file.
 */
private fun runDownloadAction(d: DownloadRow, action: DownloadAction, actions: TransfersActions, navigation: ComposeNavigation) {
    val route = actionRoute(action.kind, action.route)
    if (route != null) {
        navigation.open(route)
        return
    }
    when (action.kind) {
        DownloadActionKind.Pause -> actions.pauseDownload(d.id)
        DownloadActionKind.Resume -> actions.resumeDownload(d.id)
        DownloadActionKind.ResumeAnyway -> actions.resumeAnyway(d.id)
        DownloadActionKind.Retry, DownloadActionKind.Restart, DownloadActionKind.DownloadAgain -> actions.retryDownload(d.id)
        // The card's sheet step: the download's page has the menu with Remove.
        DownloadActionKind.Remove -> navigation.push(Href.Named("/download/[id]", mapOf("id" to d.id)))
        DownloadActionKind.Open -> actions.openDownload(d.id)
        DownloadActionKind.AllowDevice -> actions.allowDevice(d.id)
        // The page opens the sheet that asks what to do with the file already there, or pastes a new link.
        DownloadActionKind.NewLink, DownloadActionKind.ChooseExisting -> navigation.push(Href.Named("/download/[id]", mapOf("id" to d.id)))
        // A debrid file asks its job for a fresh link; a video-site one needs the JS refresh layer, so its page opens.
        DownloadActionKind.FreshLink ->
            if (d.debridJobId != null) actions.refreshDebridLink(d.debridJobId) else navigation.push(Href.Named("/download/[id]", mapOf("id" to d.id)))
        DownloadActionKind.PasteAnother -> navigation.open("/add-download")
        DownloadActionKind.FreeSpace, DownloadActionKind.PickFolder, DownloadActionKind.OpenNetworkSettings -> Unit
    }
}

// ---------------------------------------------------------------------------------------------
// Header (components/HeaderBar.tsx)
// ---------------------------------------------------------------------------------------------

@Composable
private fun TransfersHeader(
    selectionCount: Int?,
    allSelected: Boolean,
    onExitSelection: () -> Unit,
    onSelectAll: () -> Unit,
    onSort: () -> Unit,
    searchOpen: Boolean,
    onToggleSearch: () -> Unit,
    onMore: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (selectionCount != null) {
            IconButton("close", TransfersHomeCopy.exitSelection, onPress = onExitSelection)
            KitText(
                TransfersHomeCopy.selectedCount(selectionCount),
                type.bodyStrong,
                colors.text,
                Modifier.weight(1f).padding(start = MaglevSpacing.xs).semantics { liveRegion = LiveRegionMode.Polite },
                MaglevTypeSize.xl,
            )
            IconButton(
                "select",
                if (allSelected) TransfersHomeCopy.allSelected else TransfersHomeCopy.selectAll,
                onPress = onSelectAll,
                selected = allSelected,
            )
        } else {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                // The animated brand mark is not in the Compose kit yet: the wordmark alone.
                KitText("MAGLEV", type.brand, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.base, maxLines = 1)
            }
            IconButton("sort", TransfersHomeCopy.sortTransfers, onPress = onSort)
            IconButton(
                "search",
                if (searchOpen) TransfersHomeCopy.closeFilter else TransfersHomeCopy.filterByName,
                onPress = onToggleSearch,
                selected = searchOpen,
                color = if (searchOpen) colors.accentText else null,
            )
            IconButton("more", TransfersHomeCopy.moreOptions, onPress = onMore)
        }
    }
    Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
}

// ---------------------------------------------------------------------------------------------
// Teaching empty state (components/transfers/TeachingEmptyState.tsx)
// ---------------------------------------------------------------------------------------------

/** Room under the content for the + button, which floats over this screen's bottom corner. */
private const val FAB_CLEARANCE = 96

@Composable
private fun TeachingEmpty(
    onAdd: () -> Unit,
    onOpenFile: () -> Unit,
    onSearch: () -> Unit,
    onBrowse: () -> Unit,
    searchSources: Int?,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = MaglevSpacing.xxl, vertical = MaglevSpacing.xxxl)
            .padding(bottom = FAB_CLEARANCE.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            Modifier
                .size(56.dp)
                .clip(RoundedCornerShape(MaglevRadius.lg))
                .background(colors.surfaceRaised)
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg)),
            contentAlignment = Alignment.Center,
        ) {
            PixelIcon("transfers", size = 24.dp, color = colors.textMuted)
        }
        KitText(
            TransfersHomeCopy.noneTitle,
            type.bodyStrong,
            colors.text,
            Modifier.padding(top = MaglevSpacing.lg).semantics { heading() },
            MaglevTypeSize.xl,
        )
        KitText(
            TransfersHomeCopy.noneBody,
            type.body,
            colors.textMuted,
            Modifier.padding(top = MaglevSpacing.sm).widthIn(max = 300.dp),
            MaglevTypeSize.md,
        )
        Column(Modifier.padding(top = MaglevSpacing.xl).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(TransfersHomeCopy.addLink, onAdd, icon = "link", fullWidth = true)
            Button(TransfersHomeCopy.openTorrentFile, onOpenFile, variant = ButtonVariant.Ghost, icon = "file", fullWidth = true)
        }
        Row(
            Modifier.padding(top = MaglevSpacing.xl).fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            Box(Modifier.weight(1f).height(1.dp).background(colors.border))
            KitText(TransfersHomeCopy.findDivider, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
            Box(Modifier.weight(1f).height(1.dp).background(colors.border))
        }
        Row(Modifier.padding(top = MaglevSpacing.lg).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
            FinderTile(
                icon = "search",
                title = TransfersHomeCopy.searchTile,
                subtitle = searchSources?.let { TransfersHomeCopy.searchTileBody(it) },
                onPress = onSearch,
                modifier = Modifier.weight(1f),
            )
            FinderTile(
                icon = "network",
                title = TransfersHomeCopy.browserTile,
                subtitle = TransfersHomeCopy.browserTileBody,
                onPress = onBrowse,
                modifier = Modifier.weight(1f),
            )
        }
        Row(
            Modifier.padding(top = MaglevSpacing.xxl).heightIn(min = MaglevTouch.min).semantics(mergeDescendants = true) {
                contentDescription = TransfersHomeCopy.shareHint
            },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            PixelIcon("share", size = 16.dp, color = colors.textMuted)
            KitText(TransfersHomeCopy.shareHint, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm, maxLines = 2)
        }
    }
}

@Composable
private fun FinderTile(
    icon: String,
    title: String,
    subtitle: String?,
    onPress: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.lg)
    PressableScale(
        onPress = onPress,
        shape = shape,
        role = Role.Button,
        modifier = modifier.semantics { contentDescription = listOfNotNull(title, subtitle).joinToString(", ") },
    ) { pressed ->
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(min = MaglevTouch.min)
                .clip(shape)
                .background(if (pressed) colors.surfaceRaised else colors.surface)
                .border(1.dp, colors.border, shape)
                .padding(vertical = MaglevSpacing.lg, horizontal = MaglevSpacing.sm),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            PixelIcon(icon, size = 24.dp, color = colors.download)
            KitText(title, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.base)
            if (subtitle != null) KitText(subtitle, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm, maxLines = 2)
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Filter row (components/FilterPills.tsx)
// ---------------------------------------------------------------------------------------------

@Composable
private fun FilterRow(value: TransferFilter, counts: Map<TransferFilter, Int>, onChange: (TransferFilter) -> Unit) {
    val colors = MaglevTheme.colors
    val state = rememberLazyListState()
    val atEnd by remember { derivedStateOf { !state.canScrollForward } }
    Box(Modifier.fillMaxWidth()) {
        LazyRow(
            state = state,
            modifier = Modifier.fillMaxWidth().selectableGroup().semantics { contentDescription = TransfersHomeCopy.filterGroup },
            contentPadding = PaddingValues(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            items(TransferFilter.entries) { f ->
                Chip(
                    label = f.label,
                    selected = value == f,
                    count = counts[f] ?: 0,
                    onPress = { onChange(f) },
                    role = ChipRole.Radio,
                )
            }
        }
        // A fade on the right edge says there are more pills until the row is scrolled to its end.
        if (!atEnd) {
            Row(Modifier.align(Alignment.CenterEnd).width(32.dp).fillMaxHeight()) {
                for (a in listOf(0.2f, 0.45f, 0.7f, 0.92f)) {
                    Box(Modifier.weight(1f).fillMaxHeight().background(colors.bg.copy(alpha = a)))
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Clear finished row (index.tsx)
// ---------------------------------------------------------------------------------------------

@Composable
private fun ClearFinishedRow(count: Int, stacked: Boolean, onClear: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    if (stacked) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            KitText(TransfersHomeCopy.finishedCount(count), type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
            Button(TransfersHomeCopy.clearFinished, onClear, variant = ButtonVariant.Secondary, icon = "trash", fullWidth = true)
        }
    } else {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            KitText(TransfersHomeCopy.finishedCount(count), type.body, colors.textMuted, Modifier.weight(1f), MaglevTypeSize.md)
            Button(TransfersHomeCopy.clearFinished, onClear, variant = ButtonVariant.Secondary, icon = "trash")
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The list (index.tsx renderItem)
// ---------------------------------------------------------------------------------------------

/** Space under the last card. It clears the floating add button. */
private const val LIST_END = 96

@Composable
private fun TransferList(
    rows: List<TransferListRow>,
    selectedIds: Set<String>,
    selectionMode: Boolean,
    blockCtx: BlockContext,
    onTorrentPress: (String) -> Unit,
    onTorrentSelect: (String) -> Unit,
    onDownloadPress: (String) -> Unit,
    onDownloadSelect: (String) -> Unit,
    onDownloadAction: (DownloadRow, DownloadAction) -> Unit,
    onDebridPress: (String) -> Unit,
    onDebridSelect: (String) -> Unit,
    onStartAll: (List<QueuedRow>) -> Unit,
    modifier: Modifier = Modifier,
) {
    LazyColumn(
        modifier = modifier.fillMaxWidth(),
        contentPadding = PaddingValues(top = MaglevSpacing.xs, bottom = LIST_END.dp),
        verticalArrangement = Arrangement.spacedBy(CARD_GAP.dp),
    ) {
        items(rows, key = { it.key }) { row ->
            when (row) {
                is TransferListRow.NotStarted -> NotStartedRow(row.rows.size, canStart = !selectionMode, onStartAll = { onStartAll(row.rows) })
                is TransferListRow.Item ->
                    when (val item = row.item) {
                        is TransferItem.Torrent ->
                            TorrentCard(
                                torrent = item.torrent,
                                blockCtx = blockCtx,
                                selectionMode = selectionMode,
                                selected = selectionKey('t', item.torrent.id) in selectedIds,
                                onPress = { onTorrentPress(item.torrent.id) },
                                onLongPress = { onTorrentSelect(item.torrent.id) },
                            )
                        is TransferItem.Download ->
                            DownloadCard(
                                download = item.download,
                                blockCtx = blockCtx,
                                selectionMode = selectionMode,
                                selected = selectionKey('d', item.download.id) in selectedIds,
                                onPress = { onDownloadPress(item.download.id) },
                                onLongPress = { onDownloadSelect(item.download.id) },
                                onAction = { a -> onDownloadAction(item.download, a) },
                            )
                        is TransferItem.Debrid ->
                            DebridCard(
                                row = item.row,
                                selectionMode = selectionMode,
                                selected = selectionKey('b', item.row.job.id) in selectedIds,
                                onPress = { onDebridPress(item.row.job.id) },
                                onLongPress = { onDebridSelect(item.row.job.id) },
                            )
                    }
            }
        }
    }
}

/** The line above the rows added with "Add to queue". */
@Composable
private fun NotStartedRow(count: Int, canStart: Boolean, onStartAll: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        KitText(
            TransfersHomeCopy.notStartedTitle(count),
            type.body,
            colors.textMuted,
            Modifier.weight(1f).semantics { heading() },
            MaglevTypeSize.md,
        )
        if (canStart) {
            Button(
                TransfersHomeCopy.startAll,
                onStartAll,
                variant = ButtonVariant.Secondary,
                icon = "play",
                accessibilityLabel = TransfersHomeCopy.startAllLabel(count),
            )
        }
    }
}

// ---------------------------------------------------------------------------------------------
// DownloadCard (components/transfers/DownloadCard.tsx)
// ---------------------------------------------------------------------------------------------

/**
 * Same card as a torrent: name, one bar, one status line, one button. The sheet behind a tap
 * has the rest. The swipe wrapper, the subtitle icon and the finish flip are not ported yet.
 */
@Composable
private fun DownloadCard(
    download: DownloadRow,
    blockCtx: BlockContext,
    selectionMode: Boolean,
    selected: Boolean,
    onPress: () -> Unit,
    onLongPress: () -> Unit,
    onAction: (DownloadAction) -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val action = downloadAction(download, blockCtx)
    // The label shown last, so a small change keeps it (utils/rates.ts hysteresis, the RN card's etaRef).
    val etaHold = remember(download.id) { EtaHold() }
    val etaLabel = formatEtaLabel(download.etaSeconds, etaHold.label).also { etaHold.label = if (it == "—") null else it }
    val status = downloadStatus(download, etaLabel, blockCtx)
    val label = downloadCardLabel(download, status, selectionMode, selected)
    val heights = cardMinHeights(DEFAULT_NAME_LINES)
    val shape = RoundedCornerShape(MaglevRadius.lg)
    val tone =
        when (barToneOf(download)) {
            DownloadBarTone.Download -> ProgressTone.Download
            DownloadBarTone.Seed -> ProgressTone.Seed
            DownloadBarTone.Paused -> ProgressTone.Paused
            DownloadBarTone.Error -> ProgressTone.Error
        }
    Box(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = MaglevSpacing.lg)
            .clip(shape)
            .background(if (selected) colors.accent.copy(alpha = 0.08f) else colors.surface)
            .border(1.dp, if (selected) colors.accent else colors.border, shape),
    ) {
        PressableScale(
            onPress = onPress,
            onLongPress = onLongPress,
            scaleTo = 0.99f,
            role = Role.Button,
            shape = shape,
            modifier = Modifier.fillMaxWidth().heightIn(min = heights.card.dp).semantics {
                contentDescription = label
                if (selectionMode) this.selected = selected
            },
        ) { pressed ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(if (pressed) colors.surfaceRaised.copy(alpha = 0.5f) else Color.Transparent)
                    .padding(start = MaglevSpacing.lg, end = MaglevTouch.min + MaglevSpacing.sm, top = MaglevSpacing.md, bottom = MaglevSpacing.md),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            ) {
                Box(Modifier.width(24.dp).fillMaxHeight(), contentAlignment = Alignment.Center) {
                    if (selectionMode) {
                        PixelIcon(if (selected) "select" else "checkbox-empty", size = 24.dp, color = if (selected) colors.accentText else colors.textMuted)
                    } else {
                        PixelIcon(downloadCardGlyph(download.name, download.stream != null), size = 24.dp, color = colors.textMuted)
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    KitText(
                        download.name,
                        type.mono,
                        colors.text,
                        Modifier.heightIn(min = heights.name.dp),
                        MaglevTypeSize.md,
                        maxLines = DEFAULT_NAME_LINES,
                        overflow = TextOverflow.Ellipsis,
                    )
                    ProgressBar(
                        progress = downloadProgress(download).toFloat(),
                        tone = tone,
                        indeterminate = isIndeterminate(download),
                        decorative = true,
                        resetKey = download.id,
                    )
                    StatusLine(status)
                }
            }
        }
        if (!selectionMode) {
            Box(Modifier.align(Alignment.CenterEnd).padding(end = MaglevSpacing.sm).size(MaglevTouch.min), contentAlignment = Alignment.Center) {
                if (action != null) {
                    IconButton(action.icon, "${action.label} ${download.name}", onPress = { onAction(action) })
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Torrent and debrid cards (first slice: the same shell and one line)
// ---------------------------------------------------------------------------------------------

/**
 * The torrent card's first slice: name, bar, one status line. Its swipe, menu, play and subtitle
 * icons, and the blocks banner behind them, are in the port notes.
 */
@Composable
private fun TorrentCard(
    torrent: TorrentRow,
    blockCtx: BlockContext,
    selectionMode: Boolean,
    selected: Boolean,
    onPress: () -> Unit,
    onLongPress: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val etaHold = remember(torrent.id) { EtaHold() }
    val etaLabel = formatEtaLabel(torrent.etaSeconds, etaHold.label).also { etaHold.label = if (it == "—") null else it }
    val summary = torrentSummary(torrent, blockCtx, etaLabel = etaLabel)
    val heights = cardMinHeights(DEFAULT_NAME_LINES)
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Box(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = MaglevSpacing.lg)
            .clip(shape)
            .background(if (selected) colors.accent.copy(alpha = 0.08f) else colors.surface)
            .border(1.dp, if (selected) colors.accent else colors.border, shape),
    ) {
        PressableScale(
            onPress = onPress,
            onLongPress = onLongPress,
            scaleTo = 0.99f,
            role = Role.Button,
            shape = shape,
            modifier = Modifier.fillMaxWidth().heightIn(min = heights.card.dp).semantics {
                contentDescription = listOfNotNull(torrent.name, summary.lead, summary.pct, summary.value).joinToString(", ")
                if (selectionMode) this.selected = selected
            },
        ) { pressed ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(if (pressed) colors.surfaceRaised.copy(alpha = 0.5f) else Color.Transparent)
                    .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.md),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            ) {
                Box(Modifier.width(24.dp), contentAlignment = Alignment.Center) {
                    if (selectionMode) {
                        PixelIcon(if (selected) "select" else "checkbox-empty", size = 24.dp, color = if (selected) colors.accentText else colors.textMuted)
                    } else {
                        PixelIcon("file", size = 24.dp, color = colors.textMuted)
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    KitText(
                        torrent.name,
                        type.mono,
                        colors.text,
                        Modifier.heightIn(min = heights.name.dp),
                        MaglevTypeSize.md,
                        maxLines = DEFAULT_NAME_LINES,
                        overflow = TextOverflow.Ellipsis,
                    )
                    ProgressBar(
                        progress = summary.progress,
                        tone = if (summary.tone == "danger") ProgressTone.Error else ProgressTone.Download,
                        indeterminate = summary.indeterminate,
                        decorative = true,
                        resetKey = torrent.id,
                    )
                    StatusLine(CardStatus(text = summary.lead, lead = summary.lead, pct = summary.pct, value = summary.value, tone = summary.tone))
                }
            }
        }
    }
}

/** The debrid card's first slice: name, bar, the service's status line. */
@Composable
private fun DebridCard(
    row: DebridItem,
    selectionMode: Boolean,
    selected: Boolean,
    onPress: () -> Unit,
    onLongPress: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val status = debridStatus(row)
    val heights = cardMinHeights(DEFAULT_NAME_LINES)
    val shape = RoundedCornerShape(MaglevRadius.lg)
    val bar = debridBar(row)
    Box(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = MaglevSpacing.lg)
            .clip(shape)
            .background(if (selected) colors.accent.copy(alpha = 0.08f) else colors.surface)
            .border(1.dp, if (selected) colors.accent else colors.border, shape),
    ) {
        PressableScale(
            onPress = onPress,
            onLongPress = onLongPress,
            scaleTo = 0.99f,
            role = Role.Button,
            shape = shape,
            modifier = Modifier.fillMaxWidth().heightIn(min = heights.card.dp).semantics {
                contentDescription = "${row.job.name}, ${status.text}"
                if (selectionMode) this.selected = selected
            },
        ) { pressed ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(if (pressed) colors.surfaceRaised.copy(alpha = 0.5f) else Color.Transparent)
                    .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.md),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            ) {
                Box(Modifier.width(24.dp), contentAlignment = Alignment.Center) {
                    if (selectionMode) {
                        PixelIcon(if (selected) "select" else "checkbox-empty", size = 24.dp, color = if (selected) colors.accentText else colors.textMuted)
                    } else {
                        PixelIcon("cloud", size = 24.dp, color = colors.textMuted)
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    KitText(
                        row.job.name,
                        type.mono,
                        colors.text,
                        Modifier.heightIn(min = heights.name.dp),
                        MaglevTypeSize.md,
                        maxLines = DEFAULT_NAME_LINES,
                        overflow = TextOverflow.Ellipsis,
                    )
                    ProgressBar(
                        progress = bar.progress,
                        tone =
                            when (bar.tone) {
                                "seed" -> ProgressTone.Seed
                                "paused" -> ProgressTone.Paused
                                "error" -> ProgressTone.Error
                                else -> ProgressTone.Download
                            },
                        indeterminate = bar.indeterminate,
                        decorative = true,
                        resetKey = row.job.id,
                    )
                    StatusLine(status)
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Status line (components/transfers/StatusLine.tsx)
// ---------------------------------------------------------------------------------------------

/**
 * The one status line of a card. Left: a phrase that ellipsizes, then the percent as its own
 * text. Right: one value. The fixed-width value slot and the font-scale stacking of the RN line
 * wait on a font-style and window-size read; the single-row form is what this draws.
 */
@Composable
private fun StatusLine(status: CardStatus) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val color =
        when (status.tone) {
            "danger" -> colors.danger
            "warning" -> colors.warning
            "accent" -> colors.accentText
            "download" -> colors.download
            else -> colors.textMuted
        }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 18.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
            if (status.cloud) PixelIcon("cloud", size = 16.dp, color = colors.textMuted, modifier = Modifier.padding(end = MaglevSpacing.xs))
            KitText(status.lead, type.mono, color, Modifier.weight(1f, fill = false), fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (status.pct != null) {
                KitText(" · ${status.pct}", type.mono, color, fontSize = 12.sp, maxLines = 1)
            }
        }
        if (status.amount != null) {
            KitText("${status.amount} · ", type.mono, colors.textMuted, fontSize = 12.sp, maxLines = 1)
        }
        if (status.value != null) {
            KitText(status.value, type.mono, color, fontSize = 12.sp, maxLines = 1)
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Floating add button and the bulk bar
// ---------------------------------------------------------------------------------------------

@Composable
private fun AddFab(modifier: Modifier = Modifier, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    Box(modifier.padding(end = MaglevSpacing.lg, bottom = MaglevSpacing.lg), contentAlignment = Alignment.CenterEnd) {
        PressableScale(
            onPress = onPress,
            shape = RoundedCornerShape(MaglevRadius.pill),
            haptic = MaglevHaptic.Tap,
            role = Role.Button,
            modifier = Modifier.semantics { contentDescription = TransfersHomeCopy.fabLabel },
        ) { pressed ->
            Box(
                Modifier
                    .size(56.dp)
                    .clip(RoundedCornerShape(MaglevRadius.pill))
                    .background(if (pressed) colors.accentText else colors.accent),
                contentAlignment = Alignment.Center,
            ) {
                PixelIcon("plus", size = 24.dp, color = colors.onAccent)
            }
        }
    }
}

/** The selection bar above the tab bar: the one name, then Pause, Resume and Delete. */
@Composable
private fun BulkBar(name: String?, onPause: () -> Unit, onResume: () -> Unit, onDelete: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val fontScale = LocalDensity.current.fontScale
    Column(Modifier.fillMaxWidth().background(colors.surface)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        // With bigger text the name would not fit on one line; the selected card above still names it.
        if (name != null && fontScale <= 1.15f) {
            Box(Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm)) {
                KitText(name, type.mono, colors.text, Modifier.fillMaxWidth(), MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        }
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            BulkCell("Pause", "pause", onPause, colors.text, Modifier.weight(1f))
            BulkCell("Resume", "play", onResume, colors.text, Modifier.weight(1f))
            BulkCell("Delete", "trash", onDelete, colors.danger, Modifier.weight(1f))
        }
    }
}

@Composable
private fun BulkCell(label: String, icon: String, onPress: () -> Unit, tint: Color, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    PressableScale(
        onPress = onPress,
        role = Role.Button,
        modifier = modifier.heightIn(min = 52.dp).semantics { contentDescription = "$label selected" },
    ) { pressed ->
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(MaglevRadius.md))
                .background(if (pressed) colors.surfaceRaised else Color.Transparent)
                .padding(MaglevSpacing.xs),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            PixelIcon(icon, size = 20.dp, color = tint)
            KitText(label, type.bodyStrong, tint, fontSize = MaglevTypeSize.sm, maxLines = 1)
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------------------------

/**
 * A bottom sheet: a dialog pinned to the bottom, dismissed by back, the backdrop or its own
 * buttons. Dragging down and returning focus are the shared kit's job (U0.4); this is the
 * pilot's local shape from TipsScreen, kept here until the kit grows one.
 */
@Composable
private fun MaglevSheet(
    title: String,
    onClose: () -> Unit,
    subtitle: String? = null,
    actions: (@Composable () -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val screen = LocalConfiguration.current.screenHeightDp
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(
            Modifier
                .fillMaxSize()
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClose),
            contentAlignment = Alignment.BottomCenter,
        ) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(max = (screen * 0.85f).roundToInt().dp)
                    .clip(RoundedCornerShape(topStart = MaglevRadius.xl, topEnd = MaglevRadius.xl))
                    .background(colors.surface)
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = {})
                    .navigationBarsPadding(),
            ) {
                Column(
                    Modifier.padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.lg),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                ) {
                    Box(
                        Modifier
                            .align(Alignment.CenterHorizontally)
                            .width(40.dp)
                            .height(4.dp)
                            .clip(RoundedCornerShape(MaglevRadius.pill))
                            .background(colors.border),
                    )
                    KitText(title, type.heading, colors.text, fontSize = MaglevTypeSize.xxl)
                    if (subtitle != null) KitText(subtitle, type.mono, colors.textMuted, fontSize = MaglevTypeSize.md)
                }
                Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = MaglevSpacing.xl)) {
                    content()
                }
                if (actions != null) Box(Modifier.padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.lg)) { actions() }
                Spacer(Modifier.height(MaglevSpacing.lg))
            }
        }
    }
}

/** The sort choices, ascending/descending first (components/transfers/SortSheet.tsx). */
@Composable
private fun SortSheet(
    sort: TransferSort,
    finishedCount: Int,
    onChange: (TransferSort) -> Unit,
    onClearFinished: () -> Unit,
    onClose: () -> Unit,
) {
    MaglevSheet(TransfersHomeCopy.sortBy, onClose) {
        Column(Modifier.padding(bottom = MaglevSpacing.md)) {
            SegmentedControl(
                options =
                    listOf(
                        SegmentOption(SortDir.Asc, TransfersHomeCopy.ascending),
                        SegmentOption(SortDir.Desc, TransfersHomeCopy.descending),
                    ),
                value = sort.dir,
                onChange = { onChange(sort.copy(dir = it)) },
            )
        }
        SortKey.entries.forEach { key ->
            ListRow(
                title = key.label,
                selected = sort.key == key,
                onPress = {
                    onChange(sort.copy(key = key))
                    onClose()
                },
            )
        }
        if (finishedCount > 0) {
            ListRow(
                title = TransfersHomeCopy.clearFinished,
                value = TransfersHomeCopy.doneCount(finishedCount),
                icon = "trash",
                onPress = onClearFinished,
            )
        }
    }
}

/** The header menu (components/transfers/TransfersMenuSheet.tsx). Stop Maglev is not ported yet. */
@Composable
private fun MoreSheet(
    canPause: Boolean,
    canResume: Boolean,
    canSelect: Boolean,
    finishedCount: Int,
    onPauseAll: () -> Unit,
    onResumeAll: () -> Unit,
    onSelect: () -> Unit,
    onClearFinished: () -> Unit,
    onOpenFolder: () -> Unit,
    onClose: () -> Unit,
) {
    MaglevSheet(TransfersHomeCopy.menuTitle, onClose) {
        if (canPause) {
            ListRow(
                title = TransfersHomeCopy.pauseAll,
                subtitle = TransfersHomeCopy.pauseAllBody,
                icon = "pause",
                onPress = onPauseAll,
                accessibilityLabel = TransfersHomeCopy.pauseAll,
            )
        }
        if (canResume) {
            ListRow(
                title = TransfersHomeCopy.resumeAll,
                subtitle = TransfersHomeCopy.resumeAllBody,
                icon = "play",
                onPress = onResumeAll,
                accessibilityLabel = TransfersHomeCopy.resumeAll,
            )
        }
        ListRow(
            title = TransfersHomeCopy.select,
            subtitle = TransfersHomeCopy.selectBody,
            icon = "select",
            disabled = !canSelect,
            onPress = onSelect,
            accessibilityLabel = TransfersHomeCopy.select,
        )
        ListRow(
            title = TransfersHomeCopy.clearFinishedMenu,
            subtitle = if (finishedCount > 0) TransfersHomeCopy.clearFinishedBody else TransfersHomeCopy.clearFinishedNone,
            icon = "trash",
            disabled = finishedCount == 0,
            onPress = onClearFinished,
            accessibilityLabel = TransfersHomeCopy.clearFinishedMenu,
        )
        ListRow(
            title = TransfersHomeCopy.openFolder,
            subtitle = TransfersHomeCopy.openFolderBody,
            icon = "folder",
            onPress = onOpenFolder,
            accessibilityLabel = TransfersHomeCopy.openFolder,
        )
    }
}

/** Confirms clearing finished rows. Files are never deleted (model.ts clearFinishedCopy). */
@Composable
private fun ClearFinishedSheet(count: Int, onConfirm: () -> Unit, onClose: () -> Unit) {
    MaglevSheet(
        title = TransfersHomeCopy.clearFinishedTitle(count),
        onClose = onClose,
        subtitle = TransfersHomeCopy.clearFinishedSheetBody,
        actions = {
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(TransfersHomeCopy.cancel, onClose, variant = ButtonVariant.Ghost, fullWidth = true, modifier = Modifier.weight(1f))
                Button(TransfersHomeCopy.clear, onConfirm, icon = "check", fullWidth = true, modifier = Modifier.weight(1f))
            }
        },
    ) {}
}

/**
 * Remove or delete the selected rows, in two steps (components/transfers/DeleteSheet.tsx):
 * Remove keeps the files and acts at once; Delete files asks again, with the size.
 */
@Composable
private fun DeleteSheet(
    count: Int,
    bytes: Long,
    noFiles: Boolean,
    onConfirm: (Boolean) -> Unit,
    onClose: () -> Unit,
) {
    var confirming by remember { mutableStateOf(false) }
    val size = if (bytes > 0) formatBytes(bytes) else null
    if (noFiles) {
        MaglevSheet(
            title = TransfersHomeCopy.removeTitle(count),
            onClose = onClose,
            subtitle = TransfersHomeCopy.NOTHING_DOWNLOADED,
            actions = {
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(TransfersHomeCopy.cancel, onClose, variant = ButtonVariant.Ghost, fullWidth = true, modifier = Modifier.weight(1f))
                    Button(TransfersHomeCopy.remove, { onConfirm(false) }, icon = "trash", variant = ButtonVariant.Danger, fullWidth = true, modifier = Modifier.weight(1f))
                }
            },
        ) {}
        return
    }
    if (confirming) {
        MaglevSheet(
            title = TransfersHomeCopy.deleteTitle(count),
            onClose = onClose,
            subtitle = if (size != null) TransfersHomeCopy.deleteSize(size) else TransfersHomeCopy.DELETE_SUBTITLE,
            actions = {
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(TransfersHomeCopy.cancel, onClose, variant = ButtonVariant.Ghost, fullWidth = true, modifier = Modifier.weight(1f))
                    Button(TransfersHomeCopy.deleteConfirm(size), { onConfirm(true) }, icon = "trash", variant = ButtonVariant.Danger, fullWidth = true, modifier = Modifier.weight(1f))
                }
            },
        ) {}
        return
    }
    MaglevSheet(
        title = TransfersHomeCopy.removeTitle(count),
        onClose = onClose,
        subtitle = TransfersHomeCopy.REMOVE_SUBTITLE,
        actions = {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    // ButtonPair draws its first child on the right: Keep files stays on the left.
                    Button(TransfersHomeCopy.keepFiles, { onConfirm(false) }, variant = ButtonVariant.Secondary, fullWidth = true, modifier = Modifier.weight(1f))
                    Button(TransfersHomeCopy.deleteFiles, { confirming = true }, icon = "trash", variant = ButtonVariant.Danger, fullWidth = true, modifier = Modifier.weight(1f))
                }
                Button(TransfersHomeCopy.cancel, onClose, variant = ButtonVariant.Ghost, fullWidth = true)
            }
        },
    ) {}
}

/** Every way in, from the + button (components/add/AddMenuSheet.tsx). */
@Composable
private fun AddMenuSheet(
    clipboard: String?,
    notice: String?,
    onDismissNotice: () -> Unit,
    onPaste: () -> Unit,
    onType: () -> Unit,
    onAddMultiple: () -> Unit,
    onOpenFile: () -> Unit,
    onSearch: () -> Unit,
    onBrowse: () -> Unit,
    onClose: () -> Unit,
) {
    MaglevSheet(TransfersHomeCopy.addTitle, onClose) {
        if (notice != null) {
            Banner(notice, Modifier.padding(bottom = MaglevSpacing.sm), tone = BannerTone.Warning, compact = true, onDismiss = onDismissNotice)
        }
        ListRow(title = TransfersHomeCopy.pasteLink, subtitle = clipboardHint(clipboard) ?: TransfersHomeCopy.pasteHint, icon = "clipboard", onPress = onPaste)
        ListRow(title = TransfersHomeCopy.typeLink, subtitle = TransfersHomeCopy.typeHint, icon = "link", onPress = onType)
        ListRow(title = TransfersHomeCopy.multipleTitle, subtitle = TransfersHomeCopy.multipleHint, icon = "queue", onPress = onAddMultiple)
        ListRow(title = TransfersHomeCopy.openTorrentFile, subtitle = TransfersHomeCopy.fileHint, icon = "file", onPress = onOpenFile)
        ListRow(title = TransfersHomeCopy.findOnSearch, subtitle = TransfersHomeCopy.searchHint, icon = "search", onPress = onSearch)
        ListRow(title = TransfersHomeCopy.openBrowser, subtitle = TransfersHomeCopy.browseHint, icon = "network", onPress = onBrowse)
    }
}

/** "example.com" for a web link, "Magnet link" for a magnet, null when the text is neither. */
private fun clipboardHint(clip: String?): String? {
    val t = clip?.trim().orEmpty()
    if (t.isEmpty()) return null
    if (t.startsWith("magnet:", ignoreCase = true)) return TransfersHomeCopy.magnetLink
    if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(t)) return null
    return try {
        java.net.URI(t).host?.removePrefix("www.") ?: if (t.length > 40) "${t.take(40)}…" else t
    } catch (_: Exception) {
        if (t.length > 40) "${t.take(40)}…" else t
    }
}

/** The last ETA label drawn for one row: a plain holder, like the RN card's ref (never state). */
private class EtaHold(var label: String? = null)

// ---------------------------------------------------------------------------------------------
// Small platform reads the screen owns
// ---------------------------------------------------------------------------------------------

/** The clipboard's text, or null. A read failure is the same as an empty clipboard. */
private fun clipboardText(context: Context): String? =
    try {
        (context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager)
            ?.primaryClip
            ?.getItemAt(0)
            ?.coerceToText(context)
            ?.toString()
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
    } catch (_: Exception) {
        null
    }
