package com.maglev.engine.ui.screens.add.links

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.share.LinkFinder
import com.maglev.engine.share.LinkFinder.FoundKind
import com.maglev.engine.share.LinkFinder.FoundLink
import com.maglev.engine.ui.data.AddLinksHost
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SelectionRow
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.navigation.LocalRouteContext
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The icon a kind draws (add-links.tsx ICONS). */
private fun iconOf(kind: FoundKind): String = when (kind) {
    FoundKind.TORRENT, FoundKind.HASH, FoundKind.TORRENT_FILE -> "magnet"
    FoundKind.VIDEO -> "file-video"
    FoundKind.STREAM -> "stream"
    FoundKind.FILE -> "file"
    FoundKind.LINK -> "link"
    FoundKind.PLAYLIST -> "queue"
    FoundKind.OWN_NETWORK -> "network"
    FoundKind.UNSUPPORTED -> "warning"
}

/**
 * Review links (US08): `app/add-links.tsx`. The text was already read into a list of links; the
 * person ticks what to add, and Add hands the ticked links to the batch queue in the engine, which
 * keeps going when this screen is gone.
 *
 * The list arrives from a shared text file (`file` param, taken once) or an in-app batch
 * (`batch` param). The rows, counts, filters, cap, options and Add are the RN screen's; the
 * parsing is [LinkFinder] (the one Kotlin twin) and the decisions are [LinkBatchLogic].
 */
@Composable
internal fun AddLinksScreen(navigation: ComposeNavigation, host: AddLinksHost) {
    val route = LocalRouteContext.current
    val params = route.params
    val transfers by host.transfers.collectAsState()
    val settings by host.settings.collectAsState()
    val storage by host.storage.collectAsState()
    val scope = rememberCoroutineScope()

    var links by remember { mutableStateOf<List<FoundLink>?>(null) }
    var emptyWhy by remember { mutableStateOf<String?>(null) }
    var taken by remember { mutableStateOf<String?>(null) }
    var ticked by remember { mutableStateOf<Set<String>?>(null) }
    var filter by remember { mutableStateOf(LinkFilter.ALL) }
    var adding by remember { mutableStateOf(false) }
    var addError by remember { mutableStateOf<String?>(null) }
    var addStopped by remember { mutableStateOf(false) }
    var optionsOpen by remember { mutableStateOf(false) }
    var quality by remember { mutableStateOf<String?>(null) }
    var paused by remember { mutableStateOf(false) }
    var savePick by remember { mutableStateOf<SaveChoice?>(null) }

    val file = params["file"].orEmpty()
    val batch = params["batch"].orEmpty()
    val via = params["via"]?.takeIf { it.isNotEmpty() }

    // A second share while this screen is open arrives as new params on the same screen: it must replace the list
    // (and be read, so its file is not left behind), not be ignored.
    LaunchedEffect(file, batch) {
        val token = "$file|$batch"
        if (taken == token) return@LaunchedEffect
        val first = taken == null
        taken = token
        if (!first) {
            links = null
            emptyWhy = null
            ticked = null
            filter = LinkFilter.ALL
            addError = null
            addStopped = false
        }
        if (file.isEmpty()) {
            val text = host.takeBatchText(batch)
            links = if (text == null) emptyList() else LinkFinder.find(text, host::isVideo, host::isPlaylist, host::isOwnNetwork)
            return@LaunchedEffect
        }
        val text = withContext(Dispatchers.IO) { if (isSafeShareId(file)) host.takeShareText(file) else null }
        when {
            text == null -> {
                emptyWhy = AddLinksCopy.shareGone
                links = emptyList()
            }
            text.length > LinkFinder.MAX_TEXT_BYTES -> {
                emptyWhy = AddLinksCopy.fileTooBig
                links = emptyList()
            }
            else -> links = LinkFinder.find(text, host::isVideo, host::isPlaylist, host::isOwnNetwork)
        }
    }

    val close: () -> Unit = {
        if (navigation.canGoBack()) navigation.back() else navigation.dismissTo(Href.Path("/"))
    }

    // A download service is a privacy choice made for magnets: this list never sends one to peers behind it.
    val serviceOn = if (via != null) via != "maglev" else effectiveDebridDefault(settings.debridEnabled, settings.debridDownloadWith) != "maglev"
    val haveKeys = remember(links, transfers) {
        matchTransfers(
            links ?: emptyList(),
            transfers.torrents.map { it.id },
            transfers.downloads.map { DownloadFact(it.state, it.pageUrl, it.urlDisplay) },
        )
    }
    val rows = remember(links, haveKeys, serviceOn) { linkRows(links ?: emptyList(), haveKeys, serviceOn) }
    val tickedNow = remember(rows, ticked) { ticked ?: firstTicked(rows) }
    val n = tickedNow.size
    val inTransfers = rows.count { it.have }
    val cantAdd = rows.count { !it.canTick }
    val shown = remember(rows, filter, tickedNow) { shownRows(rows, filter, tickedNow) }
    val pickedRows = remember(rows, tickedNow) { rows.filter { it.link.key in tickedNow } }
    val hasVideo = pickedRows.any { it.link.kind == FoundKind.VIDEO || it.link.kind == FoundKind.STREAM }
    val chosen = quality ?: defaultPlaylistQuality(settings.streamQuality, settings.videoType)

    val root = saveRoot(storage?.path ?: settings.defaultStoragePath, settings.downloadFolderMode)
    val rootDisplay = settings.downloadFolderName ?: storage?.path ?: settings.defaultStoragePath
    val saveCtx = remember(root, settings.sortByTypeEnabled, settings.sortFolders) {
        SaveContext(root, settings.sortByTypeEnabled, settings.sortFolders)
    }
    val choice = remember(savePick, settings.sortByTypeEnabled) { effectiveChoice(savePick, settings.sortByTypeEnabled) }
    val preview = remember(choice, rootDisplay, settings.sortFolders) {
        saveCardPreview(choice, rootDisplay, settings.sortFolders, batch = true)
    }
    val optionsLine = AddLinksCopy.optionsRow(preview.destination, videosPart(hasVideo, chosen), paused)
    val metered = remember { host.isMetered() }
    val mobileNote = AddLinksCopy.mobileDataCountLine(metered, settings.wifiOnly, n)

    fun add() {
        if (adding || pickedRows.isEmpty()) return
        adding = true
        addError = null
        addStopped = false
        val entries = buildQueueEntries(pickedRows.map { it.link })
        val spec = queueRequest(
            entries = entries,
            quality = chosen,
            folder = queueFolder(choice, saveCtx)?.folder,
            paused = paused,
            audioFormat = settings.audioFormat,
            audioQuality = settings.audioQuality,
            mp3Bitrate = settings.mp3Bitrate,
        )
        scope.launch {
            val res = withContext(Dispatchers.IO) {
                try {
                    host.startQueue(spec)
                } catch (_: Throwable) {
                    null
                }
            }
            adding = false
            if (res == null || res["ok"] != true) {
                val code = res?.get("code") as? String
                if (isEngineStopped(code, res?.get("engineStopped") as? Boolean)) {
                    addStopped = true
                    addError = engineStoppedBody(code, res?.get("message") as? String)
                } else {
                    addError = AddLinksCopy.saveFailed
                }
                return@launch
            }
            adding = false
            // The batch's row in Transfers says it is adding; this screen has nothing left to show.
            navigation.dismissTo(Href.Path("/"))
        }
    }

    LinksPage(title = AddLinksCopy.title, onBack = close) {
        when {
            links == null -> Unit
            links!!.isEmpty() ->
                EmptyBlock(icon = "link", title = emptyWhy ?: AddLinksCopy.noneFound)
            else -> {
                Summary(
                    count = rows.size,
                    ticked = n,
                    inTransfers = inTransfers,
                    cantAdd = cantAdd,
                    filter = filter,
                    onFilter = { filter = it },
                    onSelectAll = { ticked = selectAllKeys(rows) },
                    onClear = { ticked = emptySet() },
                    overCap = links!!.size > LinkFinder.MAX_LINKS,
                )
                LazyColumn(Modifier.weight(1f)) {
                    items(shown, key = { it.link.key }) { row ->
                        val on = row.canTick && row.link.key in tickedNow
                        Column {
                            SelectionRow(
                                checked = on,
                                onChange = { value -> ticked = toggleTicked(tickedNow, row.link.key, value) },
                                accessibilityLabel = rowA11yLabel(row.link, row.line),
                                leading = { PixelIcon(iconOf(row.link.kind), size = 20.dp, color = MaglevTheme.colors.textMuted) },
                                title = rowTitle(row.link),
                                titleMono = true,
                                titleLines = 1,
                                subtitle = row.line,
                                hideCheckbox = !row.canTick,
                                disabled = !row.canTick,
                                modifier = Modifier.heightIn(min = 64.dp),
                            )
                            Box(Modifier.fillMaxWidth().height(1.dp).background(MaglevTheme.colors.border))
                        }
                    }
                }
                Footer(
                    mobileNote = mobileNote,
                    addError = addError,
                    addStopped = addStopped,
                    optionsLine = optionsLine,
                    adding = adding,
                    onOptions = { optionsOpen = true },
                    onStartEngine = {
                        scope.launch {
                            val ok = withContext(Dispatchers.IO) { host.restartEngine() }
                            if (ok) add()
                        }
                        Unit
                    },
                    addLabel = if (n > 0) AddLinksCopy.add(n) else AddLinksCopy.addNone,
                    addEnabled = n > 0 && !adding,
                    onAdd = ::add,
                )
                AddLinksOptions(
                    visible = optionsOpen,
                    onClose = { optionsOpen = false },
                    saveDestination = preview.destination,
                    saveNote = preview.note,
                    choice = choice,
                    onChoice = { savePick = it },
                    offerDefault = queueFolder(SaveChoice.Default, saveCtx) != null,
                    sortEnabled = settings.sortByTypeEnabled,
                    sortFolders = settings.sortFolders,
                    savedFolders = settings.savedFolders,
                    hasVideo = hasVideo,
                    quality = chosen,
                    onQuality = { quality = it },
                    paused = paused,
                    onPaused = { paused = it },
                    adding = adding,
                )
            }
        }
    }
}

/** The page: a 56 dp header with Back and the title, then the screen's own content. */
@Composable
private fun LinksPage(title: String, onBack: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(icon = "back", accessibilityLabel = "Go back", onPress = onBack)
            KitText(
                title,
                type.heading,
                colors.text,
                Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
                MaglevTypeSize.xl,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        content()
    }
}

/** The counts, the three filters, Select all / Clear and the cap warning, above the list. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Summary(
    count: Int,
    ticked: Int,
    inTransfers: Int,
    cantAdd: Int,
    filter: LinkFilter,
    onFilter: (LinkFilter) -> Unit,
    onSelectAll: () -> Unit,
    onClear: () -> Unit,
    overCap: Boolean,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = MaglevSpacing.lg)
            .padding(bottom = MaglevSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        KitText(countsLine(count, ticked, inTransfers, cantAdd), type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
        Column(
            Modifier.selectableGroup().semantics { contentDescription = AddLinksCopy.filterLabel },
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                FilterChip(AddLinksCopy.filterAll, filter == LinkFilter.ALL) { onFilter(LinkFilter.ALL) }
                FilterChip(AddLinksCopy.filterTicked, filter == LinkFilter.TICKED) { onFilter(LinkFilter.TICKED) }
                FilterChip(AddLinksCopy.filterNotTicked, filter == LinkFilter.NOT_TICKED) { onFilter(LinkFilter.NOT_TICKED) }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(AddLinksCopy.selectAll, onSelectAll, variant = ButtonVariant.Secondary, compact = true, modifier = Modifier.weight(1f))
            Button(AddLinksCopy.clear, onClear, variant = ButtonVariant.Secondary, compact = true, modifier = Modifier.weight(1f))
        }
        if (overCap) Banner(title = AddLinksCopy.capNote(LinkFinder.MAX_LINKS), tone = BannerTone.Warning)
    }
    Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
}

@Composable
private fun FilterChip(label: String, selected: Boolean, onPress: () -> Unit) {
    Chip(label = label, selected = selected, onPress = onPress, role = ChipRole.Radio)
}

/** The bottom bar: the mobile-data note, the add's error, the options row and Add. */
@Composable
private fun Footer(
    mobileNote: String?,
    addError: String?,
    addStopped: Boolean,
    optionsLine: String,
    adding: Boolean,
    onOptions: () -> Unit,
    onStartEngine: () -> Unit,
    addLabel: String,
    addEnabled: Boolean,
    onAdd: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(Modifier.fillMaxWidth().background(colors.bg)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        Column(
            Modifier.fillMaxWidth().padding(MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            if (mobileNote != null) Banner(title = mobileNote, tone = BannerTone.Info)
            if (addError != null) {
                if (addStopped) {
                    Banner(
                        title = AddLinksCopy.engineStoppedTitle,
                        body = addError,
                        tone = BannerTone.Danger,
                        actionLabel = AddLinksCopy.startEngine,
                        onAction = onStartEngine,
                        actionBeside = true,
                    )
                } else {
                    Banner(title = addError, tone = BannerTone.Danger)
                }
            }
            PressableScale(
                onPress = onOptions,
                enabled = !adding,
                haptic = MaglevHaptic.Tap,
                modifier = Modifier.fillMaxWidth().semantics { contentDescription = optionsLine },
            ) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = MaglevTouch.min),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    KitText(
                        optionsLine,
                        type.body,
                        colors.text,
                        Modifier.weight(1f).a11yHidden(),
                        MaglevTypeSize.md,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    PixelIcon("chevron-right", size = 20.dp, color = colors.textMuted)
                }
            }
            Button(addLabel, onAdd, size = ButtonSize.Lg, fullWidth = true, disabled = !addEnabled, loading = adding)
        }
    }
}

/** The saved default as the screens read it: with the debrid switch off it is always direct (utils/debridAdd.ts effectiveDefault). */
internal fun effectiveDebridDefault(enabled: Boolean, downloadWith: String): String = if (enabled) downloadWith else "maglev"
