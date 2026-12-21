package com.maglev.engine.ui.screens.add

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selectableGroup
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.FieldSize
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import com.maglev.engine.util.Bytes
import com.maglev.engine.videosites.VideoHosts
import com.maglev.engine.videosites.VideoSiteInfo
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject

/** How long a guess on a page that isn't a known video site may take before it ends as a page link does. */
private const val PAGE_READ_MS = 20_000L

/** The compact font-scale threshold of components/transfers/speedHold.ts (Android reports 1.3 as 1.2999999). */
private const val STACK_EXT_FONT_SCALE = 1.295f

/** The read failures that prove a video is on an unlisted page, so they show their own message instead of "no video here". */
private val PAGE_READ_KEEPS = setOf("SITE_NEEDS_LOGIN", "SITE_PROTECTED", "VIDEO_SITES_OUTDATED", "SITE_STREAM_ONLY", "STREAM_LIVE", "SITE_UPCOMING", "SITE_BLOCKS_READER")

/** The sign-in codes app/add-download.tsx treats as a sign-in error (utils/signIn.ts). */
private fun isSignInCode(code: String?): Boolean = when (code) {
    "SITE_NEEDS_LOGIN", "SITE_SIGN_IN_REFUSED", "SITE_BLOCKED_WITH_SIGN_IN", "SITE_RATE_LIMITED", "SIGN_IN_PRIVATE",
    "SIGN_IN_BROWSER_UNSUPPORTED", "SIGN_IN_MISSING", "SIGN_IN_FILE_UNREADABLE", "SIGN_IN_UNAVAILABLE",
    -> true
    else -> false
}

/**
 * Add a link (app/add-download.tsx): paste a web link, Maglev says what it is, then downloads it.
 *
 * The first slice ports the input, the probe, the video-page read, the error views and the
 * ready view for a file or a video page. The rules are AddDownloadLogic's; this file only draws
 * and runs them. The host (AddDownloadHost) is the engine, one implementation, so the screen has
 * no second source of truth. [wifiOnly] is read from the one settings payload by the caller
 * (ComposeData.hub), never from kv here.
 *
 * Not ported yet (see handbook/designs/ui-port.md, "Add Download"): the browser stream sheet,
 * Save to, subtitles, Parts, the space banner, the already-downloaded banner, sound quality chips,
 * the full-playlist button, the next-time sign-in question, the sign-in error block, the debug
 * controls, and the trusted-share check.
 */
@Composable
internal fun AddDownloadScreen(
    params: Map<String, String>,
    navigation: ComposeNavigation,
    host: AddDownloadHost,
    wifiOnly: Boolean,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val context = LocalContext.current
    val hosts = remember(context) { VideoHosts.all(context) }
    val scope = rememberCoroutineScope()
    val stackExt = LocalDensity.current.fontScale >= STACK_EXT_FONT_SCALE
    val privateOpen = params["private"] == "1"

    var text by rememberSaveable { mutableStateOf("") }
    var phase by remember { mutableStateOf(AddPhase.INPUT) }
    var message by remember { mutableStateOf<String?>(null) }
    var probe by remember { mutableStateOf<ProbeAnswer?>(null) }
    var site by remember { mutableStateOf<VideoSiteInfo.Info?>(null) }
    var pickedId by remember { mutableStateOf<String?>(null) }
    var baseName by rememberSaveable { mutableStateOf("") }
    var addError by remember { mutableStateOf<String?>(null) }
    var addStopped by remember { mutableStateOf(false) }
    var queuedAdd by remember { mutableStateOf(false) }
    var errorView by remember { mutableStateOf<ErrorView?>(null) }
    var noVideo by remember { mutableStateOf(false) }
    var notAFile by remember { mutableStateOf(false) }
    var readerOld by remember { mutableStateOf(false) }
    var pageRead by remember { mutableStateOf(false) }
    var peek by remember { mutableStateOf<SitePeek?>(null) }
    var urlRef by remember { mutableStateOf("") }
    var token by remember { mutableIntStateOf(0) }
    var readId by remember { mutableStateOf<String?>(null) }
    var starting by remember { mutableStateOf(false) }
    var doesntFit by remember { mutableStateOf(false) }
    // Set when the person leaves, so a finished add does not send them to Transfers afterwards (the RN leftRef).
    var left by remember { mutableStateOf(false) }

    val close: () -> Unit = {
        left = true
        readId?.let { id -> scope.launch { host.cancelRead(id) } }
        readId = null
        if (navigation.canGoBack()) navigation.back() else navigation.dismissTo(Href.Path("/"))
    }

    fun resetState() {
        token++
        readId?.let { id -> scope.launch { host.cancelRead(id) } }
        readId = null
        starting = false
        message = null
        errorView = null
        probe = null
        site = null
        pickedId = null
        baseName = ""
        noVideo = false
        notAFile = false
        readerOld = false
        pageRead = false
        addError = null
        addStopped = false
        phase = AddPhase.INPUT
    }

    fun backToInput() {
        phase = AddPhase.INPUT
    }

    suspend fun readSite(input: String, mine: Int, quiet: Boolean): Boolean {
        pageRead = quiet
        readerOld = false
        phase = AddPhase.READING
        val id = "add-" + System.currentTimeMillis().toString(36) + "-" + System.nanoTime().toString(36)
        readId = id
        peek = null
        scope.launch {
            val p = host.peekSite(input)
            if (readId == id) peek = p
        }
        val answer =
            if (quiet) {
                withTimeoutOrNull(PAGE_READ_MS) { host.readSite(input, id, fresh = false, signIn = null) }
                    ?: run {
                        if (readId == id) host.cancelRead(id)
                        readId = null
                        return false
                    }
            } else {
                host.readSite(input, id, fresh = false, signIn = null)
            }
        if (readId == id) readId = null
        if (mine != token) return true
        if (!answer.ok && quiet && !PAGE_READ_KEEPS.contains(answer.code.orEmpty()) && !isSignInCode(answer.code)) return false
        if (!answer.ok) {
            errorView = ErrorView(body = siteMessage(answer.code), primary = ErrorPrimary.RETRY)
            notAFile = false
            noVideo = false
            // An old reader offers Update now; the other codes read as a failed read.
            readerOld = answer.code == "VIDEO_SITES_OUTDATED"
            phase = AddPhase.ERROR
            return true
        }
        val info = try {
            VideoSiteInfo.build(JSONObject(answer.json.orEmpty()))
        } catch (_: Exception) {
            null
        }
        if (info != null && info.photos.isNotEmpty()) {
            navigation.push(Href.Named("/download-options", mapOf("url" to input, "from" to "add-link") + if (privateOpen) mapOf("private" to "1") else emptyMap()))
            return true
        }
        if (info != null && info.options.isNotEmpty()) {
            site = info
            val start = VideoSiteInfo.pick(info, "1080p") ?: info.options.first()
            pickedId = start.id
            baseName = splitName(VideoSiteInfo.fileName(info, start)).base
            phase = AddPhase.READY
            return true
        }
        // A page with no video: the error says so, with Back only.
        noVideo = true
        notAFile = false
        errorView = ErrorView(body = siteMessage(if (info == null) "SITE_NO_FORMAT" else "SITE_NO_VIDEO"), primary = ErrorPrimary.RETRY)
        phase = AddPhase.ERROR
        return true
    }

    suspend fun submit(raw: String, allowLan: Boolean = false) {
        val input = normalizeIncoming(raw)
        val kind = classifyIncoming(input, hosts)
        when (kind) {
            Incoming.TORRENT -> {
                navigation.replace(Href.Named("/add-torrent", mapOf("source" to input)))
                return
            }
            Incoming.TORRENT_HASH -> {
                navigation.replace(Href.Named("/add-torrent", mapOf("source" to (infoHashMagnet(input) ?: input))))
                return
            }
            Incoming.NOT_A_LINK -> {
                message = AddDownloadCopy.invalidLink
                phase = AddPhase.INPUT
                return
            }
            Incoming.PLAYLIST -> {
                navigation.replace(Href.Named("/choose-videos", mapOf("url" to input)))
                return
            }
            Incoming.MUSIC -> {
                navigation.push(Href.Named("/download-options", mapOf("url" to input, "from" to "add-link") + if (privateOpen) mapOf("private" to "1") else emptyMap()))
                return
            }
            else -> Unit
        }
        resetState()
        val mine = ++token
        urlRef = input
        // A video page is read for its videos; the file probe has nothing to ask it.
        if (kind == Incoming.VIDEO) {
            readSite(input, mine, quiet = false)
            return
        }
        phase = AddPhase.PROBING
        val options = if (allowLan) mapOf("allowLan" to true) else emptyMap()
        val res = host.probeUrl(input, options)
        if (mine != token) return
        if (res.ok) {
            probe = res
            baseName = splitName(res.name).base
            phase = AddPhase.READY
            return
        }
        probe = null
        notAFile = res.code.orEmpty().uppercase() == "NOT_A_FILE"
        errorView = probeErrorView(res.code, res.message, res.httpStatus)
        phase = AddPhase.ERROR
    }

    suspend fun start(fromError: Boolean = false, queued: Boolean = false) {
        if (starting) return
        starting = true
        try {
            queuedAdd = queued
            phase = AddPhase.ADDING
            addError = null
            addStopped = false
            val p = probe
            val problem = baseNameProblem(baseName)
            val renamed =
                if (!fromError && p != null && problem == null && baseName.trim() + splitName(p.name).ext != p.name) {
                    baseName.trim() + splitName(p.name).ext
                } else {
                    null
                }
            val stats = LinkedHashMap<String, Any?>()
            stats["via"] = "link"
            if (privateOpen) stats["noSite"] = true
            val options = LinkedHashMap<String, Any?>()
            options["stats"] = stats
            if (renamed != null) options["name"] = renamed
            if (queued) {
                options["paused"] = true
                options["queued"] = true
            }
            val res = host.startDownload(urlRef, options)
            if (res.ok) {
                if (!left) navigation.dismissTo(Href.Path("/"))
                return
            }
            if (res.code == "DUPLICATE") {
                host.showNotice(AddDownloadCopy.alreadyInTransfers)
                navigation.dismissTo(Href.Path("/"))
                return
            }
            val stopped = isEngineStopped(res)
            val reason = if (stopped) engineStoppedBody(res) else startFailureText(res)
            if (fromError) {
                errorView = ErrorView(reason, ErrorPrimary.RETRY)
                phase = AddPhase.ERROR
                return
            }
            addStopped = stopped
            addError = reason
            phase = AddPhase.READY
        } finally {
            starting = false
        }
    }

    suspend fun startSite(queued: Boolean = false) {
        val info = site ?: return
        val option = info.options.firstOrNull { it.id == pickedId } ?: return
        if (starting) return
        starting = true
        try {
            queuedAdd = queued
            phase = AddPhase.ADDING
            addError = null
            addStopped = false
            val options = VideoSiteInfo.addOptions(info, option, urlRef, folder = null, named = baseName.trim().ifEmpty { null }, noSite = privateOpen).toMutableMap()
            if (queued) {
                options["paused"] = true
                options["queued"] = true
            }
            val res = host.startDownload(option.video.url, options)
            if (res.ok) {
                if (!left) navigation.dismissTo(Href.Path("/"))
                return
            }
            if (res.code == "DUPLICATE") {
                host.showNotice(AddDownloadCopy.alreadyInTransfers)
                navigation.dismissTo(Href.Path("/"))
                return
            }
            addStopped = isEngineStopped(res)
            addError = if (addStopped) engineStoppedBody(res) else startFailureText(res)
            phase = AddPhase.READY
        } finally {
            starting = false
        }
    }

    suspend fun pasteAndGo() {
        val clip = host.clipboardText().trim()
        if (clip.isEmpty()) {
            message = AddDownloadCopy.clipboardEmpty
            phase = AddPhase.INPUT
            return
        }
        val link = normalizeIncoming(clip)
        text = link
        submit(link)
    }

    suspend fun updateReaderAndRetry() {
        val mine = ++token
        phase = AddPhase.READING
        val ok = host.updateReader()
        if (mine != token) return
        if (ok) {
            submit(urlRef)
            return
        }
        errorView = ErrorView(AddDownloadCopy.updateFailed, ErrorPrimary.RETRY)
        phase = AddPhase.ERROR
    }

    // The url or source param (a share, a maglev:// link, or another screen) fills the field.
    // The trusted-share check and the wait for a tap on outside links are not ported: only an
    // explicit from=share reads at once.
    LaunchedEffect(params["url"], params["source"], params["from"]) {
        val incoming = (params["url"] ?: params["source"])?.trim().orEmpty()
        if (incoming.isEmpty()) return@LaunchedEffect
        resetState()
        val clean = normalizeIncoming(incoming)
        val shared = params["from"] == "share" && params["url"] != null
        val handoff = params["from"] == "add-torrent" && isDownloadLink(clean)
        if (shared || handoff) {
            text = clean
            submit(clean)
            return@LaunchedEffect
        }
        if (classifyIncoming(clean, hosts) == Incoming.TORRENT) {
            navigation.replace(Href.Named("/add-torrent", mapOf("source" to clean)))
            return@LaunchedEffect
        }
        text = clean
    }

    LaunchedEffect(phase, probe?.size, pickedId, site?.id) {
        if (phase == AddPhase.READY || phase == AddPhase.ADDING) {
            doesntFit = host.doesntFit(probe?.size ?: site?.options?.firstOrNull { it.id == pickedId }?.estBytes)
        } else {
            doesntFit = false
        }
    }

    val nameProblem = baseNameProblem(baseName)
    val nameInvalid = nameProblem != null
    val startState = startButton(adding = phase == AddPhase.ADDING, queuedAdd = queuedAdd, doesntFit = doesntFit, nameInvalid = nameInvalid, saveBlocked = false)
    val queueState = queueButton(adding = phase == AddPhase.ADDING, queuedAdd = queuedAdd, nameInvalid = nameInvalid, saveBlocked = false)
    val picked = site?.options?.firstOrNull { it.id == pickedId }

    when {
        phase == AddPhase.READING ->
            AddScaffold(AddDownloadCopy.title, close) {
                CenteredState {
                    peek?.let { p ->
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                            KitText(p.title, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.lg, maxLines = 2, textAlign = TextAlign.Center)
                            p.channel?.let { KitText(it, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm, maxLines = 1, textAlign = TextAlign.Center) }
                        }
                    }
                    KitText(
                        if (pageRead) AddDownloadCopy.lookingForVideo else AddDownloadCopy.readingVideo,
                        if (peek != null) type.body else type.bodyStrong,
                        if (peek != null) colors.textMuted else colors.text,
                        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        if (peek != null) MaglevTypeSize.sm else MaglevTypeSize.xl,
                        textAlign = TextAlign.Center,
                    )
                    Box(Modifier.fillMaxWidth(0.7f)) { ProgressBar(indeterminate = true, decorative = true) }
                    Button(
                        AddDownloadCopy.cancel,
                        onPress = {
                            token++
                            readId?.let { id -> scope.launch { host.cancelRead(id) } }
                            readId = null
                            phase = AddPhase.INPUT
                        },
                        variant = ButtonVariant.Ghost,
                    )
                }
            }

        phase == AddPhase.PROBING ->
            AddScaffold(AddDownloadCopy.title, close) {
                CenteredState {
                    KitText(
                        AddDownloadCopy.checkingLink,
                        type.bodyStrong,
                        colors.text,
                        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        MaglevTypeSize.xl,
                        textAlign = TextAlign.Center,
                    )
                    Box(Modifier.fillMaxWidth(0.7f)) { ProgressBar(indeterminate = true, decorative = true) }
                    Button(AddDownloadCopy.cancel, onPress = { token++; phase = AddPhase.INPUT }, variant = ButtonVariant.Ghost)
                }
            }

        phase == AddPhase.ERROR && errorView != null ->
            ErrorState(
                view = errorView!!,
                wifiOnly = wifiOnly,
                noVideo = noVideo,
                notAFile = notAFile,
                readerOld = readerOld,
                onBack = close,
                onOpenSettings = { navigation.push(Href.Path("/settings/network")) },
                onAddAnyway = { scope.launch { if (probe != null) start(fromError = true) else if (site != null) startSite() } },
                onAllowDevice = { scope.launch { submit(urlRef, allowLan = true) } },
                onBackToInput = ::backToInput,
                onRetry = { scope.launch { submit(urlRef) } },
                onPasteAnother = { scope.launch { text = ""; pasteAndGo() } },
                onOpenBrowser = { openInBrowser(navigation, urlRef) },
                onUpdateNow = { scope.launch { updateReaderAndRetry() } },
            )

        (phase == AddPhase.READY || phase == AddPhase.ADDING) && site != null && picked != null -> {
            val info = site!!
            val option = picked!!
            AddScaffold(AddDownloadCopy.title, close, scroll = true) {
                NameField(baseName = baseName, onBaseName = { baseName = it }, enabled = phase != AddPhase.ADDING, ext = "." + option.ext, stackExt = stackExt, error = nameError(nameProblem))
                KitText(AddDownloadCopy.quality, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                Column(Modifier.semantics { selectableGroup(); contentDescription = AddDownloadCopy.quality }) {
                    info.options.forEach { row ->
                        ListRow(
                            title = VideoSiteInfo.line(row),
                            subtitle = if (row.wontPlay) AddDownloadCopy.wontPlay else null,
                            icon = if (row.audioOnly) "file-audio" else "file-video",
                            selected = row.id == pickedId,
                            disabled = phase == AddPhase.ADDING,
                            onPress = {
                                pickedId = row.id
                                baseName = splitName(VideoSiteInfo.fileName(info, row)).base
                            },
                        )
                    }
                }
                AddMessages(addError, addStopped, doesntFit, probe?.size ?: option.estBytes, wifiOnly, host.onMeteredNetwork, onStartEngine = {
                    scope.launch { if (host.restartEngine()) startSite(queuedAdd) }
                })
                AddButtons(
                    start = startState,
                    queue = queueState,
                    adding = phase == AddPhase.ADDING,
                    onStart = { scope.launch { startSite() } },
                    onQueue = { scope.launch { startSite(queued = true) } },
                    onCancel = close,
                )
            }
        }

        (phase == AddPhase.READY || phase == AddPhase.ADDING) && probe != null ->
            AddScaffold(AddDownloadCopy.title, close, scroll = true) {
                val p = probe!!
                NameField(baseName = baseName, onBaseName = { baseName = it }, enabled = phase != AddPhase.ADDING, ext = splitName(p.name).ext, stackExt = stackExt, error = nameError(nameProblem))
                KitText(
                    if (p.size != null) Bytes.format(p.size) else AddDownloadCopy.sizeUnknown,
                    type.mono,
                    colors.textMuted,
                    fontSize = MaglevTypeSize.sm,
                )
                KitText(p.urlDisplay, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm, maxLines = 2)
                KitText(if (p.resumable) AddDownloadCopy.resumable else AddDownloadCopy.notResumable, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                AddMessages(addError, addStopped, doesntFit, p.size, wifiOnly, host.onMeteredNetwork, onStartEngine = {
                    scope.launch { if (host.restartEngine()) start(queued = queuedAdd) }
                })
                AddButtons(
                    start = startState,
                    queue = queueState,
                    adding = phase == AddPhase.ADDING,
                    onStart = { scope.launch { start() } },
                    onQueue = { scope.launch { start(queued = true) } },
                    onCancel = close,
                )
            }

        else ->
            AddScaffold(AddDownloadCopy.title, close, scroll = true) {
                TextField(
                    value = text,
                    onValueChange = { next ->
                        token++
                        text = next
                        message = null
                        probe = null
                        site = null
                        phase = AddPhase.INPUT
                    },
                    label = AddDownloadCopy.link,
                    placeholder = AddDownloadCopy.pasteALink,
                    mono = true,
                    multiline = true,
                    minLines = 3,
                    error = message,
                    help = recognisedLine(text, hosts),
                    accessibilityLabel = AddDownloadCopy.link,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { if (canSubmit(text)) scope.launch { submit(text) } }),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(AddDownloadCopy.paste, onPress = { scope.launch { pasteAndGo() } }, variant = ButtonVariant.Secondary, icon = "clipboard")
                }
                Column(Modifier.padding(top = MaglevSpacing.sm)) {
                    Button(
                        AddDownloadCopy.getInfo,
                        onPress = { scope.launch { submit(text) } },
                        size = ButtonSize.Lg,
                        fullWidth = true,
                        disabled = !canSubmit(text),
                    )
                }
            }
    }
}

/** The screen frame: Back and the title, then the body (scrolling when asked). Port of the RN Screen's header. */
@Composable
private fun AddScaffold(title: String, onBack: () -> Unit, scroll: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(icon = "back", accessibilityLabel = AddDownloadCopy.goBack, onPress = onBack)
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
        if (scroll) {
            Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(MaglevSpacing.lg).padding(bottom = MaglevSpacing.xxxl),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                content = content,
            )
        } else {
            Column(
                Modifier.weight(1f).padding(MaglevSpacing.lg),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                content = content,
            )
        }
    }
}

/** A busy state: everything centered, the bar at 70% as RN has it. */
@Composable
private fun ColumnScope.CenteredState(content: @Composable ColumnScope.() -> Unit) {
    Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
        Column(
            Modifier.padding(horizontal = MaglevSpacing.xxxl),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
            content = content,
        )
    }
}

/** The file name field with its extension: beside the name, or below it at a large font (the RN rule). */
@Composable
private fun NameField(
    baseName: String,
    onBaseName: (String) -> Unit,
    enabled: Boolean,
    ext: String,
    stackExt: Boolean,
    error: String?,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
        TextField(
            value = baseName,
            onValueChange = onBaseName,
            enabled = enabled,
            mono = true,
            multiline = true,
            minLines = 1,
            size = FieldSize.Lg,
            trailing = if (!stackExt && ext.isNotEmpty() && ext != ".") {
                { KitText(ext, type.mono, colors.textMuted, fontSize = MaglevTypeSize.lg) }
            } else {
                null
            },
            error = error,
            accessibilityLabel = AddDownloadCopy.fileName,
        )
        if (stackExt && ext.isNotEmpty() && ext != ".") {
            KitText(AddDownloadCopy.fileExtension(ext), type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
        }
    }
}

/** The banners over the buttons: mobile data, space, and a failed add (with Start the downloader when it stopped). */
@Composable
private fun AddMessages(
    addError: String?,
    addStopped: Boolean,
    doesntFit: Boolean,
    sizeBytes: Long?,
    wifiOnly: Boolean,
    onMetered: Boolean,
    onStartEngine: () -> Unit,
) {
    mobileDataLine(onMetered, wifiOnly, sizeBytes)?.let { Banner(title = it, tone = BannerTone.Info) }
    if (doesntFit) Banner(title = AddDownloadCopy.notEnoughSpace, body = AddDownloadCopy.notEnoughSpaceBody, tone = BannerTone.Danger)
    if (addError != null) {
        if (addStopped) {
            Banner(
                title = AddDownloadCopy.downloaderStopped,
                body = addError,
                tone = BannerTone.Danger,
                actionLabel = AddDownloadCopy.startDownloader,
                onAction = onStartEngine,
                actionBeside = true,
            )
        } else {
            Banner(title = addError, tone = BannerTone.Danger)
        }
    }
}

/** Start, Add to queue and Cancel, with the states AddDownloadLogic decides. */
@Composable
private fun AddButtons(
    start: ActionState,
    queue: ActionState,
    adding: Boolean,
    onStart: () -> Unit,
    onQueue: () -> Unit,
    onCancel: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm), modifier = Modifier.padding(top = MaglevSpacing.sm)) {
        Button(AddDownloadCopy.start, onPress = onStart, disabled = !start.enabled, loading = start.morphed, fullWidth = true)
        Button(AddDownloadCopy.addToQueue, onPress = onQueue, variant = ButtonVariant.Secondary, size = ButtonSize.Lg, fullWidth = true, loading = queue.loading, disabled = !queue.enabled)
        Button(AddDownloadCopy.cancel, onPress = onCancel, variant = ButtonVariant.Ghost, size = ButtonSize.Lg, fullWidth = true, disabled = adding)
    }
}

/** The error views: the two the screen words itself first (blocked, a device on the network), then the rest. */
@Composable
private fun ErrorState(
    view: ErrorView,
    wifiOnly: Boolean,
    noVideo: Boolean,
    notAFile: Boolean,
    readerOld: Boolean,
    onBack: () -> Unit,
    onOpenSettings: () -> Unit,
    onAddAnyway: () -> Unit,
    onAllowDevice: () -> Unit,
    onBackToInput: () -> Unit,
    onRetry: () -> Unit,
    onPasteAnother: () -> Unit,
    onOpenBrowser: () -> Unit,
    onUpdateNow: () -> Unit,
) {
    AddScaffold(AddDownloadCopy.title, onBack) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            when {
                view.primary == ErrorPrimary.BLOCKED ->
                    EmptyBlock(
                        icon = "warning",
                        error = true,
                        title = if (wifiOnly) AddDownloadCopy.waitingForNetwork else AddDownloadCopy.blockedTitle,
                        body = view.body,
                        primary = EmptyBlockAction(AddDownloadCopy.openSettings, onOpenSettings),
                        secondary = EmptyBlockAction(AddDownloadCopy.addAnyway, onAddAnyway),
                    )
                view.primary == ErrorPrimary.ALLOW_DEVICE ->
                    EmptyBlock(
                        icon = "warning",
                        error = true,
                        title = AddDownloadCopy.deviceOnNetwork,
                        body = view.body,
                        primary = EmptyBlockAction(AddDownloadCopy.allowDevice, onAllowDevice),
                        secondary = EmptyBlockAction(AddDownloadCopy.back, onBackToInput),
                    )
                readerOld ->
                    EmptyBlock(
                        icon = "warning",
                        error = true,
                        title = AddDownloadCopy.badLink,
                        body = view.body,
                        primary = EmptyBlockAction(AddDownloadCopy.updateNow, onUpdateNow),
                        secondary = EmptyBlockAction(AddDownloadCopy.back, onBackToInput),
                    )
                noVideo ->
                    EmptyBlock(
                        icon = "warning",
                        error = true,
                        title = view.title ?: AddDownloadCopy.badLink,
                        body = view.body,
                        primary = EmptyBlockAction(AddDownloadCopy.back, onBackToInput),
                        secondary = EmptyBlockAction(AddDownloadCopy.openInMaglevBrowser, onOpenBrowser),
                    )
                else -> {
                    val primary =
                        when {
                            notAFile -> EmptyBlockAction(AddDownloadCopy.openInBrowser, onOpenBrowser)
                            view.primary == ErrorPrimary.PASTE_ANOTHER -> EmptyBlockAction(AddDownloadCopy.pasteAnother, onPasteAnother)
                            else -> EmptyBlockAction(AddDownloadCopy.tryAgain, onRetry)
                        }
                    val secondary =
                        if (notAFile) {
                            EmptyBlockAction(AddDownloadCopy.pasteAnother, onPasteAnother)
                        } else {
                            EmptyBlockAction(AddDownloadCopy.back, onBackToInput)
                        }
                    EmptyBlock(icon = "warning", error = true, title = view.title ?: AddDownloadCopy.badLink, body = view.body, primary = primary, secondary = secondary)
                }
            }
        }
    }
}

/** Opens a page in Maglev's browser: the Browse tab with the address, a fresh `open` so the same one is read again. */
private fun openInBrowser(navigation: ComposeNavigation, url: String) {
    if (url.isEmpty()) return
    navigation.navigate(
        Href.Named(
            "/browse",
            mapOf("url" to url, "open" to System.currentTimeMillis().toString(36), "relink" to ""),
        ),
    )
}
