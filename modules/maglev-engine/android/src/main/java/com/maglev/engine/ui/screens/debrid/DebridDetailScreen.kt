package com.maglev.engine.ui.screens.debrid

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.TransfersStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.ProgressTone
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.testTagIf
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Debrid · Detail (app/debrid/[id].tsx): one torrent sent to a debrid service.
 *
 * Everything shown comes from the engine's snapshot through the one [TransfersStore] and the
 * saved accounts the host passes in; the actions go out through [DebridDetailHost], and the
 * screen never keeps its own copy of a job. Same copy, sections, order, states and
 * accessibility as the React Native page.
 */
@Composable
internal fun DebridDetailScreen(
    id: String?,
    navigation: ComposeNavigation,
    transfers: TransfersStore,
    host: DebridDetailHost,
    accounts: List<DebridAccountInfo> = emptyList(),
) {
    val state by transfers.state.collectAsState()
    val page = debridDetailState(id, state.debridJobs, state.downloads, state.listsLive)
    val goBack: () -> Unit = {
        if (navigation.canGoBack()) {
            navigation.back()
        } else {
            navigation.replace(Href.Path("/"))
        }
    }

    when (page) {
        is DebridDetailState.Loading ->
            DebridPage(title = DebridDetailCopy.transferTitle, onBack = goBack) {
                KitText(
                    DebridDetailCopy.loading,
                    MaglevTheme.type.body,
                    MaglevTheme.colors.textMuted,
                    Modifier.padding(MaglevSpacing.lg),
                    MaglevTypeSize.md,
                )
            }
        is DebridDetailState.Missing ->
            DebridPage(title = DebridDetailCopy.transferTitle, onBack = goBack) {
                EmptyBlock(
                    icon = "warning",
                    error = true,
                    title = DebridDetailCopy.missingTitle,
                    body = DebridDetailCopy.missingBody,
                    primary = EmptyBlockAction(DebridDetailCopy.back, onPress = goBack),
                )
            }
        is DebridDetailState.Ready ->
            // One identity per job: the picked files and the open sheets never carry over to another.
            key(page.row.job.id) {
                DebridDetailBody(
                    row = page.row,
                    goBack = goBack,
                    host = host,
                    accounts = accounts,
                )
            }
    }
}

/** The page frame: a 56 dp header (back, an optional title, actions) over a body on the background. */
@Composable
private fun DebridPage(
    onBack: () -> Unit,
    title: String? = null,
    testID: String? = null,
    actions: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaglevTheme.colors
    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom))
            .testTagIf(testID),
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(icon = "back", accessibilityLabel = "Go back", onPress = onBack)
            if (title != null) {
                KitText(
                    title,
                    MaglevTheme.type.heading,
                    colors.text,
                    Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
                    MaglevTypeSize.xl,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            } else {
                Box(Modifier.weight(1f))
            }
            actions?.invoke()
        }
        content()
    }
}

@Composable
private fun DebridDetailBody(
    row: DebridJobRow,
    goBack: () -> Unit,
    host: DebridDetailHost,
    accounts: List<DebridAccountInfo>,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val job = row.job
    val scope = rememberCoroutineScope()
    val choosing = job.phase == "choose"
    val stopped = stoppedPhase(job.phase)
    val freePlan = freePlan(accounts, job.service)
    val errorCopy = debridErrorBanner(job, freePlan)
    val status = debridStatus(row, formatEta(if (job.phase == "downloading") debridTotals(job, row.children).eta else -1))
    val bar = debridBar(row)
    val pct = debridPercent(debridProgress(row))
    val percent = progressText(pct, bar.indeterminate, job.phase, stopped)
    val allActions = debridActions(row)
    val done = doneOne(row)
    val buttons = screenButtons(allActions, done)
    val header = headerAction(allActions)
    val archiveLine = if (job.phase == "done") debridArchiveLine(job) else null
    val removeNote = debridRemoveNote(job.service, job.phase, job.addedByMaglev)
    val childById = remember(row.children) { row.children.associateBy { it.id } }

    var moreOpen by remember { mutableStateOf(false) }
    var removeOpen by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var picked by remember { mutableStateOf<Set<Int>>(emptySet()) }

    // The file browser's own state (useFileBrowser): folder, search, Show chip and sort.
    var dir by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var show by remember { mutableStateOf<ShowKind?>(null) }
    var sort by remember { mutableStateOf(DEFAULT_FILE_SORT) }
    var searchOpen by remember { mutableStateOf(false) }
    var sortOpen by remember { mutableStateOf(false) }

    val treeFiles = remember(job.files) { job.files.mapIndexed { i, f -> TreeFile(i, f.path, f.size ?: 0) } }
    val tree = remember(treeFiles) { buildTree(treeFiles) }
    val view = remember(tree, dir, query, show, sort) { buildView(tree, FileViewOptions(dir, query, show, sort)) }
    // A Show chip can empty the folder being looked at: the view stands in a folder above, make that the real place.
    LaunchedEffect(view.flat, view.dir) { if (!view.flat && dir != view.dir) dir = view.dir }
    val canGoUp = dir.isNotEmpty() && !view.flat
    BackHandler(enabled = canGoUp && choosing) { dir = parentDir(dir) }

    // Every file starts picked: "Download all" is one tap, and the user takes away what they don't want.
    val choiceKey = if (choosing) "${job.id}:${job.files.joinToString("|") { it.key }}" else ""
    LaunchedEffect(choiceKey) {
        if (choiceKey.isNotEmpty()) picked = job.files.indices.toSet()
    }
    // The file list slides in as it arrives (useArrival): only rows that mount in the first second.
    var fresh by remember { mutableStateOf(false) }
    LaunchedEffect(choosing, job.files.size) {
        if (choosing && job.files.isNotEmpty()) {
            fresh = true
            delay(1000)
            fresh = false
        }
    }

    val notify = host::notify
    fun run(kind: DebridActionKind) {
        if (busy) return
        if (kind == DebridActionKind.Remove) {
            host.haptic("warn")
            removeOpen = true
            return
        }
        scope.launch {
            busy = true
            // A host that throws must not leave the page spinning forever.
            val res = try { host.runAction(job.id, kind) } finally { busy = false }
            if (!res.ok) {
                notify(debridFailText(res.code, job.service))
            } else if (kind == DebridActionKind.Maglev) {
                // The torrent is Maglev's now: say so, and leave the page that has nothing left to show.
                notify(DebridDetailCopy.handedToMaglev)
                goBack()
            }
        }
    }

    val sizesKnown = job.files.all { it.size != null }
    val totalBytes = job.files.sumOf { it.size ?: 0L }
    val pickedBytes = job.files.filterIndexed { i, _ -> i in picked }.sumOf { it.size ?: 0L }
    val sized = sizedBytes(row.children)

    DebridPage(
        onBack = goBack,
        testID = "debrid-page",
        actions = {
            if (header != null) {
                IconButton(icon = header.icon, accessibilityLabel = header.label, onPress = { run(header.kind) })
            }
            IconButton(
                icon = "more",
                accessibilityLabel = DebridDetailCopy.moreOptions,
                onPress = { moreOpen = true },
            )
        },
    ) {
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(start = MaglevSpacing.lg, end = MaglevSpacing.lg, bottom = MaglevSpacing.xxxl),
        ) {
            item(key = "header") {
                Column {
                    // The name and the service line.
                    Column(Modifier.padding(top = MaglevSpacing.xs, bottom = MaglevSpacing.md), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                        DebridLongName(
                            name = job.name.ifEmpty { DebridDetailCopy.torrentFallback },
                            accessibilityLabel = "${job.name}, ${status.text}",
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs), verticalAlignment = Alignment.CenterVertically) {
                            PixelIcon("cloud", size = 16.dp, color = colors.textMuted)
                            KitText(DebridRowCopy.via(job.service), type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                        }
                    }

                    DebridProgressCard(
                        badge = status.lead,
                        tint = statusToneColor(status.tone),
                        percent = percent,
                        progress = bar.progress,
                        indeterminate = bar.indeterminate,
                        tone = bar.tone,
                        barLabel = DEBRID_BAR_LABEL,
                        accessibilityLabel = progressAccessibilityLabel(status.lead, bar.indeterminate, pct),
                    )

                    if (job.phase == "ask") {
                        Block {
                            Banner(
                                title = DebridRowCopy.ask(job.service),
                                body = DebridDetailCopy.askBody(job.service),
                                tone = BannerTone.Info,
                            )
                        }
                    } else if (errorCopy != null) {
                        Block {
                            Banner(title = errorCopy.title, body = errorCopy.body, tone = BannerTone.Danger)
                        }
                    }
                    if (job.retryAtMs != null && job.errorCode == "DEBRID_UNAVAILABLE" && errorCopy == null) {
                        KitText(
                            DebridRowCopy.notAnswering(job.service, job.retryAtMs, System.currentTimeMillis()),
                            type.body,
                            colors.textMuted,
                            Modifier.padding(bottom = MaglevSpacing.md),
                            MaglevTypeSize.md,
                        )
                    }
                    if (archiveLine != null) {
                        KitText(archiveLine, type.body, colors.textMuted, Modifier.padding(bottom = MaglevSpacing.md), MaglevTypeSize.md)
                    }
                    if (job.stillOnService) {
                        Block {
                            val site = DEBRID_SITES[job.service]
                            Banner(
                                title = DebridDetailCopy.stillOnService(job.service),
                                tone = BannerTone.Warning,
                                actionLabel = if (site != null) DebridDetailCopy.openService(job.service) else null,
                                onAction = site?.let { url -> { host.openUrl(url) } },
                            )
                        }
                    }

                    if (buttons.isNotEmpty()) {
                        Column(Modifier.padding(bottom = MaglevSpacing.md), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                            buttons.forEachIndexed { i, action ->
                                Button(
                                    label = action.label,
                                    onPress = { run(action.kind) },
                                    icon = action.icon,
                                    variant = if (i == 0) ButtonVariant.Primary else ButtonVariant.Secondary,
                                    size = if (job.phase == "done" && i == 0) ButtonSize.Lg else ButtonSize.Md,
                                    fullWidth = true,
                                    disabled = busy,
                                )
                            }
                            if (done) {
                                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                                    Button(
                                        label = debridActionLabel(DebridActionKind.Share, job.service),
                                        onPress = { run(DebridActionKind.Share) },
                                        icon = "share",
                                        variant = ButtonVariant.Secondary,
                                        fullWidth = true,
                                        disabled = busy,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Button(
                                        label = debridActionLabel(DebridActionKind.OpenFolder, job.service),
                                        onPress = { run(DebridActionKind.OpenFolder) },
                                        icon = "folder",
                                        variant = ButtonVariant.Secondary,
                                        fullWidth = true,
                                        disabled = busy,
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            }
                        }
                    }

                    SectionHeader(DebridDetailCopy.filesHeading)
                    if (choosing && job.files.isNotEmpty()) {
                        Column {
                            KitText(
                                DebridDetailCopy.chooseHint,
                                type.body,
                                colors.textMuted,
                                Modifier.padding(bottom = MaglevSpacing.md),
                                MaglevTypeSize.md,
                            )
                            DebridFilesBar(
                                title = filesBarTitle(picked.size, pickedBytes, totalBytes, job.files.size, sizesKnown),
                                subtitle = filesBarSubtitle(picked.size, job.files.size, sizesKnown),
                                boxState = tickState(view.visible.map { it.index }, picked),
                                boxLabel = filesBarBoxLabel(view.filtering, !view.flat && view.dir.isNotEmpty(), dirName(view.dir), tickState(view.visible.map { it.index }, picked)),
                                onBox = {
                                    host.haptic("select")
                                    picked = toggleFiles(picked, view.visible.map { it.index })
                                },
                                boxEnabled = view.visible.isNotEmpty(),
                                canSearch = job.files.size > 1,
                                searchOpen = searchOpen,
                                onToggleSearch = {
                                    searchOpen = !searchOpen
                                    if (!searchOpen) query = ""
                                },
                                onOpenSort = { sortOpen = true },
                                sortActive = show != null || sort.key != DEFAULT_FILE_SORT.key || sort.descending,
                                query = query,
                                onQuery = { query = it },
                                matchLine = filesBarMatchLine(view.filtering, query.trim().isNotEmpty(), !view.flat && view.dir.isNotEmpty(), view.visible.size, view.matched.size, show),
                                onClearFilter = {
                                    query = ""
                                    show = null
                                    searchOpen = false
                                },
                            )
                        }
                    }
                }
            }

            if (choosing) {
                itemsIndexed(view.rows, key = { _, r -> fileRowKey(r) }) { i, fileRow ->
                    when (fileRow) {
                        is FileRow.Up -> DebridUpRow(parentName = dirName(fileRow.parent), onPress = { dir = parentDir(dir) })
                        is FileRow.Folder -> {
                            val ticked = tickTotals(fileRow.node.all, picked)
                            val kindsNoun = show?.let { DebridFolderCopy.kindNoun(it) }
                            val line = folderLine(fileRow.node.bytes, ticked.first, ticked.second, fileRow.node.all.size, sizesKnown, kindsNoun)
                            DebridFolderRow(
                                name = fileRow.node.name,
                                line = line.line,
                                state = tickState(fileRow.node.all.map { it.index }, picked),
                                onToggle = {
                                    host.haptic("select")
                                    picked = toggleFiles(picked, fileRow.node.all.map { it.index })
                                },
                                onPress = { dir = fileRow.node.path },
                                accessibilityLabel = folderSpoken(fileRow.node.name, fileRow.node.all.size, ticked.first, null, kindsNoun),
                                boxLabel = DebridFolderCopy.tickFolder(fileRow.node.name),
                                arrivalIndex = if (fresh) i else null,
                            )
                        }
                        is FileRow.File -> DebridAddFileRow(
                            file = fileRow.file,
                            label = fileRow.label,
                            checked = fileRow.file.index in picked,
                            onToggle = { index, next ->
                                picked = if (next) picked + index else picked - index
                            },
                            arrivalIndex = if (fresh) i else null,
                            sizeKnown = job.files.getOrNull(fileRow.file.index)?.size != null,
                        )
                    }
                }
            } else {
                items(job.files, key = { it.key }) { file ->
                    val child = file.downloadId?.let { childById[it] }
                    DebridFileLineRow(
                        line = fileLine(file, child),
                        onOpen = host::openDownload,
                    )
                }
            }

            if ((choosing && view.rows.isEmpty()) || (!choosing && job.files.isEmpty())) {
                item(key = "empty") {
                    KitText(DebridDetailCopy.noFiles, type.body, colors.textMuted, Modifier.padding(vertical = MaglevSpacing.md), MaglevTypeSize.md)
                }
            }

            if (choosing && job.files.isNotEmpty()) {
                item(key = "footer") {
                    Button(
                        label = DebridDetailCopy.chooseStart(picked.size, formatBytes(pickedBytes)),
                        onPress = {
                            if (picked.isEmpty() || busy) return@Button
                            scope.launch {
                                busy = true
                                val all = picked.size == job.files.size
                                val keys = if (all) null else job.files.filterIndexed { i, _ -> i in picked }.map { it.key }
                                val res = try { host.chooseFiles(job.id, keys) } finally { busy = false }
                                if (!res.ok) notify(debridFailText(res.code, job.service))
                            }
                        },
                        size = ButtonSize.Lg,
                        fullWidth = true,
                        loading = busy,
                        disabled = picked.isEmpty(),
                        modifier = Modifier.padding(top = MaglevSpacing.sm),
                    )
                }
            }
        }

        Sheet(visible = moreOpen, onClose = { moreOpen = false }, title = job.name.ifEmpty { DebridDetailCopy.torrentFallback }) {
            if (choosing) {
                ListRow(title = DebridDetailCopy.chooseTitle, icon = "file", onPress = { moreOpen = false })
            }
            ListRow(
                title = DebridDetailCopy.copyMagnet,
                icon = "magnet",
                onPress = {
                    moreOpen = false
                    scope.launch {
                        val magnet = host.magnet(job.id)
                        if (magnet == null) {
                            notify(DebridDetailCopy.magnetFailed)
                        } else if (host.copyToClipboard(magnet)) {
                            host.haptic("done")
                            notify(DebridDetailCopy.magnetCopied)
                        } else {
                            notify(DebridDetailCopy.magnetFailed)
                        }
                    }
                },
            )
            ListRow(
                title = debridActionLabel(DebridActionKind.Remove, job.service),
                icon = "trash",
                destructive = true,
                onPress = {
                    moreOpen = false
                    host.haptic("warn")
                    // The RN waits for the sheet's close animation; this sheet has none, so the next one opens at once.
                    removeOpen = true
                },
            )
        }

        DebridRemoveSheet(
            visible = removeOpen,
            count = 1,
            bytes = sized,
            note = removeNote,
            onClose = { removeOpen = false },
            onConfirm = { deleteFiles ->
                removeOpen = false
                scope.launch {
                    val res = host.removeJob(job.id, job.phase, removeDownloadIds(row.children, job.phase == "done"), deleteFiles)
                    if (res.ok) goBack() else notify(debridFailText(res.code, job.service))
                }
            },
        )

        DebridFilesSortSheet(
            visible = sortOpen,
            onClose = { sortOpen = false },
            sort = sort,
            onSort = { sort = it },
            show = show,
            onShow = { show = it },
            counts = view.counts,
        )
    }
}

/** The key of one file-browser row, stable across ticks. */
private fun fileRowKey(row: FileRow<TreeFile>): String =
    when (row) {
        is FileRow.Up -> "up"
        is FileRow.Folder -> "d:${row.node.path}"
        is FileRow.File -> row.file.index.toString()
    }

/** A block under the card: the RN's marginBottom `block`. */
@Composable
private fun Block(content: @Composable () -> Unit) {
    Box(Modifier.padding(bottom = MaglevSpacing.md)) { content() }
}

/** The tint of a status tone, the theme's role for it (StatusLine.tsx `toneColor`). */
@Composable
private fun statusToneColor(tone: StatusTone): androidx.compose.ui.graphics.Color {
    val colors = MaglevTheme.colors
    return when (tone) {
        StatusTone.Danger -> colors.danger
        StatusTone.Warning -> colors.warning
        StatusTone.Accent -> colors.accentText
        StatusTone.Download -> colors.download
        StatusTone.Muted -> colors.textMuted
    }
}

/**
 * The progress card both transfer pages draw: badge and percent, the bar, then what is under it.
 * Port of ProgressCard.tsx; the RN's children (the compact line) are not part of this screen.
 */
@Composable
private fun DebridProgressCard(
    badge: String,
    tint: androidx.compose.ui.graphics.Color,
    percent: String,
    progress: Float,
    indeterminate: Boolean,
    tone: DebridBarTone,
    barLabel: String,
    accessibilityLabel: String,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val stack = LocalDensity.current.fontScale >= 1.29f
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Column(
        Modifier
            .padding(bottom = MaglevSpacing.md)
            .fillMaxWidth()
            .background(colors.surface, shape)
            .border(1.dp, colors.border, shape)
            .padding(MaglevSpacing.lg)
            // RN's accessible card: one label, its texts hidden from the tree.
            .clearAndSetSemantics { contentDescription = accessibilityLabel },
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        if (stack) {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                ProgressBadge(badge, tint)
                PercentText(percent)
            }
        } else {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) { ProgressBadge(badge, tint) }
                PercentText(percent)
            }
        }
        ProgressBar(
            progress = progress,
            indeterminate = indeterminate,
            tone =
                when (tone) {
                    DebridBarTone.Download -> ProgressTone.Download
                    DebridBarTone.Seed -> ProgressTone.Seed
                    DebridBarTone.Paused -> ProgressTone.Paused
                    DebridBarTone.Error -> ProgressTone.Error
                },
            accessibilityLabel = if (accessibilityLabel.isEmpty()) barLabel else null,
            decorative = accessibilityLabel.isNotEmpty(),
        )
    }
}

@Composable
private fun ProgressBadge(
    label: String,
    tint: androidx.compose.ui.graphics.Color,
) {
    val type = MaglevTheme.type
    Box(
        Modifier
            .background(tint.copy(alpha = 0.12f), RoundedCornerShape(MaglevRadius.sm))
            .border(1.dp, tint, RoundedCornerShape(MaglevRadius.sm))
            .padding(horizontal = MaglevSpacing.sm, vertical = 2.dp),
    ) {
        // The badge wraps like the RN one (maxWidth 100%, no line limit); the percent keeps its space.
        KitText(label, type.bodyStrong, tint, fontSize = MaglevTypeSize.sm)
    }
}

@Composable
private fun PercentText(text: String) {
    KitText(text, MaglevTheme.type.monoBold, MaglevTheme.colors.text, fontSize = MaglevTypeSize.xxl)
}

/**
 * The whole name, up to three lines, with "Show more" when it does not fit. A cut-down
 * LongName.tsx: no measuring copy, the line count comes from the drawn text.
 */
@Composable
private fun DebridLongName(
    name: String,
    accessibilityLabel: String,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var open by remember(name) { mutableStateOf(false) }
    var overflows by remember(name) { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
        KitText(
            name,
            type.monoBold,
            colors.text,
            Modifier.semantics { contentDescription = accessibilityLabel; heading() },
            MaglevTypeSize.xl,
            maxLines = if (open) Int.MAX_VALUE else 3,
            overflow = TextOverflow.Ellipsis,
            // Compose reports the ellipsis itself, so no hidden measuring copy is needed.
            onTextLayout = { if (it.hasVisualOverflow) overflows = true },
        )
        if (overflows) {
            Button(
                label = if (open) "Show less" else "Show more",
                onPress = { open = !open },
                variant = ButtonVariant.Ghost,
                accessibilityLabel = if (open) "Show less" else "Show more",
            )
        }
    }
}

/**
 * Remove asks twice: keep the files, or delete them (with the size). Port of DeleteSheet.tsx
 * for the one job this page removes; `noFiles` is never passed here.
 */
@Composable
private fun DebridRemoveSheet(
    visible: Boolean,
    count: Int,
    bytes: Long,
    note: String?,
    onClose: () -> Unit,
    onConfirm: (deleteFiles: Boolean) -> Unit,
) {
    var confirming by remember { mutableStateOf(false) }
    LaunchedEffect(visible) { if (!visible) confirming = false }
    val size = if (bytes > 0) formatBytes(bytes) else null
    if (confirming) {
        Sheet(visible = visible, onClose = onClose, title = DebridRemoveCopy.deleteTitle(count)) {
            KitText(
                DebridRemoveCopy.deleteBody(size),
                MaglevTheme.type.body,
                MaglevTheme.colors.textMuted,
                Modifier.padding(bottom = MaglevSpacing.md),
                MaglevTypeSize.md,
            )
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(DebridRemoveCopy.deleteSize(size), onPress = { onConfirm(true) }, variant = ButtonVariant.Danger, icon = "trash", fullWidth = true)
                Button(DebridRemoveCopy.cancel, onPress = onClose, variant = ButtonVariant.Ghost, fullWidth = true)
            }
        }
        return
    }
    Sheet(visible = visible, onClose = onClose, title = DebridRemoveCopy.title(count)) {
        KitText(
            DebridRemoveCopy.body(note),
            MaglevTheme.type.body,
            MaglevTheme.colors.textMuted,
            Modifier.padding(bottom = MaglevSpacing.md),
            MaglevTypeSize.md,
        )
        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(DebridRemoveCopy.deleteFiles, onPress = { confirming = true }, variant = ButtonVariant.Danger, icon = "trash", fullWidth = true)
            Button(DebridRemoveCopy.keepFiles, onPress = { onConfirm(false) }, variant = ButtonVariant.Secondary, fullWidth = true)
            Button(DebridRemoveCopy.cancel, onPress = onClose, variant = ButtonVariant.Ghost, fullWidth = true)
        }
    }
}
