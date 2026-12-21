package com.maglev.engine.ui.screens.search

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.data.SearchSession
import com.maglev.engine.ui.data.SearchStore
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
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.navigation.LocalRouteContext
import com.maglev.engine.ui.navigation.LocalRouter
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay

/** The search box waits this long after the last keystroke before it runs (search.tsx DEBOUNCE_MS). */
internal const val SEARCH_DEBOUNCE_MS: Long = 400

/** A short-lived notice over the results, dismissed by hand or after four seconds. */
internal data class Notice(val tone: BannerTone = BannerTone.Info, val title: String, val body: String? = null)

/**
 * What the screen can ask the host to do. Each null is a control the host cannot serve: it is not
 * drawn, so a ported screen never shows a button that does nothing (the RN always has them).
 */
internal data class SearchActions(
    val onOpenProviders: (() -> Unit)? = null,
    /** Null when the Browser tab is shown: the header button is hidden then, as in RN. */
    val onOpenBrowser: (() -> Unit)? = null,
    val onOpenUrl: ((String) -> Unit)? = null,
    val onAdd: ((SearchResult) -> Unit)? = null,
    val onWatch: (() -> Unit)? = null,
    val onFollow: ((SearchResult) -> Unit)? = null,
    /** Walks the sources that need a Cloudflare check; null hides the Fix button. */
    val onFixSources: (() -> Unit)? = null,
    /** Reads a result's magnet when the list page had none; null hides Share and Copy. */
    val getLink: (suspend (SearchResult) -> String)? = null,
)

/**
 * The Search tab (app/(tabs)/search.tsx): the box with recents, the category chips, the sources
 * line and the results list with every state it has (idle, failed, no source, searching, no
 * answer, no results, the fix line).
 *
 * The search itself is the host's: [session] runs the one search stack and publishes its
 * updates, so this screen never fans out to sources or merges results itself. [prefs] is the one
 * saved preferences payload; the screen reads and writes it, never a copy.
 */
@Composable
internal fun SearchScreen(
    prefs: SearchStore,
    session: SearchSession,
    providers: List<ProviderInfo> = SEARCH_PROVIDERS,
    addedHashes: Set<String> = emptySet(),
    busyHashes: Set<String> = emptySet(),
    actions: SearchActions = SearchActions(),
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val saved by prefs.prefs.collectAsState()
    val update by session.update.collectAsState()
    val searching by session.searching.collectAsState()
    val stopped by session.stopped.collectAsState()
    val failed by session.failed.collectAsState()
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    val density = LocalDensity.current
    val route = LocalRouteContext.current
    val router = LocalRouter.current

    var query by remember { mutableStateOf("") }
    var focused by remember { mutableStateOf(false) }
    var retryTick by remember { mutableIntStateOf(0) }
    var sourceFilter by remember { mutableStateOf<String?>(null) }
    var sizeFilter by remember { mutableStateOf(SizeFilter()) }
    var rankTick by remember { mutableIntStateOf(0) }
    var sortOpen by remember { mutableStateOf(false) }
    var preview by remember { mutableStateOf<SearchResult?>(null) }
    var confirm by remember { mutableStateOf<Pair<SearchResult, String>?>(null) }
    var unansweredOpen by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<Notice?>(null) }

    val trimmed = query.trim()
    val idle = trimmed.length < MIN_QUERY
    val sourcesById = remember(saved, providers) { providerMap(saved, providers) }
    val categories = remember(saved, providers) { availableCategories(saved, providers, sourcesById) }
    val category = selectedCategory(categories, saved.lastCategory)
    val eligible = remember(category, saved, providers, sourcesById) { eligibleProviders(category, saved, providers, sourcesById) }
    val offCount = remember(sourcesById, saved.enabled, saved.adult) { countOffSources(sourcesById.values, saved.enabled, saved.adult) }
    val nameOf: (String) -> String = { id -> sourcesById[id]?.name ?: id }

    // An optional `q` route param (from assistant links) prefills the query once, then is cleared.
    val qParam = route.params["q"]
    LaunchedEffect(qParam) {
        if (qParam.isNullOrBlank()) return@LaunchedEffect
        query = qParam
        Category.orNull(route.params["c"])?.let { c -> prefs.update { it.copy(lastCategory = c) } }
        router.setParams(mapOf("q" to null, "c" to null))
    }

    // Anything that changes what a search asks for restarts it. Sort and recents do not.
    val searchKey = searchKeyOf(saved)
    DisposableEffect(trimmed, category, retryTick, searchKey) {
        onDispose { session.cancel() }
    }
    LaunchedEffect(trimmed, category, retryTick, searchKey) {
        if (trimmed.length < MIN_QUERY) {
            session.reset()
            return@LaunchedEffect
        }
        // A new search starts from the whole list, as the RN effect resets the source filter.
        sourceFilter = null
        session.begin()
        delay(SEARCH_DEBOUNCE_MS)
        session.start(scope, trimmed, category, saved)
    }

    LaunchedEffect(notice) {
        if (notice != null) {
            delay(4000)
            notice = null
        }
    }

    val sources = (update?.sources ?: emptyList()).filter { !(stopped && it.state == SourceState.SEARCHING) }
    val tally = tallySources(sources)
    val srcLine = sourcesLine(tally)
    val total = update?.sources?.size ?: 0
    val missed = remember(sources, sourcesById) { unansweredSources(sources) { nameOf(it) } }
    val challenged = remember(sources, sourcesById) { sources.filter { it.state == SourceState.CHALLENGE && sourcesById[it.providerId]?.cloudflareSolverUrl != null } }
    val showFix = shouldShowFixHint(System.currentTimeMillis(), saved.fixHintDismissedAt, challenged.size)

    // Rows the user has had on screen keep their slots while later sources answer (stableOrder.ts).
    val rankKey = "${saved.sort.wire}|${sourceFilter ?: ""}|$rankTick|${saved.hideDead}|${sizeFilter.minBytes ?: ""}-${sizeFilter.maxBytes ?: ""}"
    var shownKeys by remember { mutableStateOf(emptyList<String>()) }
    val screenHeightPx = with(density) { LocalConfiguration.current.screenHeightDp.dp.roundToPx() }
    var highWater by remember { mutableIntStateOf(screenHeightPx) }
    var viewportPx by remember { mutableIntStateOf(0) }
    var lastRankKey by remember { mutableStateOf(rankKey) }
    val shown =
        remember(update, sourceFilter, saved.sort, trimmed, rankKey, saved.hideDead, sizeFilter) {
            val base = update?.results ?: emptyList()
            val filter = sourceFilter
            val bySource = if (filter != null) base.filter { filter in it.sources } else base
            val filtered = bySource.filter { passesResultFilter(it, saved.hideDead, sizeFilter) }
            val ranked = sortResults(filtered, saved.sort, trimmed)
            if (lastRankKey != rankKey) ranked else stableOrder(shownKeys, ranked, seenRowCount(highWater.toFloat()), SearchResult::infoHash)
        }
    LaunchedEffect(shown, rankKey) {
        if (lastRankKey != rankKey) {
            lastRankKey = rankKey
            highWater = if (viewportPx > 0) viewportPx else highWater
        }
        shownKeys = shown.map { it.infoHash }
    }
    val listState = rememberLazyListState()
    LaunchedEffect(listState) {
        snapshotFlow {
            val info = listState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull() ?: return@snapshotFlow 0
            last.offset + last.size
        }.collect { edge -> if (edge > highWater) highWater = edge }
    }

    val hasResults = (update?.results?.size ?: 0) > 0
    val sourceCounts = remember(update) { sourceCounts(update) }
    val listData = listItems(shown, showFix)

    val requestAdd: (SearchResult) -> Unit = { r ->
        // A plain file over http: the link flow only takes https, and it is not a torrent.
        if (r.directUrl != null && r.magnet.isEmpty() && !r.directUrl.startsWith("https://", ignoreCase = true)) {
            notice = Notice(BannerTone.Danger, SearchCopy.linkNotSecure)
        } else {
            val risky = riskySources(r.sources, sourcesById, saved.warnUnsafe)
            if (risky == null) {
                if ((r.magnet.isNotEmpty() || r.directUrl != null)) {
                    actions.onAdd?.invoke(r)
                } else {
                    // The RN would read the magnet off the detail page first; that resolve is not ported.
                    notice = Notice(BannerTone.Danger, SearchCopy.noMagnet)
                }
            } else {
                val reason = r.sources.mapNotNull { sourcesById[it]?.unsafeReason }.firstOrNull() ?: ""
                confirm = r to reason
            }
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
    ) {
        // The Screen header: title, then the actions on the right.
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            KitText(
                SearchCopy.title,
                type.heading,
                colors.text,
                Modifier.padding(start = MaglevSpacing.sm).weight(1f).semantics { heading() },
                MaglevTypeSize.xl,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            actions.onOpenBrowser?.let { openBrowser ->
                PressableScale(
                    onPress = openBrowser,
                    modifier = Modifier.padding(end = MaglevSpacing.xs).semantics { contentDescription = SearchCopy.openBrowser },
                ) { pressed ->
                    Row(
                        Modifier
                            .heightIn(min = MaglevTouch.min)
                            .background(if (pressed) colors.surfaceRaised else colors.surface, RoundedCornerShape(MaglevRadius.md))
                            .border(1.dp, colors.borderStrong, RoundedCornerShape(MaglevRadius.md))
                            .padding(horizontal = MaglevSpacing.md),
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        PixelIcon("network", size = 16.dp, color = colors.text)
                        KitText(SearchCopy.browser, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.md)
                    }
                }
            }
            actions.onOpenProviders?.let { openProviders ->
                val needsCheckOn = saved.needsCheck.any { it in saved.enabled }
                IconButton(
                    "filter",
                    SearchCopy.sourcesLabel(saved.enabled.size, needsCheckOn),
                    openProviders,
                    dot = needsCheckOn,
                )
            }
        }

        Column(Modifier.padding(horizontal = MaglevSpacing.lg)) {
            TextField(
                value = query,
                onValueChange = { query = it },
                leadingIcon = "search",
                clearable = true,
                clearLabel = SearchCopy.clearField,
                size = FieldSize.Lg,
                placeholder = SearchCopy.placeholder,
                accessibilityLabel = SearchCopy.fieldLabel,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
                keyboardActions =
                    KeyboardActions(
                        onSearch = {
                            if (trimmed.length >= MIN_QUERY) prefs.addRecent(query)
                            retryTick += 1
                            keyboard?.hide()
                        },
                    ),
                modifier = Modifier.onFocusChanged { focused = it.isFocused },
            )
            if (focused && idle && saved.recents.isNotEmpty()) {
                RecentsCard(
                    recents = saved.recents,
                    onSearch = { r ->
                        query = r
                        prefs.addRecent(r)
                        keyboard?.hide()
                    },
                    onRemove = { prefs.removeRecent(it) },
                    onClear = { prefs.clearRecents() },
                )
            }
        }

        Row(
            Modifier
                .horizontalScroll(rememberScrollState())
                .selectableGroup()
                .semantics { contentDescription = SearchCopy.categoryGroup }
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            for (c in categories) {
                Chip(CategoryCopy.label(c), selected = c == category, onPress = { prefs.update { it.copy(lastCategory = c) } }, role = ChipRole.Radio)
            }
        }

        if (notice != null) {
            Box(Modifier.padding(horizontal = MaglevSpacing.lg)) {
                Banner(notice?.title.orEmpty(), tone = notice?.tone ?: BannerTone.Info, body = notice?.body, onDismiss = { notice = null })
            }
        }

        Column(Modifier.weight(1f).padding(top = MaglevSpacing.sm)) {
            if (idle) {
                if (saved.enabled.isEmpty()) {
                    EmptyBlock(
                        icon = "search",
                        title = SearchCopy.noneOn,
                        body = SearchCopy.noneOnBody,
                        primary = actions.onOpenProviders?.let { EmptyBlockAction(SearchCopy.changeSources, it) },
                    )
                } else {
                    Column(
                        Modifier
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = MaglevSpacing.lg)
                            .padding(bottom = MaglevSpacing.xxxl),
                        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xxl),
                    ) {
                        val idleCopy = SearchCopy.idle(saved.enabled.size, offCount > 0)
                        EmptyBlock(
                            icon = "search",
                            title = idleCopy.first,
                            body = idleCopy.second,
                            primary = if (offCount > 0) actions.onOpenProviders?.let { EmptyBlockAction(SearchCopy.addSources, it) } else null,
                        )
                        Column(Modifier.fillMaxWidth()) {
                            Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
                            Row(
                                Modifier.fillMaxWidth().padding(top = MaglevSpacing.lg),
                                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                                verticalAlignment = Alignment.Top,
                            ) {
                                PixelIcon("shield", size = 16.dp, color = colors.textMuted)
                                KitText(SearchCopy.disclaimer, type.body, colors.textMuted, Modifier.weight(1f), MaglevTypeSize.xs)
                            }
                        }
                    }
                }
            } else if (failed) {
                EmptyBlock(
                    icon = "warning",
                    title = SearchCopy.unavailable,
                    body = SearchCopy.unavailableBody,
                    error = true,
                    primary = EmptyBlockAction(SearchCopy.retry, { retryTick += 1 }, icon = "retry"),
                )
            } else if (eligible.isEmpty()) {
                EmptyBlock(
                    icon = "search",
                    title = if (saved.enabled.isEmpty()) SearchCopy.noneOn else SearchCopy.noSource,
                    body = if (saved.enabled.isEmpty()) SearchCopy.noneOnBody else SearchCopy.noSourceBody,
                    primary = actions.onOpenProviders?.let { EmptyBlockAction(SearchCopy.changeSources, it) },
                )
            } else {
                SourcesSummary(
                    searching = searching,
                    answered = tally.answered,
                    total = if (total > 0) total else eligible.size,
                    shownCount = shown.size,
                    stopped = stopped,
                    srcLine = srcLine,
                    tally = tally,
                    hasResults = hasResults,
                    sort = saved.sort,
                    onStop = { session.stop() },
                    onNote = { unansweredOpen = true },
                    onWatch = actions.onWatch,
                    onSort = { sortOpen = true },
                )
                if (hasSizeFilter(sizeFilter)) {
                    Row(Modifier.padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs)) {
                        SizeFilterChip(sizeFilter, onRemove = { sizeFilter = SizeFilter() })
                    }
                }
                LazyColumn(
                    state = listState,
                    modifier =
                        Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .onSizeChanged {
                                viewportPx = it.height
                                if (highWater < it.height) highWater = it.height
                            },
                    contentPadding = PaddingValues(start = MaglevSpacing.lg, end = MaglevSpacing.lg, bottom = MaglevSpacing.xxxl),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    if (listData.isEmpty()) {
                        item(key = "empty") {
                            if (searching) {
                                SkeletonRows(SKELETON_FIRST_COUNT)
                            } else {
                                Column {
                                    if (showFix) {
                                        FixHintBanner(
                                            needsCheck = challenged.size,
                                            onFix = actions.onFixSources,
                                            onDismiss = { prefs.update { it.copy(fixHintDismissedAt = System.currentTimeMillis()) } },
                                        )
                                    }
                                    EmptyResults(
                                        update = update,
                                        answered = tally.answered,
                                        trimmed = trimmed,
                                        offCount = offCount,
                                        onRetry = { retryTick += 1 },
                                        onOpenProviders = actions.onOpenProviders,
                                    )
                                }
                            }
                        }
                    } else {
                        itemsIndexed(
                            listData,
                            key = { _, item ->
                                when (item) {
                                    SearchListItem.FixHint -> "fix-hint"
                                    is SearchListItem.Result -> item.result.infoHash
                                }
                            },
                        ) { _, item ->
                            when (item) {
                                SearchListItem.FixHint ->
                                    FixHintBanner(
                                        needsCheck = challenged.size,
                                        onFix = actions.onFixSources,
                                        onDismiss = { prefs.update { it.copy(fixHintDismissedAt = System.currentTimeMillis()) } },
                                    )
                                is SearchListItem.Result -> {
                                    val r = item.result
                                    SearchResultRow(
                                        result = r,
                                        added = r.infoHash in addedHashes,
                                        busy = r.infoHash in busyHashes,
                                        onOpen = { preview = r },
                                        onAdd = { requestAdd(r) },
                                        onFollow = actions.onFollow?.let { follow -> ({ follow(r) }) },
                                        nameLines = saved.resultNameLines,
                                        risky = riskySources(r.sources, sourcesById, saved.warnUnsafe),
                                        sourceName = nameOf,
                                    )
                                }
                            }
                        }
                        if (searching) item(key = "more") { SkeletonRows(SKELETON_MORE_COUNT) }
                    }
                }
            }
        }
    }

    UnansweredSheet(sources = if (unansweredOpen) missed else null, onClose = { unansweredOpen = false })
    SortFilterSheet(
        visible = sortOpen,
        onClose = { sortOpen = false },
        sort = saved.sort,
        onSortChange = { s ->
            prefs.update { it.copy(sort = s) }
            rankTick += 1
        },
        sources = sourceCounts,
        sourceName = nameOf,
        sourceFilter = sourceFilter,
        onSourceChange = { sourceFilter = it },
        sizeFilter = sizeFilter,
        onSizeFilterChange = { sizeFilter = it },
        hideNoShare = saved.hideDead,
        onHideNoShareChange = { hide -> prefs.update { it.copy(hideDead = hide) } },
        shownCount = shown.size,
        totalCount = update?.results?.size ?: 0,
        onReset = {
            sourceFilter = null
            sizeFilter = SizeFilter()
            prefs.update { it.copy(sort = SortKey.BEST, hideDead = true) }
            rankTick += 1
        },
    )
    val previewAdded = preview?.let { it.infoHash in addedHashes } == true
    ResultPreviewSheet(
        result = preview,
        onClose = { preview = null },
        onAdd = {
            val r = preview
            preview = null
            if (r != null) requestAdd(r)
        },
        added = previewAdded,
        linkKind =
            preview?.let {
                when {
                    it.directUrl != null && it.magnet.isEmpty() -> LinkKind.FILE
                    it.magnet.isNotEmpty() -> LinkKind.MAGNET
                    else -> null
                }
            },
        getLink = actions.getLink,
        sourceName = nameOf,
        onOpenPage = actions.onOpenUrl,
    )
    RiskySourceSheet(
        visible = confirm != null,
        reason = confirm?.second,
        onAddAnyway = {
            val r = confirm?.first
            confirm = null
            if (r != null) actions.onAdd?.invoke(r)
        },
        onCancel = { confirm = null },
    )
}

/** The recents card under the box: recent searches with remove, and Clear. */
@Composable
private fun RecentsCard(recents: List<String>, onSearch: (String) -> Unit, onRemove: (String) -> Unit, onClear: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Column(
        Modifier
            .padding(top = MaglevSpacing.sm)
            .fillMaxWidth()
            .background(colors.surface, shape)
            .border(1.dp, colors.border, shape)
            .semantics { contentDescription = SearchCopy.recentsLabel }
            .padding(bottom = MaglevSpacing.xs),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(start = MaglevSpacing.lg, end = MaglevSpacing.xs),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            KitText(SearchCopy.recent, type.bodyStrong, colors.textMuted, Modifier.weight(1f).semantics { heading() }, MaglevTypeSize.sm)
            Button(SearchCopy.clear, onClear, variant = ButtonVariant.Ghost, accessibilityLabel = SearchCopy.clearRecents)
        }
        for (r in recents) {
            Row(
                Modifier.fillMaxWidth().padding(start = MaglevSpacing.lg, end = MaglevSpacing.xs),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PressableScale(
                    onPress = { onSearch(r) },
                    modifier = Modifier.weight(1f).semantics { contentDescription = SearchCopy.searchRecent(r) },
                    shape = RoundedCornerShape(MaglevRadius.sm),
                ) {
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = MaglevTouch.min),
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        PixelIcon("clock", size = 16.dp, color = colors.textMuted)
                        KitText(r, type.body, colors.text, Modifier.weight(1f), MaglevTypeSize.base, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                IconButton("close", SearchCopy.removeRecent(r), { onRemove(r) }, size = 16.dp)
            }
        }
    }
}

/** The line over the results: searching (with Stop and the bar), or the count, note and tools. */
@Composable
private fun SourcesSummary(
    searching: Boolean,
    answered: Int,
    total: Int,
    shownCount: Int,
    stopped: Boolean,
    srcLine: SourceLine?,
    tally: SourceTally,
    hasResults: Boolean,
    sort: SortKey,
    onStop: () -> Unit,
    onNote: () -> Unit,
    onWatch: (() -> Unit)?,
    onSort: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val fontScale = LocalDensity.current.fontScale
    Column(
        Modifier.padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        if (searching) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                KitText(
                    SearchCopy.searchingLine(answered, total),
                    type.body,
                    colors.textMuted,
                    Modifier.weight(1f),
                    MaglevTypeSize.sm,
                )
                Button(SearchCopy.stop, onStop, variant = ButtonVariant.Ghost, accessibilityLabel = SearchCopy.stopSearching)
            }
            // The bar is a picture of the same numbers; a screen reader already has the line.
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(2.dp)
                    .background(colors.border)
                    .a11yHidden(),
            ) {
                val fraction = (answered.toFloat() / maxOf(1, total)).coerceIn(0f, 1f)
                Box(Modifier.fillMaxWidth(fraction).height(2.dp).background(colors.accent))
            }
        } else {
            val text: @Composable () -> Unit = {
                Column(Modifier.heightIn(min = MaglevTouch.min), verticalArrangement = Arrangement.Center) {
                    KitText(SearchCopy.countLine(shownCount, stopped), type.bodyStrong, colors.text, fontSize = MaglevTypeSize.md, maxLines = 1)
                    if (srcLine != null) {
                        PressableScale(
                            onPress = onNote,
                            modifier =
                                Modifier
                                    .heightIn(min = MaglevTouch.min)
                                    .semantics {
                                        contentDescription = "${resultsSummary(shownCount, tally, stopped)}. ${SearchCopy.showUnanswered}"
                                    },
                            shape = RoundedCornerShape(MaglevRadius.sm),
                        ) {
                            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs), verticalAlignment = Alignment.CenterVertically) {
                                KitText(
                                    srcLine.text,
                                    type.body,
                                    if (srcLine.bad) colors.danger else colors.textMuted,
                                    fontSize = MaglevTypeSize.sm,
                                    maxLines = 1,
                                )
                                PixelIcon("chevron-right", size = 16.dp, color = if (srcLine.bad) colors.danger else colors.textMuted)
                            }
                        }
                    }
                }
            }
            val tools: @Composable () -> Unit = {
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs), verticalAlignment = Alignment.CenterVertically) {
                    onWatch?.let { watch ->
                        Button(SearchCopy.watch, watch, icon = "alarm", variant = ButtonVariant.Ghost, accessibilityLabel = SearchCopy.watchHint)
                    }
                    if (hasResults) {
                        Button(SearchCopy.sortLabel(sort), onSort, icon = "sort", variant = ButtonVariant.Ghost, accessibilityLabel = SearchCopy.sortAction(sort))
                    }
                }
            }
            if (fontScale > 1.15f) {
                Column {
                    text()
                    tools()
                }
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f)) { text() }
                    tools()
                }
            }
        }
    }
}

/** No results yet: the reasons and their way out (skeletons are drawn by the list). */
@Composable
private fun EmptyResults(
    update: SearchUpdate?,
    answered: Int,
    trimmed: String,
    offCount: Int,
    onRetry: () -> Unit,
    onOpenProviders: (() -> Unit)?,
) {
    if (update != null && answered == 0) {
        EmptyBlock(
            icon = "warning",
            title = SearchCopy.noAnswer,
            body = SearchCopy.noAnswerBody,
            error = true,
            primary = EmptyBlockAction(SearchCopy.retry, onRetry, icon = "retry"),
        )
        return
    }
    val copy = SearchCopy.noResults(trimmed, offCount)
    EmptyBlock(
        icon = "search",
        title = copy.first,
        body = copy.second,
        primary = if (offCount > 0) onOpenProviders?.let { EmptyBlockAction(SearchCopy.turnOnMoreSources, it) } else null,
    )
}
