package com.maglev.engine.ui.screens.download

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.BlocksStore
import com.maglev.engine.ui.data.ComposeData
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.data.TransfersStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.ProgressTone
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.testTagIf
import com.maglev.engine.ui.navigation.LocalRouter
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import com.maglev.engine.videosites.VideoHosts
import kotlinx.coroutines.launch

/** Slider stops in MB/s; the last is No limit (utils/speedLimits.ts SPEED_STOPS). */
internal val SPEED_STOPS: List<Double> = listOf(0.25, 0.5, 1.0, 2.0, 3.0, 5.0, 7.5, 10.0, 15.0, 20.0, 30.0, 50.0, 75.0, 100.0, Double.POSITIVE_INFINITY)

private enum class RemoveStep { Closed, Choose, ConfirmDelete }

/**
 * Download detail (app/download/[id].tsx), the page of one link download: the name and its state,
 * the progress card, why it is stuck or held, the link form when it needs one, its main buttons,
 * the numbers, the facts, and the sheets (More, Remove in two steps, Speed limit, Change link,
 * a file already in the folder).
 *
 * Everything comes from [TransfersStore], the one engine answer the host publishes; the page keeps
 * no snapshot of its own. The blocks come from [BlocksStore], the same `onBlocksChanged` body
 * JavaScript gets. The handlers call EngineHost through [DownloadPageActions].
 *
 * Not ported in this slice (each needs its own subsystem): the Subtitles row and sheet, the speed
 * chart, the follow toggle, the browser "find it on the page" flow, the video-site update, the
 * timing row and sheet, and the one-connection note. See handbook/designs/ui-port.md.
 */
@Composable
internal fun DownloadScreen(
    params: Map<String, String>,
    navigation: ComposeNavigation,
    transfers: TransfersStore = ComposeData.transfers,
    blocksStore: BlocksStore = ComposeData.blocks,
    settings: SettingsStore? = ComposeData.settings,
    actions: DownloadPageActions = remember { EngineDownloadActions() },
) {
    val context = LocalContext.current
    val list by transfers.state.collectAsState()
    val blocks by blocksStore.state.collectAsState()
    val appearance = settings?.appearance?.collectAsState()?.value
    val compact = appearance?.telemetryDensity != "VERBOSE"
    val id = params["id"]
    val d = remember(list.downloads, id) { list.downloads.firstOrNull { it.id == id } }
    val scope = rememberCoroutineScope()

    fun goBack() {
        if (!navigation.canGoBack() || !navigation.back()) navigation.replace(Href.Path("/"))
    }

    // Clip read and write, the app's one clipboard.
    val clipboard = remember(context) { context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager }

    if (id == null || d == null) {
        PageShell(title = DownloadCopy.title, onBack = { goBack() }, headerActions = {}) {
            EmptyBlock(
                icon = "warning",
                title = DownloadCopy.notFoundTitle,
                body = DownloadCopy.notFoundBody,
                error = true,
                primary = EmptyBlockAction(DownloadCopy.backToTransfers, onPress = { goBack() }),
            )
        }
        return
    }

    // ---- memory of this page: every field is reset when it shows another download --------------------
    var moreOpen by rememberSaveable { mutableStateOf(false) }
    var removeStep by rememberSaveable { mutableStateOf(RemoveStep.Closed) }
    var limitOpen by rememberSaveable { mutableStateOf(false) }
    var linkOpen by rememberSaveable { mutableStateOf(false) }
    var existingDismissed by rememberSaveable { mutableStateOf(false) }
    var link by rememberSaveable { mutableStateOf("") }
    var linkError by rememberSaveable { mutableStateOf<String?>(null) }
    var busy by rememberSaveable { mutableStateOf(false) }
    var choice by remember { mutableStateOf<Choice?>(null) }
    var resumeAfter by rememberSaveable { mutableStateOf(false) }
    var notice by rememberSaveable { mutableStateOf<String?>(null) }
    var limitPending by remember { mutableStateOf<Long?>(null) }
    var slowSince by remember { mutableLongStateOf(0L) }
    var slow by remember { mutableStateOf(false) }
    var flow by remember { mutableStateOf(FlowRecord()) }

    LaunchedEffect(id) {
        moreOpen = false
        removeStep = RemoveStep.Closed
        limitOpen = false
        linkOpen = false
        existingDismissed = false
        link = ""
        linkError = null
        busy = false
        choice = null
        resumeAfter = false
        notice = null
        limitPending = null
        slowSince = 0
        slow = false
        flow = FlowRecord()
        existingDismissed = false
    }

    // The engine's list can gain an existing file again (a new answer arrived): open the sheet for it.
    LaunchedEffect(d.existing) {
        if (d.existing != null) existingDismissed = false
    }

    // A download that leaves its pause closes Change link and its choice.
    val state = d.state
    var previousState by remember { mutableStateOf(state) }
    LaunchedEffect(state) {
        val was = previousState
        previousState = state
        if (was == "paused" && state != "paused") {
            linkOpen = false
            resumeAfter = false
            choice = null
            linkError = null
        }
        if (state !in setOf("paused", "downloading", "queued", "resolving")) {
            linkOpen = false
            resumeAfter = false
            choice = null
        }
    }

    // The flow clock and the "Slow? Try another link." timer, fed by every telemetry tick.
    LaunchedEffect(d.downBps, d.state, d.stalled) {
        val now = System.currentTimeMillis()
        flow = advanceFlow(flow, d.state == "downloading", d.downBps, now)
        slowSince = advanceSlow(if (slowSince == 0L) null else slowSince, state, d.downBps, d.stalled, now) ?: 0L
        slow = slowSince > 0 && now - slowSince >= SLOW_MS
    }

    // A finished download is a check point: Maglev looks at its file.
    LaunchedEffect(id, state) {
        if (state == "finished") scope.launch { actions.scanFileHealth() }
    }

    // The picked limit shows at once and is dropped when the engine reports it.
    LaunchedEffect(d.downLimitBps, limitPending) {
        if (limitPending != null && d.downLimitBps == limitPending) limitPending = null
    }

    fun copyLink(quiet: Boolean = false) {
        if (d.secretLink || d.debridJobId != null) {
            notice = DownloadCopy.linkPrivate
            return
        }
        val shown = shownLink(d) { url -> VideoHosts.siteOf(VideoHosts.all(context), url) != null }
        clipboard.setPrimaryClip(ClipData.newPlainText("link", shown))
        if (!quiet) notice = DownloadCopy.linkCopied
    }

    fun pasteLink() {
        val text = clipboard.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()?.trim().orEmpty()
        if (text.isEmpty()) {
            linkError = DownloadCopy.clipboardEmpty
            return
        }
        choice = null
        linkError = null
        link = text
    }

    fun applyLink(raw: String) {
        if (busy) return
        val text = raw.trim()
        if (!Regex("^[a-z][a-z0-9+.-]*://", RegexOption.IGNORE_CASE).containsMatchIn(text)) {
            linkError = DownloadCopy.notALink
            return
        }
        busy = true
        linkError = null
        scope.launch {
            val answer = actions.newLink(d.id, text, restart = false)
            busy = false
            when (val out = relinkOutcome(answer.ok, answer.code, d.state)) {
                is RelinkOutcome.Updated -> {
                    link = ""
                    if (linkOpen) {
                        linkOpen = false
                        if (resumeAfter) actions.resume(d.id)
                        resumeAfter = false
                    }
                    notice = DownloadCopy.linkUpdated
                }
                is RelinkOutcome.Choose -> choice = Choice(out.message, text)
                is RelinkOutcome.Error -> linkError = out.message
            }
        }
    }

    fun startChangeLink() {
        if (d.state == "downloading") {
            scope.launch {
                if (!actions.pause(d.id)) return@launch
                resumeAfter = true
                link = ""
                linkError = null
                choice = null
                linkOpen = true
            }
        } else {
            link = ""
            linkError = null
            choice = null
            linkOpen = true
        }
    }

    fun keepOldLink() {
        choice = null
        linkOpen = false
        link = ""
        linkError = null
        if (resumeAfter && d.state == "paused") scope.launch { actions.resume(d.id) }
        resumeAfter = false
    }

    fun startOver() {
        val current = choice ?: return
        busy = true
        scope.launch {
            val answer = actions.newLink(d.id, current.url, restart = true)
            busy = false
            if (!answer.ok) {
                choice = null
                val out = relinkOutcome(false, answer.code, d.state)
                linkError = when (out) {
                    is RelinkOutcome.Error -> out.message
                    is RelinkOutcome.Choose -> out.message
                    is RelinkOutcome.Updated -> DownloadCopy.linkFailed
                }
                return@launch
            }
            choice = null
            linkOpen = false
            resumeAfter = false
            link = ""
        }
    }

    fun removeNow(deleteFiles: Boolean) {
        removeStep = RemoveStep.Closed
        scope.launch {
            actions.remove(d.id, deleteFiles)
            goBack()
        }
    }

    fun pickLimit(bps: Long) {
        limitPending = bps
        scope.launch {
            val ok = actions.setLimit(d.id, bps)
            if (!ok && limitPending == bps) limitPending = null
        }
    }

    fun run(action: DownloadAction) {
        when (action.kind) {
            DownloadActionKind.Pause -> scope.launch { actions.pause(d.id) }
            DownloadActionKind.Resume -> scope.launch { actions.resume(d.id) }
            DownloadActionKind.ResumeAnyway -> scope.launch { actions.resumeAnyway(d.id) }
            DownloadActionKind.Retry, DownloadActionKind.Restart, DownloadActionKind.DownloadAgain -> scope.launch { actions.retry(d.id) }
            DownloadActionKind.FreshLink -> {
                val job = d.debridJobId
                if (job != null) scope.launch { if (!actions.freshDebridLink(job)) notice = DownloadCopy.freshLinkFailed }
                else notice = DownloadCopy.freshLinkFailed
            }
            DownloadActionKind.AllowDevice -> scope.launch { if (!actions.allowDevice(d.id)) notice = DownloadCopy.linkFailed }
            DownloadActionKind.Remove -> removeNow(false)
            DownloadActionKind.Open -> scope.launch { if (!actions.open(d.id)) notice = DownloadCopy.shareFailed }
            DownloadActionKind.PickFolder -> navigation.open("/settings/storage")
            DownloadActionKind.OpenNetworkSettings -> navigation.open(action.route ?: "/settings/network")
            DownloadActionKind.FreeSpace -> navigation.open("/free-space")
            DownloadActionKind.PasteAnother -> navigation.open("/add-download")
            DownloadActionKind.ChooseExisting -> existingDismissed = false
            DownloadActionKind.NewLink -> Unit
        }
    }

    // ---- what the page reads out of the row ---------------------------------------------------------
    val heldItem = HeldItem(finished = state == "finished", paused = state == "paused", queued = state == "queued", downloading = state == "downloading", pausedBy = d.pausedBy)
    val whyReasons = reasonsForItem(heldItem, blocks, queueLimitOf(null))
    val showWhy = whyReasons.isNotEmpty()
    val all = downloadActions(d, blocks, queueLimitOf(null))
    val mainActions =
        all.filter { a ->
            (a.kind != DownloadActionKind.Remove || d.fileMissing) &&
                a.kind != DownloadActionKind.NewLink &&
                // The update of a video site is not wired yet; a debrid fresh link is.
                (a.kind != DownloadActionKind.FreshLink || d.debridJobId != null) &&
                !(showWhy && a.kind == DownloadActionKind.OpenNetworkSettings && a.route != null)
        }
    val headerAction = all.firstOrNull { it.kind == DownloadActionKind.Pause || it.kind == DownloadActionKind.Resume }
    val caption = downloadCaption(d, blocks)
    val rootLeaf = rootFolderLeaf(friendlyPath(d.folder))
    val now = System.currentTimeMillis()
    val speedHold = flowHold(flow, now)
    val quiet = quietMs(flow, now)
    val status = downloadStatus(d, blocks, queueLimitOf(null), etaWords = stableEtaLabel(d.etaSeconds, null), speedHold = speedHold, quietMs = quiet, rootName = rootLeaf, debridService = null, debridStoppedTitle = null)
    val situation = linkSituation(d, speedHold = speedHold, quietMs = quiet)
    val whyModel =
        if (situation == LinkSituation.Connecting || situation == LinkSituation.Waiting) {
            linkWhy(
                situation = if (situation == LinkSituation.Connecting) "connecting" else "waiting",
                host = sourceHost(d.urlDisplay),
                resumable = d.resumable,
                quietMs = quiet,
                lastDataAgoMs = lastDataAgoMs(flow, now),
            )
        } else {
            null
        }
    val unknownSize = isSizeUnknown(d)
    val percent = percentText(d)
    val tint = toneColor(status.tone)
    val limit = limitPending ?: d.downLimitBps
    val limitText = if (limit > 0) formatLimit(limit) else DownloadCopy.noLimit
    val copy = removeCopy(d)
    val finished = state == "finished"
    val fileThere = finished && !d.fileMissing
    val problem = linkProblem(d)
    val heldReason = changeHeldReason(d, blocks)
    val privateLink = privateLink(d)
    val canChange = problem == null && !privateLink && canUpdateLink(d)
    val showSlow = slow && state == "downloading" && canChange
    val noFile = (state == "error" || state == "needs_link") && d.downloaded <= 0
    val host = sourceHost(d.urlDisplay)
    val rowHost = sourceHost(shownLink(d) { url -> VideoHosts.siteOf(VideoHosts.all(context), url) != null })

    PageShell(
        onBack = { goBack() },
        headerActions = {
            headerAction?.let { action ->
                IconButton(icon = action.icon, accessibilityLabel = action.label, onPress = { run(action) }, testID = "download-header-action")
            }
            IconButton(icon = "more", accessibilityLabel = DownloadCopy.moreOptions, onPress = { moreOpen = true }, testID = "download-more")
        },
    ) {
        notice?.let { message ->
            Banner(title = message, tone = com.maglev.engine.ui.kit.BannerTone.Info, onDismiss = { notice = null }, modifier = Modifier.padding(bottom = MaglevSpacing.md))
        }

        // The whole name, under back and the actions: the page's heading, saying the state too.
        KitText(
            d.name,
            MaglevTheme.type.monoBold,
            MaglevTheme.colors.text,
            Modifier
                .padding(top = MaglevSpacing.xs)
                .padding(bottom = MaglevSpacing.md)
                .semantics {
                    heading()
                    contentDescription = "${d.name}, ${status.text}"
                },
            MaglevTypeSize.xl,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
        )

        ProgressCard(
            status = status,
            percent = percent,
            progress = if (unknownSize) 0f else downloadProgress(d).toFloat(),
            indeterminate = isIndeterminate(d),
            tone = barTone(d),
            barLabel = DownloadCopy.barLabel,
            accessibilityLabel = "${status.lead}, ${if (unknownSize) downloadProgressLabel(d) else percent}",
            tint = tint,
        ) {
            if (compact && state == "downloading") CompactLine(d)
            if (showSlow) Button(DownloadCopy.slowHint, onPress = { startChangeLink() }, variant = ButtonVariant.Ghost, testID = "slow-try-another")
        }

        whyModel?.let { WhyStuck(it) }

        if (state == "downloading" && !d.resumable && whyModel?.note == null) {
            KitText(
                DownloadCopy.cantResume,
                MaglevTheme.type.body,
                MaglevTheme.colors.textMuted,
                Modifier.padding(bottom = MaglevSpacing.md),
                MaglevTypeSize.md,
            )
        }

        if (d.sortFallback) {
            Banner(
                title = DownloadCopy.sortFallbackTitle(rootLeaf),
                body = d.sortedInto?.let { DownloadCopy.sortFallbackBody(it) },
                tone = com.maglev.engine.ui.kit.BannerTone.Info,
                modifier = Modifier.padding(bottom = MaglevSpacing.md),
            )
        }
        d.notice?.takeIf { it.isNotEmpty() }?.let {
            Banner(title = it, tone = com.maglev.engine.ui.kit.BannerTone.Info, modifier = Modifier.padding(bottom = MaglevSpacing.md))
        }
        if (showWhy) {
            Box(Modifier.padding(bottom = MaglevSpacing.md)) { WhyHeld(whyReasons) }
        }
        if (state == "paused" && d.pausedBy == "wifi_only" && all.any { it.kind == DownloadActionKind.ResumeAnyway }) {
            Hint(DownloadCopy.wifiAnywayNote)
        }
        caption?.let { Hint(it) }

        // The link is the whole job here: the form stays on the page, with no Cancel.
        problem?.let { (title, body) ->
            Column(Modifier.padding(bottom = MaglevSpacing.md), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                    KitText(DownloadCopy.whyStopped, MaglevTheme.type.heading, MaglevTheme.colors.text, Modifier.semantics { heading() }, MaglevTypeSize.xl)
                    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                        KitText(title, MaglevTheme.type.bodyStrong, MaglevTheme.colors.text, fontSize = MaglevTypeSize.base)
                        KitText(body, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.md)
                    }
                }
                LinkFields(
                    value = link,
                    error = linkError,
                    busy = busy,
                    canFromPage = false,
                    onChangeText = {
                        link = it
                        linkError = null
                        choice = null
                    },
                    onPaste = { pasteLink() },
                    onUse = { applyLink(link) },
                    onFromPage = null,
                )
            }
        }

        // Main buttons, in the sheet's order, first primary.
        Column(Modifier.padding(bottom = MaglevSpacing.md), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            mainActions.forEachIndexed { i, action ->
                Button(
                    action.label,
                    modifier = Modifier.fillMaxWidth(),
                    onPress = { run(action) },
                    variant = if (i == 0 && !(problem != null && action.kind == DownloadActionKind.Restart)) ButtonVariant.Primary else ButtonVariant.Secondary,
                    size = if (finished && i == 0) com.maglev.engine.ui.kit.ButtonSize.Lg else com.maglev.engine.ui.kit.ButtonSize.Md,
                    icon = action.icon,
                    fullWidth = true,
                )
            }
            if (fileThere) {
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(DownloadCopy.share, onPress = { scope.launch { if (!actions.share(d.id)) notice = DownloadCopy.shareFailed } }, modifier = Modifier.weight(1f), variant = ButtonVariant.Secondary, icon = "share", fullWidth = true)
                    Button(DownloadCopy.openFolder, onPress = { scope.launch { if (!actions.openFolder(d.id)) notice = DownloadCopy.openFolderFailed } }, modifier = Modifier.weight(1f), variant = ButtonVariant.Secondary, icon = "folder", fullWidth = true)
                }
            } else if (!noFile) {
                Button(DownloadCopy.openFolder, onPress = { scope.launch { if (!actions.openFolder(d.id)) notice = DownloadCopy.openFolderFailed } }, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, icon = "folder", fullWidth = true)
            }
        }

        // Stats: Detailed shows the grid; Compact's one-connection note is not ported.
        if (!compact) {
            Box(Modifier.padding(bottom = MaglevSpacing.md)) { DownloadStats(d) }
        }

        // Facts: plain rows, spaced, no divider.
        Column(Modifier.padding(bottom = MaglevSpacing.md), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
            if (problem != null) {
                InfoRow(label = "Link", value = rowHost, testID = "download-link")
            } else {
                InfoRow(
                    label = "Link",
                    valueNode = {
                        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                            KitText(rowHost, MaglevTheme.type.body, MaglevTheme.colors.textMuted, Modifier.weight(1f, fill = false), MaglevTypeSize.md, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            KitText(if (canChange) DownloadCopy.change else DownloadCopy.copy, MaglevTheme.type.body, MaglevTheme.colors.accentText, fontSize = MaglevTypeSize.md)
                        }
                    },
                    onPress = { if (canChange) startChangeLink() else copyLink() },
                    accessibilityLabel = if (canChange) DownloadCopy.linkChangeA11y(rowHost) else if (privateLink) DownloadCopy.linkPrivateA11y(rowHost) else DownloadCopy.linkCopyA11y(rowHost),
                    disabled = canChange && heldReason != null,
                    testID = "download-link",
                )
                if (canChange && heldReason != null) {
                    KitText(heldReason, MaglevTheme.type.body, MaglevTheme.colors.text, Modifier.padding(bottom = MaglevSpacing.sm), MaglevTypeSize.md)
                }
            }
            d.folder.takeIf { it.isNotEmpty() }?.let { folder ->
                val path = friendlyPath(folder)
                InfoRow(label = DownloadCopy.savedTo, value = path, onPress = { scope.launch { if (!actions.openFolder(d.id)) notice = DownloadCopy.openFolderFailed } }, accessibilityLabel = DownloadCopy.savedToA11y(path))
            }
            if (fullWhen(d.addedAt).isNotEmpty()) {
                InfoRow(label = DownloadCopy.started, value = fullWhen(d.addedAt))
            }
            if (fullWhen(d.finishedAt).isNotEmpty()) {
                InfoRow(label = DownloadCopy.finished, value = fullWhen(d.finishedAt))
            }
            if (state == "downloading") {
                InfoRow(label = DownloadCopy.speed, value = "↓ ${formatSpeed(d.downBps)}", accessibilityLabel = DownloadCopy.speedA11y(formatSpeed(d.downBps)))
            }
            if (!compact) {
                InfoRow(label = DownloadCopy.speedLimit, value = limitText, onPress = { limitOpen = true }, accessibilityLabel = DownloadCopy.limitA11y(limitText))
            }
        }
    }

    // ---- sheets -------------------------------------------------------------------------------------
    ChangeLinkSheet(
        visible = linkOpen,
        onClose = { if (!busy) keepOldLink() },
        host = host,
        pausedWhile = resumeAfter,
        value = link,
        error = linkError,
        busy = busy,
        choice = choice,
        onChangeText = {
            link = it
            linkError = null
            choice = null
        },
        onPaste = { pasteLink() },
        onUse = { applyLink(link) },
        onCopy = { copyLink(quiet = true) },
        onKeepOld = { keepOldLink() },
        onStartOver = { startOver() },
    )

    MoreSheet(
        visible = moreOpen,
        onClose = { moreOpen = false },
        title = d.name,
        limitText = limitText,
        canChangeLink = canChange && heldReason == null,
        onChangeLink = {
            moreOpen = false
            startChangeLink()
        },
        onSpeedLimit = {
            moreOpen = false
            limitOpen = true
        },
        onCopyLink = {
            moreOpen = false
            copyLink()
        },
        onDelete = {
            moreOpen = false
            removeStep = RemoveStep.Choose
        },
    )

    RemoveSheet(
        step = removeStep,
        download = d,
        copy = copy,
        onClose = { removeStep = RemoveStep.Closed },
        onKeep = { removeNow(false) },
        onDelete = { removeStep = RemoveStep.ConfirmDelete },
        onConfirmDelete = { removeNow(true) },
    )

    SpeedLimitSheet(
        visible = limitOpen,
        onClose = { limitOpen = false },
        limits = limit,
        onChange = { bps -> pickLimit(bps) },
    )

    if (!existingDismissed && d.existing != null) {
        ExistingSheet(download = d, actions = actions, onClose = { existingDismissed = true }, onNotice = { notice = it })
    }
}

/** The choice a relink answer may ask: keep the old link, or start over from 0. */
@androidx.compose.runtime.Immutable
private data class Choice(val message: String, val url: String)

// -------------------------------------------------------------------------------------------------
// The page shell
// -------------------------------------------------------------------------------------------------

/** A pushed page: 56 dp header (Back, optional title, actions), then the scrolling body. Port of Screen.tsx. */
@Composable
private fun PageShell(
    onBack: () -> Unit,
    headerActions: @Composable () -> Unit,
    title: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(Modifier.fillMaxSize().background(MaglevTheme.colors.bg).safeDrawingPadding()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(icon = "back", accessibilityLabel = DownloadCopy.back, onPress = onBack)
            if (title != null) {
                KitText(
                    title,
                    MaglevTheme.type.heading,
                    MaglevTheme.colors.text,
                    Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
                    MaglevTypeSize.xl,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            } else {
                Spacer(Modifier.weight(1f))
            }
            headerActions()
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = MaglevSpacing.lg)
                .padding(bottom = MaglevSpacing.xxxl),
            content = content,
        )
    }
}

/** The muted one-line hint under a block. */
@Composable
private fun Hint(text: String) {
    KitText(
        text,
        MaglevTheme.type.body,
        MaglevTheme.colors.textMuted,
        Modifier.padding(bottom = MaglevSpacing.md),
        MaglevTypeSize.md,
    )
}

/** The status colour, the same mapping as `toneColor` in components/transfers/StatusLine.tsx. */
@Composable
private fun toneColor(tone: DownloadTone): Color {
    val colors = MaglevTheme.colors
    return when (tone) {
        DownloadTone.Danger -> colors.danger
        DownloadTone.Accent -> colors.accentText
        DownloadTone.Download -> colors.download
        DownloadTone.Muted -> colors.textMuted
    }
}

// -------------------------------------------------------------------------------------------------
// The progress card
// -------------------------------------------------------------------------------------------------

/** Badge and percent, the bar, then what is under it. Port of ProgressCard.tsx. */
@Composable
private fun ProgressCard(
    status: DownloadStatus,
    percent: String,
    progress: Float,
    indeterminate: Boolean,
    tone: BarTone,
    barLabel: String,
    accessibilityLabel: String,
    tint: Color,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val stack = androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.29f
    Column(
        Modifier
            .fillMaxWidth()
            .padding(bottom = MaglevSpacing.md)
            .clip(RoundedCornerShape(MaglevRadius.lg))
            .background(colors.surface)
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg))
            .padding(MaglevSpacing.lg)
            .semantics(mergeDescendants = true) { contentDescription = accessibilityLabel },
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        val badge: @Composable () -> Unit = {
            Box(
                Modifier
                    .clip(RoundedCornerShape(MaglevRadius.sm))
                    .background(tint.copy(alpha = 0.12f))
                    .border(1.dp, tint, RoundedCornerShape(MaglevRadius.sm))
                    .padding(horizontal = MaglevSpacing.sm, vertical = 2.dp)
                    .a11yHidden(),
            ) {
                KitText(status.lead, type.bodyStrong, tint, fontSize = MaglevTypeSize.sm, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        val percentText: @Composable () -> Unit = {
            KitText(percent, type.monoBold, colors.text, Modifier.a11yHidden(), MaglevTypeSize.xxl)
        }
        // At a large font the badge and percent stack, as RN's summaryTopStacked does.
        if (stack) {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs), horizontalAlignment = Alignment.Start) {
                badge()
                percentText()
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md), verticalAlignment = Alignment.CenterVertically) {
                badge()
                Spacer(Modifier.weight(1f))
                percentText()
            }
        }
        ProgressBar(
            progress = progress,
            indeterminate = indeterminate,
            tone = when (tone) {
                BarTone.Download -> ProgressTone.Download
                BarTone.Seed -> ProgressTone.Seed
                BarTone.Paused -> ProgressTone.Paused
                BarTone.Error -> ProgressTone.Error
            },
            accessibilityLabel = barLabel,
            decorative = true,
        )
        content()
    }
}

/** "↓ 8.4 MB/s · 3 min left": down in the download colour, the rest muted. Port of CompactLine.tsx. */
@Composable
private fun CompactLine(d: DownloadRow) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val eta = etaLabel(d.etaSeconds)
    val parts = mutableListOf<Pair<String, Color>>()
    parts.add("↓ ${formatSpeed(d.downBps)}" to colors.download)
    if (eta != "—") parts.add("$eta left" to colors.textMuted)
    Row(Modifier.a11yHidden(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
        parts.forEachIndexed { i, (text, color) ->
            if (i > 0) KitText("·", type.mono, colors.textMuted, fontSize = MaglevTypeSize.md)
            KitText(text, type.mono, color, fontSize = MaglevTypeSize.md)
        }
    }
}

// -------------------------------------------------------------------------------------------------
// Why stuck / Why held
// -------------------------------------------------------------------------------------------------

/** Why a download is not moving, with the numbers. Port of WhyStuck.tsx (no tracker button for a link). */
@Composable
private fun WhyStuck(model: WhyModel) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier
            .fillMaxWidth()
            .padding(bottom = MaglevSpacing.md)
            .clip(RoundedCornerShape(MaglevRadius.lg))
            .background(colors.surface)
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg))
            .padding(MaglevSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        KitText(model.title, type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.md)
        KitText(model.sentence, type.body, colors.text, fontSize = MaglevTypeSize.base)
        model.note?.let { KitText(it, type.body, colors.textMuted, fontSize = MaglevTypeSize.md) }
        if (model.stats.isNotEmpty()) StatGrid(model.stats)
    }
}

/** "Why it's paused": every rule that holds this item, each with the setting that changes it. Port of WhyHeld.tsx. */
@Composable
private fun WhyHeld(reasons: List<Reason>) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val navigation = com.maglev.engine.ui.navigation.LocalRouter.current
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
        KitText(DownloadCopy.whyPaused, type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.xl)
        reasons.forEach { reason ->
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                KitText(reason.title, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.base)
                KitText(reason.body, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                if (reason.settingLabel != null && reason.settingRoute != null) {
                    Box(Modifier.padding(top = MaglevSpacing.sm)) {
                        Button(reason.settingLabel, onPress = { navigation.push(Href.Path(reason.settingRoute)) }, variant = ButtonVariant.Secondary)
                    }
                }
            }
        }
    }
}

/** Label/value cells, two to a row on this page. Port of StatGrid.tsx (`columns={2}`). */
@Composable
private fun StatGrid(stats: List<WhyStat>) {
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        stats.chunked(2).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                row.forEach { stat ->
                    StatCell(stat, Modifier.weight(1f))
                }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

/** The download page's stat grid reads `DownloadStats`' own cells; this is the same 2x2 shape. */
@Composable
private fun DownloadStats(d: DownloadRow) {
    val running = d.state == "downloading"
    val stats =
        listOf(
            WhyStat(DownloadCopy.speed, if (running) formatSpeed(d.downBps) else "—"),
            WhyStat(DownloadCopy.timeLeft, if (d.state == "finished") DownloadCopy.done else if (running && d.etaSeconds >= 0) formatEta(d.etaSeconds) else "—"),
            WhyStat(DownloadCopy.downloaded, d.size?.let { "${formatBytes(d.downloaded)} of ${formatBytes(it)}" } ?: formatBytes(d.downloaded)),
            WhyStat(DownloadCopy.connections, if (running) d.segmentsActive.toString() else "—"),
        )
    StatGrid(stats)
}

@Composable
private fun StatCell(stat: WhyStat, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        modifier
            .clip(RoundedCornerShape(MaglevRadius.md))
            .background(colors.surface)
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
            .padding(MaglevSpacing.md)
            .semantics(mergeDescendants = true) { contentDescription = "${stat.label} ${stat.value}" },
    ) {
        KitText(stat.label, type.body, colors.textMuted, fontSize = MaglevTypeSize.xs, maxLines = 1)
        KitText(stat.value, type.monoBold, colors.text, fontSize = MaglevTypeSize.md, maxLines = 2)
    }
}

// -------------------------------------------------------------------------------------------------
// Facts
// -------------------------------------------------------------------------------------------------

/**
 * One fact on the page: a label and its value, no box or icon tile. A pressable row is one
 * button; a plain row is one read. Port of InfoRow.tsx (the value moves under the label at a
 * large font, RN's 1.29 rule).
 */
@Composable
private fun InfoRow(
    label: String,
    modifier: Modifier = Modifier,
    value: String? = null,
    valueNode: (@Composable () -> Unit)? = null,
    onPress: (() -> Unit)? = null,
    accessibilityLabel: String? = null,
    accessibilityHint: String? = null,
    disabled: Boolean = false,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val stack = androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.29f
    val valueEl: @Composable () -> Unit = {
        if (valueNode != null) {
            valueNode()
        } else {
            KitText(value.orEmpty(), type.body, colors.textMuted, fontSize = MaglevTypeSize.md, maxLines = if (stack) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis, textAlign = if (stack) TextAlign.Start else TextAlign.End)
        }
    }
    val body: @Composable RowScope.() -> Unit = {
        // At a large font the value moves under the label, as RN's InfoRow does.
        if (stack) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                KitText(label, type.body, colors.text, fontSize = MaglevTypeSize.base)
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) { valueEl() }
            }
        } else {
            KitText(label, type.body, colors.text, fontSize = MaglevTypeSize.base)
            Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) { valueEl() }
        }
        if (onPress != null) PixelIcon("chevron-right", size = 16.dp, color = colors.textMuted)
    }
    if (onPress == null) {
        Row(
            modifier
                .fillMaxWidth()
                .heightIn(min = MaglevTouch.min)
                .semantics(mergeDescendants = true) { contentDescription = accessibilityLabel ?: "$label, ${value.orEmpty()}" },
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) { body() }
    } else {
        PressableScale(
            onPress = onPress,
            enabled = !disabled,
            modifier =
                modifier
                    .fillMaxWidth()
                    .heightIn(min = MaglevTouch.min)
                    .alpha(if (disabled) 0.4f else 1f)
                    .testTagIf(testID)
                    .semantics {
                        val spoken = accessibilityLabel ?: "$label, ${value.orEmpty()}"
                        contentDescription = if (accessibilityHint != null) "$spoken. $accessibilityHint" else spoken
                        if (disabled) stateDescription = "Disabled"
                    },
            role = Role.Button,
        ) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = MaglevTouch.min).padding(vertical = MaglevSpacing.xs),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                verticalAlignment = Alignment.CenterVertically,
            ) { body() }
        }
    }
}

// -------------------------------------------------------------------------------------------------
// The link form
// -------------------------------------------------------------------------------------------------

/** The paste field and its buttons, the one form for a new link. Port of LinkFields.tsx (no "recognised" line). */
@Composable
private fun LinkFields(
    value: String,
    error: String?,
    busy: Boolean,
    canFromPage: Boolean,
    onChangeText: (String) -> Unit,
    onPaste: () -> Unit,
    onUse: () -> Unit,
    onFromPage: (() -> Unit)?,
) {
    val colors = MaglevTheme.colors
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        TextField(
            value = value,
            onValueChange = onChangeText,
            label = DownloadCopy.fieldLabel,
            placeholder = "https://…",
            mono = true,
            enabled = !busy,
            error = error,
            accessibilityLabel = DownloadCopy.fieldLabel,
            trailing = {
                Button(DownloadCopy.paste, onPress = onPaste, variant = ButtonVariant.Ghost, icon = "clipboard", disabled = busy, testID = "link-paste")
            },
        )
        if (busy) {
            KitText(DownloadCopy.checking, MaglevTheme.type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
        }
        Button(DownloadCopy.useLink, modifier = Modifier.fillMaxWidth(), onPress = onUse, loading = busy, disabled = value.isBlank() || busy, fullWidth = true, testID = "link-use")
        if (canFromPage && onFromPage != null) {
            Button(DownloadCopy.findOnPage, modifier = Modifier.fillMaxWidth(), onPress = onFromPage, icon = "external", variant = ButtonVariant.Secondary, disabled = busy, fullWidth = true, testID = "link-from-page")
        }
    }
}

// -------------------------------------------------------------------------------------------------
// Sheets
// -------------------------------------------------------------------------------------------------

/** The More sheet: two quick actions, then Change link, Speed limit. Port of DownloadMoreSheet.tsx. */
@Composable
private fun MoreSheet(
    visible: Boolean,
    onClose: () -> Unit,
    title: String,
    limitText: String,
    canChangeLink: Boolean,
    onChangeLink: () -> Unit,
    onSpeedLimit: () -> Unit,
    onCopyLink: () -> Unit,
    onDelete: () -> Unit,
) {
    Sheet(visible = visible, onClose = onClose, title = title) {
        Row(Modifier.fillMaxWidth().padding(bottom = MaglevSpacing.sm), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(DownloadCopy.copyLink, onPress = onCopyLink, modifier = Modifier.weight(1f), icon = "link", variant = ButtonVariant.Secondary, stacked = true)
            Button(DownloadCopy.deleteAction, onPress = onDelete, modifier = Modifier.weight(1f), icon = "trash", variant = ButtonVariant.Danger, stacked = true)
        }
        if (canChangeLink) {
            ListRow(title = DownloadCopy.changeLinkRow, icon = "link", onPress = onChangeLink)
        }
        ListRow(
            title = DownloadCopy.speedLimitRow,
            value = limitText,
            icon = "speed-limit",
            onPress = onSpeedLimit,
            accessibilityLabel = DownloadCopy.limitA11y(limitText),
        )
    }
}

/**
 * Per-download speed limit. The RN sheet is a slider with MB/s stops and a Custom field; this
 * slice draws the same stops as radio chips (the kit has no slider) and leaves Custom out.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SpeedLimitSheet(visible: Boolean, onClose: () -> Unit, limits: Long, onChange: (Long) -> Unit) {
    Sheet(visible = visible, onClose = onClose, title = DownloadCopy.speedLimitRow, subtitle = DownloadCopy.limitOnlyThisDownload) {
        KitText(DownloadCopy.downloadLimit, MaglevTheme.type.bodyStrong, MaglevTheme.colors.text, fontSize = MaglevTypeSize.base)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            // No limit is the slider's right end, so it is the last chip.
            val stops = SPEED_STOPS + Double.POSITIVE_INFINITY
            stops.forEach { stop ->
                val bps = mbToBps(stop)
                Chip(
                    label = if (stop.isInfinite()) DownloadCopy.noLimit else formatMb(stop),
                    selected = limits == bps,
                    onPress = { if (limits != bps) onChange(bps) },
                    role = ChipRole.Radio,
                )
            }
        }
        KitText(DownloadCopy.overallLimitNote, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
    }
}

/** Change link: the current host, the field, and the choice when the engine says it is another file. Port of ChangeLinkSheet.tsx. */
@Composable
private fun ChangeLinkSheet(
    visible: Boolean,
    onClose: () -> Unit,
    host: String,
    pausedWhile: Boolean,
    value: String,
    error: String?,
    busy: Boolean,
    choice: Choice?,
    onChangeText: (String) -> Unit,
    onPaste: () -> Unit,
    onUse: () -> Unit,
    onCopy: () -> Unit,
    onKeepOld: () -> Unit,
    onStartOver: () -> Unit,
) {
    Sheet(
        visible = visible,
        onClose = onClose,
        title = DownloadCopy.changeLinkTitle,
        subtitle = if (pausedWhile) DownloadCopy.pausedWhile else null,
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                KitText(DownloadCopy.currentLink, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
                KitText(host, MaglevTheme.type.mono, MaglevTheme.colors.text, fontSize = MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Button(DownloadCopy.copyLinkAction, onPress = onCopy, variant = ButtonVariant.Ghost, icon = "clipboard")
        }
        LinkFields(
            value = value,
            error = error,
            busy = busy,
            canFromPage = false,
            onChangeText = onChangeText,
            onPaste = onPaste,
            onUse = onUse,
            onFromPage = null,
        )
        if (choice != null) {
            KitText(choice.message, MaglevTheme.type.body, MaglevTheme.colors.text, fontSize = MaglevTypeSize.md)
            KitText(DownloadCopy.choiceBody, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
            Button(DownloadCopy.keepOld, onPress = onKeepOld, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, fullWidth = true)
            Button(DownloadCopy.startOver, onPress = onStartOver, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Danger, fullWidth = true, loading = busy)
        }
    }
}

/** Remove, in two steps: what to keep, then the delete confirmation. Port of the two Sheets in [id].tsx. */
@Composable
private fun RemoveSheet(
    step: RemoveStep,
    download: DownloadRow,
    copy: RemoveCopy,
    onClose: () -> Unit,
    onKeep: () -> Unit,
    onDelete: () -> Unit,
    onConfirmDelete: () -> Unit,
) {
    Sheet(visible = step == RemoveStep.Choose, onClose = onClose, title = DownloadCopy.removeTitle) {
        KitText(copy.subtitle, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.md)
        Button(copy.keepLabel, onPress = onKeep, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, fullWidth = true)
        if (copy.canDelete) {
            Button(copy.deleteLabel, onPress = onDelete, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Danger, icon = "trash", fullWidth = true)
        }
        Button(DownloadCopy.cancel, onPress = onClose, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Ghost, fullWidth = true)
    }
    Sheet(
        visible = step == RemoveStep.ConfirmDelete,
        onClose = onClose,
        title = if (download.state == "finished") DownloadCopy.deleteFileTitle else DownloadCopy.deletePartialTitle,
        subtitle = if (download.downloaded > 0) DownloadCopy.deleteBody(formatBytes(download.downloaded)) else DownloadCopy.removeBody,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(DownloadCopy.delete, onPress = onConfirmDelete, modifier = Modifier.weight(1f), variant = ButtonVariant.Danger, icon = "trash", fullWidth = true)
            Button(DownloadCopy.cancel, onPress = onClose, modifier = Modifier.weight(1f), variant = ButtonVariant.Ghost, fullWidth = true)
        }
    }
}

/** A file already in the folder: Keep file or Download again (finished), Continue or Start over (part). */
@Composable
private fun ExistingSheet(download: DownloadRow, actions: DownloadPageActions, onClose: () -> Unit, onNotice: (String) -> Unit) {
    val e = download.existing ?: return
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var detailsOpen by remember { mutableStateOf(false) }
    val finished = e.kind != "part"
    val title =
        if (!finished) DownloadCopy.existingPartTitle
        else if (e.checked) DownloadCopy.existingCheckedTitle
        else DownloadCopy.existingUncheckedTitle
    val line = listOfNotNull(download.name, e.size?.let { formatBytes(it) }).joinToString(" · ")
    val details =
        when {
            !finished -> if (e.own) DownloadCopy.existingPartDetails else DownloadCopy.existingPartDetailsOther
            e.checked -> DownloadCopy.existingDetailsLink
            e.own -> DownloadCopy.existingDetailsOwn
            else -> DownloadCopy.existingDetailsOther
        }
    fun answer(a: String) {
        busy = true
        scope.launch {
            val ok = actions.resolveExisting(download.id, a)
            busy = false
            if (!ok) onNotice(DownloadCopy.existingFailed) else onClose()
        }
    }
    val button: @Composable (String, ButtonVariant, () -> Unit) -> Unit = { label, variant, action ->
        Button(label, onPress = action, modifier = Modifier.fillMaxWidth(), variant = variant, disabled = busy, fullWidth = true)
    }
    Sheet(visible = true, onClose = onClose, title = title, testID = "existing-files-sheet") {
        KitText(line, MaglevTheme.type.mono, MaglevTheme.colors.text, fontSize = MaglevTypeSize.base)
        PressableScale(onPress = { detailsOpen = !detailsOpen }, modifier = Modifier.fillMaxWidth(), role = Role.Button) {
            Row(Modifier.fillMaxWidth().heightIn(min = MaglevTouch.min), verticalAlignment = Alignment.CenterVertically) {
                KitText(DownloadCopy.details, MaglevTheme.type.body, MaglevTheme.colors.textMuted, Modifier.weight(1f), MaglevTypeSize.base)
                PixelIcon(if (detailsOpen) "chevron-down" else "chevron-right", size = 16.dp, color = MaglevTheme.colors.textMuted)
            }
        }
        if (detailsOpen) KitText(details, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.base)
        if (finished) {
            val order = if (e.checked) listOf("keep", "again") else listOf("again", "keep")
            order.forEachIndexed { i, id ->
                Button(
                    if (id == "keep") DownloadCopy.existingKeep else DownloadCopy.existingAgain,
                    onPress = { answer(id) },
                    modifier = Modifier.fillMaxWidth(),
                    variant = if (i == 0) ButtonVariant.Primary else ButtonVariant.Secondary,
                    fullWidth = true,
                )
            }
        } else {
            Button(DownloadCopy.existingContinue, onPress = { answer("continue") }, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Primary, fullWidth = true)
            Button(DownloadCopy.existingStartOver, onPress = { answer("start_over") }, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, fullWidth = true)
        }
        Button(DownloadCopy.existingNotNow, onPress = onClose, modifier = Modifier.fillMaxWidth(), variant = ButtonVariant.Ghost, fullWidth = true)
    }
}
