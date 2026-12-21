package com.maglev.engine.ui.screens.feeds

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.AddFeedResult
import com.maglev.engine.ui.data.Feed
import com.maglev.engine.ui.data.FeedItem
import com.maglev.engine.ui.data.FeedState
import com.maglev.engine.ui.data.FeedsSeen
import com.maglev.engine.ui.data.FeedsStore
import com.maglev.engine.ui.data.hostOf
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** A short-lived notice over the list; the RN's NoticeState, without the timer (the banner owns it). */
internal data class FeedsNotice(
    val tone: BannerTone,
    val title: String,
    val body: String? = null,
    val actionLabel: String? = null,
    val onAction: (() -> Unit)? = null,
    val durationMs: Long = 4_000,
)

/** The mobile-data confirm: the item and the line the sheet shows. */
internal data class MobileAsk(val item: FeedItem, val note: String)

/**
 * The engine actions an add needs. The host wires them (EngineHost on the IO dispatcher in the
 * app); the screen never reads the engine itself, so it compiles and reads the same without one.
 */
internal data class FeedsEngine(
    val add: suspend (String) -> Map<String, Any?>,
    val restart: suspend () -> Map<String, Any?>,
    val metered: suspend () -> Boolean,
)

/**
 * The Feeds tab (US03), the Compose port of app/(tabs)/feeds.tsx: the followed feeds as chips,
 * a list of their newest items, the empty, loading and error states, and the three sheets
 * (new feed, remove feed, mobile data).
 *
 * The data is [store] (the same kv keys the RN screen writes) and the pure rules are
 * FeedsLogic and FeedsSeen. [inList] is the torrent ids already in Transfers, so a row can show
 * done; [wifiOnly] is the saved Wi-Fi-only setting for the mobile-data ask.
 */
@Composable
internal fun FeedsScreen(
    navigation: ComposeNavigation,
    store: FeedsStore,
    engine: FeedsEngine,
    inList: Set<String> = emptySet(),
    wifiOnly: () -> Boolean = { false },
    now: () -> Long = System::currentTimeMillis,
) {
    val colors = MaglevTheme.colors
    val feeds by store.feeds.collectAsState()
    val seen by store.seen.collectAsState()
    val states by store.states.collectAsState()
    val scope = rememberCoroutineScope()

    var selected by rememberSaveable { mutableStateOf(ALL_FEEDS) }
    var newOpen by rememberSaveable { mutableStateOf(false) }
    var removing by remember { mutableStateOf<Feed?>(null) }
    var busyKey by remember { mutableStateOf<String?>(null) }
    var sessionAdded by remember { mutableStateOf<Set<String>>(emptySet()) }
    var notice by remember { mutableStateOf<FeedsNotice?>(null) }
    var mobileAsk by remember { mutableStateOf<MobileAsk?>(null) }

    fun load(feed: Feed) {
        scope.launch { store.load(feed) }
    }

    // The first visit loads every followed feed; the RN does the same in its mount effect.
    LaunchedEffect(Unit) {
        store.reload()
        for (feed in store.feeds.value.filter { store.states.value[it.id] == null }) {
            launch { store.load(feed) }
        }
    }

    // Keep the saved last ids (and so the tab badge) in step with what is loaded.
    LaunchedEffect(feeds, states, seen) { store.publishItemIds() }

    fun addItem(item: FeedItem, skipMobileAsk: Boolean = false) {
        val source = item.source ?: return
        scope.launch {
            val key = "${item.feedId}:${item.id}"
            val onlyWifi = wifiOnly()
            val note = FeedsLogic.mobileDataLine(engine.metered(), onlyWifi, item.sizeBytes)
            if (note != null && !onlyWifi && !skipMobileAsk) {
                mobileAsk = MobileAsk(item, note)
                return@launch
            }
            busyKey = key
            try {
                var result = engine.add(source)
                if (result["ok"] != true && result["code"] == "NOT_INITIALIZED") {
                    val restarted = engine.restart()
                    if (restarted["ok"] == true) result = engine.add(source)
                }
                when (val outcome = FeedsLogic.addOutcome(result)) {
                    AddOutcome.Added -> {
                        sessionAdded = sessionAdded + key
                        store.markSeen(listOf(item))
                        notice = FeedsNotice(
                            tone = BannerTone.Success,
                            title = FeedsCopy.addedTitle,
                            body = note,
                            actionLabel = FeedsCopy.view,
                            onAction = { navigation.open("/") },
                        )
                    }
                    AddOutcome.Duplicate -> {
                        sessionAdded = sessionAdded + key
                        notice = FeedsNotice(BannerTone.Info, FeedsCopy.alreadyInList)
                    }
                    is AddOutcome.Failed -> notice = FeedsNotice(BannerTone.Danger, outcome.title, outcome.body)
                }
            } finally {
                busyKey = null
            }
        }
    }

    val addFeed: suspend (String) -> String? = { raw ->
        val url = FeedsLogic.normalizeFeedUrl(raw)
        if (url == null) {
            FeedsCopy.invalidAddress
        } else {
            when (val result = store.add(url)) {
                AddFeedResult.Added -> {
                    selected = store.feeds.value.lastOrNull()?.id ?: ALL_FEEDS
                    newOpen = false
                    null
                }
                AddFeedResult.Duplicate -> FeedsCopy.alreadyFollowing
                is AddFeedResult.Failed -> result.message
            }
        }
    }

    FeedsPage {
        FeedsHeader()
        if (feeds.isEmpty()) {
            EmptyBlock(
                icon = "feeds",
                title = FeedsCopy.noneTitle,
                body = FeedsCopy.noneBody,
                primary = EmptyBlockAction(FeedsCopy.newFeed, { newOpen = true }, icon = "plus"),
                secondary = EmptyBlockAction(FeedsCopy.autoRules, { navigation.open("/settings/feeds") }),
            )
        } else {
            FeedsSummary(
                feeds = feeds.size,
                newCount = FeedsSeen.newCount(feeds, states, seen),
                onNewFeed = { newOpen = true },
            )
            FeedsActions(
                showMarkAll = FeedsSeen.newCount(feeds, states, seen) > 0,
                onMarkAll = {
                    store.markSeen(feeds.flatMap { feed -> states[feed.id]?.items.orEmpty() })
                },
                onRules = { navigation.open("/settings/feeds") },
            )
            FeedChips(feeds, selected, onSelect = { selected = it })
            val selectedFeed = if (selected == ALL_FEEDS) null else feeds.firstOrNull { it.id == selected }
            if (selectedFeed != null) {
                FeedBar(selectedFeed, onRemove = { removing = selectedFeed })
            }
            FeedsList(
                modifier = Modifier.weight(1f),
                feeds = feeds,
                states = states,
                seen = seen,
                selected = selected,
                sessionAdded = sessionAdded,
                inList = inList,
                busyKey = busyKey,
                now = now,
                notice = notice,
                onDismissNotice = { notice = null },
                onRetry = ::load,
                onAdd = { addItem(it) },
            )
        }
        NewFeedSheet(visible = newOpen, onClose = { newOpen = false }, onSubmit = addFeed)
        RemoveFeedSheet(
            feed = removing,
            onClose = { removing = null },
            onConfirm = { feed ->
                store.remove(feed)
                selected = ALL_FEEDS
                removing = null
            },
        )
        MobileDataSheet(
            ask = mobileAsk,
            onClose = { mobileAsk = null },
            onConfirm = {
                val item = mobileAsk?.item
                mobileAsk = null
                if (item != null) addItem(item, skipMobileAsk = true)
            },
        )
    }
}

/** The page frame: the theme's background and the tab's safe area (the tab bar owns the bottom). */
@Composable
private fun FeedsPage(content: @Composable ColumnScope.() -> Unit) {
    val colors = MaglevTheme.colors
    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .windowInsetsPadding(
                WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal),
            ),
        content = content,
    )
}

/** The 56 dp header with the screen's name; the tab bar is the way back. */
@Composable
private fun FeedsHeader() {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(
            FeedsCopy.title,
            type.heading,
            colors.text,
            Modifier.padding(start = MaglevSpacing.sm).semantics { heading() },
            MaglevTypeSize.xl,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** "3 feeds · 5 new" and the New feed button. The line is announced when it changes. */
@Composable
private fun FeedsSummary(feeds: Int, newCount: Int, onNewFeed: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = MaglevSpacing.lg)
            .padding(bottom = MaglevSpacing.sm),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(
            FeedsCopy.summary(feeds, newCount),
            type.mono,
            colors.textMuted,
            Modifier.weight(1f).padding(end = MaglevSpacing.sm).semantics { liveRegion = LiveRegionMode.Polite },
            MaglevTypeSize.md,
        )
        Button(FeedsCopy.newFeed, onNewFeed, icon = "plus")
    }
}

/** Mark all seen (only with new items) and the auto-download rules, stacked as the RN column is. */
@Composable
private fun FeedsActions(showMarkAll: Boolean, onMarkAll: () -> Unit, onRules: () -> Unit) {
    Column(Modifier.padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.xs)) {
        if (showMarkAll) Button(FeedsCopy.markAllSeen, onMarkAll, variant = ButtonVariant.Ghost)
        Button(FeedsCopy.autoRules, onRules, icon = "rule", variant = ButtonVariant.Ghost)
    }
}

/** The feed filter: one radio per followed feed, All first. */
@Composable
private fun FeedChips(feeds: List<Feed>, selected: String, onSelect: (String) -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .selectableGroup()
            .semantics { contentDescription = FeedsCopy.chipsLabel }
            .padding(horizontal = MaglevSpacing.lg)
            .padding(bottom = MaglevSpacing.sm),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Chip(FeedsCopy.all, selected = selected == ALL_FEEDS, onPress = { onSelect(ALL_FEEDS) }, role = ChipRole.Radio)
        for (feed in feeds) {
            Chip(feed.name, selected = selected == feed.id, onPress = { onSelect(feed.id) }, role = ChipRole.Radio)
        }
    }
}

/** Under the chips when one feed is selected: its host and the way to unfollow it. */
@Composable
private fun FeedBar(feed: Feed, onRemove: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = MaglevSpacing.lg)
            .padding(bottom = MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(
            hostOf(feed.url),
            type.mono,
            colors.textMuted,
            Modifier.weight(1f).padding(end = MaglevSpacing.md),
            MaglevTypeSize.sm,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Button(FeedsCopy.removeFeed, onRemove, variant = ButtonVariant.Danger)
    }
}

/** The list of items with the notices and error banners above them, and the empty states. */
@Composable
private fun FeedsList(
    modifier: Modifier,
    feeds: List<Feed>,
    states: Map<String, FeedState>,
    seen: Map<String, List<String>>,
    selected: String,
    sessionAdded: Set<String>,
    inList: Set<String>,
    busyKey: String?,
    now: () -> Long,
    notice: FeedsNotice?,
    onDismissNotice: () -> Unit,
    onRetry: (Feed) -> Unit,
    onAdd: (FeedItem) -> Unit,
) {
    val items = FeedsLogic.visibleItems(feeds, selected, states)
    val errored = FeedsLogic.erroredFeeds(feeds, states)
    val loadingAny = FeedsLogic.loadingAny(feeds, selected, states)
    val byId = remember(feeds) { feeds.associateBy { it.id } }
    val stamp = now()
    LazyColumn(
        modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = MaglevSpacing.lg, end = MaglevSpacing.lg, bottom = MaglevSpacing.xxxl),
    ) {
        if (notice != null) {
            item(key = "notice") { NoticeBanner(notice, onDismissNotice) }
        }
        items(errored, key = { "error-${it.id}" }) { feed ->
            Box(Modifier.padding(bottom = MaglevSpacing.sm)) {
                Banner(
                    tone = BannerTone.Danger,
                    title = FeedsCopy.loadFailed(feed.name),
                    body = states[feed.id]?.error,
                    actionLabel = FeedsCopy.retry,
                    onAction = { onRetry(feed) },
                    actionBeside = true,
                )
            }
        }
        if (items.isEmpty()) {
            item(key = "empty") {
                when {
                    loadingAny -> SkeletonRows()
                    errored.isNotEmpty() -> Unit
                    else -> EmptyBlock(icon = "feeds", title = FeedsCopy.nothingNewTitle, body = FeedsCopy.nothingNewBody)
                }
            }
        } else {
            items(items, key = { "${it.feedId}:${it.id}" }) { item ->
                FeedItemRow(
                    item = item,
                    feedName = byId[item.feedId]?.name.orEmpty(),
                    isNew = FeedsSeen.isNew(seen, item),
                    added = FeedsLogic.isAdded(sessionAdded, inList, item),
                    busy = busyKey == "${item.feedId}:${item.id}",
                    now = stamp,
                    onAdd = { onAdd(item) },
                )
            }
        }
    }
}

/** A notice that clears itself after its duration, or on its dismiss or action. */
@Composable
internal fun NoticeBanner(notice: FeedsNotice, onDismiss: () -> Unit) {
    LaunchedEffect(notice) {
        delay(notice.durationMs)
        onDismiss()
    }
    Banner(
        tone = notice.tone,
        title = notice.title,
        body = notice.body,
        actionLabel = notice.actionLabel,
        onAction = notice.onAction?.let { action ->
            {
                action()
                onDismiss()
            }
        },
        onDismiss = onDismiss,
    )
}
