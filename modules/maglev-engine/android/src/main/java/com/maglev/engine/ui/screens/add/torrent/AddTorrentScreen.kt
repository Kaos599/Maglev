package com.maglev.engine.ui.screens.add.torrent

import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.selection.triStateToggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.share.LinkFinder
import com.maglev.engine.storage.Admission
import com.maglev.engine.ui.data.TransfersState
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.FieldSize
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** The engine calls the Add Torrent flow makes. The host wires the real one; the JVM suite never needs it. */
internal interface AddTorrentEngine {
    suspend fun resolveMetadata(source: String, timeoutMs: Long): Map<String, Any?>

    suspend fun resolveActivity(infoHash: String): Map<String, Any?>

    suspend fun cancelResolve(infoHash: String): Map<String, Any?>

    suspend fun addTorrent(source: String, options: Map<String, Any?>): Map<String, Any?>

    suspend fun freeSpace(folder: String? = null): Map<String, Any?>

    /** Starts or restarts the downloader; true when it runs. */
    suspend fun restartEngine(): Boolean
}

/** The resolve gives up after a minute, as the RN screen's RESOLVE_TIMEOUT_MS. */
internal const val RESOLVE_TIMEOUT_MS: Long = 60_000

/** Text over this is refused before it is read (utils/linkBatch.ts MAX_TEXT_BYTES). */
internal const val MAX_TEXT_BYTES: Int = 2 * 1024 * 1024

private val LOCAL_SOURCE = Regex("^(file|content)://", RegexOption.IGNORE_CASE)
private val BARE_TORRENT_PATH = Regex("^/[^?#]*\\.torrent$", RegexOption.IGNORE_CASE)

/**
 * Add Torrent (US09): the Compose port of app/add-torrent.tsx. One source at a time: a link,
 * magnet, bare hash or .torrent file is read by the engine, then its files are shown for
 * choosing before the add. The states are the RN screen's: input, invalid, resolving, timeout,
 * error, duplicate, preview, adding (and the debrid phase, which this port does not enter).
 *
 * The copy and the pure decisions live in AddTorrentCopy.kt and AddTorrentLogic.kt; the file list
 * is FileTree.kt. Debrid choice, Save to, Subtitles, the priority sheet and the mobile-data note
 * are not ported yet: without them the screen is the RN's debrid-off, default-folder path.
 */
@Composable
internal fun AddTorrentScreen(
    params: Map<String, String>,
    navigation: ComposeNavigation,
    engine: AddTorrentEngine,
    transfers: StateFlow<TransfersState>,
) {
    val colors = MaglevTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val transferState by transfers.collectAsState()

    val incoming = remember(params) { (params["source"] ?: params["uri"] ?: params["magnet"])?.trim().orEmpty() }
    val multiple = !params["multiple"].isNullOrEmpty()

    var text by rememberSaveable { mutableStateOf("") }
    var phase by rememberSaveable { mutableStateOf(AddTorrentPhase.Input) }
    var message by rememberSaveable { mutableStateOf<String?>(null) }
    var source by remember { mutableStateOf("") }
    var fromFile by remember { mutableStateOf(false) }
    var meta by remember { mutableStateOf<TorrentMeta?>(null) }
    var selected by remember { mutableStateOf<Set<Int>>(emptySet()) }
    var dupId by remember { mutableStateOf<String?>(null) }
    var dupIsJob by remember { mutableStateOf(false) }
    var addError by remember { mutableStateOf<String?>(null) }
    var addStopped by remember { mutableStateOf(false) }
    var queuedAdd by remember { mutableStateOf(false) }
    var fileUnreadable by remember { mutableStateOf(false) }
    var fileNote by remember { mutableStateOf<String?>(null) }
    var elapsed by remember { mutableLongStateOf(0L) }
    var activityDht by remember { mutableStateOf<Boolean?>(null) }
    var activityPeers by remember { mutableStateOf(0) }
    var starting by remember { mutableStateOf(false) }
    var job by remember { mutableStateOf<Job?>(null) }

    // The file browser: folder, search, Show chip and sort.
    var dir by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    var show by remember { mutableStateOf<ShowKind?>(null) }
    var sort by remember { mutableStateOf(DEFAULT_FILE_SORT) }
    var sortOpen by remember { mutableStateOf(false) }
    var searchOpen by remember { mutableStateOf(false) }

    // Free space, read when the preview opens and again on Check again.
    var free by remember { mutableStateOf<FreeSpace?>(null) }

    val tree = remember(meta) { buildTree(meta?.files ?: emptyList()) }
    val view = remember(tree, dir, query, show, sort) { buildView(tree, FileViewOptions(dir, query, show, sort)) }

    fun resetBrowser() {
        dir = ""
        query = ""
        show = null
        sort = DEFAULT_FILE_SORT
        searchOpen = false
    }

    fun readFree() {
        scope.launch {
            free = try {
                freeSpaceOf(engine.freeSpace(null))
            } catch (_: Exception) {
                null
            }
        }
    }

    fun close() {
        job?.cancel()
        if (!navigation.back()) navigation.replace(Href.Path("/"))
    }

    fun showDuplicate(id: String?, isJob: Boolean = false) {
        dupId = id
        dupIsJob = isJob
        phase = AddTorrentPhase.Duplicate
    }

    fun resolve(raw: String) {
        job?.cancel()
        source = raw
        message = null
        addStopped = false
        fileUnreadable = false
        addError = null
        phase = AddTorrentPhase.Resolving
        elapsed = 0
        activityDht = null
        activityPeers = 0
        job =
            scope.launch {
                val res =
                    try {
                        engine.resolveMetadata(raw, RESOLVE_TIMEOUT_MS)
                    } catch (e: Exception) {
                        if (!isActive) return@launch
                        message = e.message ?: AddTorrentCopy.addFailed
                        phase = AddTorrentPhase.Error
                        return@launch
                    }
                if (!isActive) return@launch
                val found = metadataOf(res)
                if (found != null) {
                    if (transfers.value.torrents.any { it.id == found.infoHash }) {
                        showDuplicate(found.infoHash)
                        return@launch
                    }
                    meta = found
                    selected = found.files.map { it.index }.toSet()
                    resetBrowser()
                    phase = AddTorrentPhase.Preview
                    return@launch
                }
                when (failureCode(res)) {
                    "CANCELLED" -> Unit
                    "DUPLICATE" -> showDuplicate(res["id"] as? String)
                    "INVALID_SOURCE" -> {
                        message = AddTorrentCopy.invalidText
                        phase = AddTorrentPhase.Invalid
                    }
                    "METADATA_TIMEOUT" -> phase = AddTorrentPhase.Timeout
                    "FILE_UNREADABLE" -> {
                        fileUnreadable = true
                        phase = AddTorrentPhase.Error
                    }
                    "PERMISSION" ->
                        if (LOCAL_SOURCE.containsMatchIn(raw)) {
                            fileUnreadable = true
                            phase = AddTorrentPhase.Error
                        } else {
                            message = failureMessage(res) ?: AddTorrentCopy.addFailed
                            phase = AddTorrentPhase.Error
                        }
                    else -> {
                        addStopped = isEngineStopped(res)
                        message = if (isEngineStopped(res)) engineStoppedBody(res) else failureMessage(res) ?: AddTorrentCopy.addFailed
                        phase = AddTorrentPhase.Error
                    }
                }
            }
    }

    /** The source handed to the engine: a magnet, a URL, or a local .torrent path or URI. */
    fun submit(raw: String, picked: Boolean = false) {
        val input = raw.trim()
        if (input.isEmpty()) return
        meta = null
        addError = null
        phase = AddTorrentPhase.Validating
        if (picked) {
            fromFile = true
            resolve(input)
            return
        }
        fromFile = false
        if (LOCAL_SOURCE.containsMatchIn(input) || BARE_TORRENT_PATH.containsMatchIn(input)) {
            fromFile = true
            resolve(if (BARE_TORRENT_PATH.containsMatchIn(input)) "file://$input" else input)
            return
        }
        // A plain web link is a download from a link: hand it to that flow, marked so it starts at once.
        if (isDownloadLink(input)) {
            if (!navigation.replace(Href.Named("/add-download", mapOf("url" to input, "from" to "add-torrent")))) {
                // No such screen in this build: stay here rather than show a resolve block that never runs.
                phase = AddTorrentPhase.Input
            }
            return
        }
        val parsed = parseSource(input)
        if (parsed == null) {
            message = AddTorrentCopy.invalidText
            phase = AddTorrentPhase.Invalid
            return
        }
        if (parsed.kind == ParsedKind.Magnet && transferState.torrents.any { it.id == parsed.infoHash }) {
            showDuplicate(parsed.infoHash)
            return
        }
        resolve(infoHashToMagnet(input) ?: input)
    }

    // The incoming source pre-fills the field and resolves once (a second intent while open starts over).
    var lastIncoming by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(incoming) {
        if (incoming.isEmpty() || incoming == lastIncoming) return@LaunchedEffect
        lastIncoming = incoming
        job?.cancel()
        meta = null
        selected = emptySet()
        dupId = null
        message = null
        addError = null
        resetBrowser()
        text = incoming
        submit(incoming)
    }

    // The clock and the engine's activity while a source resolves.
    LaunchedEffect(phase, source) {
        if (!phase.resolving) return@LaunchedEffect
        val began = System.currentTimeMillis()
        val hash = parseSource(source)?.infoHash
        while (isActive) {
            elapsed = System.currentTimeMillis() - began
            if (hash != null) {
                try {
                    val a = engine.resolveActivity(hash)
                    if (a["ok"] == true) {
                        activityDht = a["dht"] as? Boolean
                        activityPeers = (a["peers_found"] as? Number)?.toInt() ?: 0
                    }
                } catch (_: Exception) {
                    // Nothing to say about the activity; the timer still runs.
                }
            }
            delay(1_000)
        }
    }

    // Free space while the preview is open.
    LaunchedEffect(phase, meta?.infoHash) {
        if (!phase.showsFiles || meta == null) return@LaunchedEffect
        free = try {
            freeSpaceOf(engine.freeSpace(null))
        } catch (_: Exception) {
            null
        }
    }

    fun doAdd(onlyAll: Boolean, queued: Boolean = false) {
        val m = meta ?: return
        queuedAdd = queued
        addError = null
        addStopped = false
        phase = AddTorrentPhase.Adding
        val onlyFiles = if (!onlyAll && selected.size < m.files.size) selected.sorted() else null
        scope.launch {
            val res =
                try {
                    engine.addTorrent(
                        source,
                        buildMap {
                            put("onlyFiles", onlyFiles)
                            put("paused", queued)
                            put("queued", queued)
                        },
                    )
                } catch (e: Exception) {
                    addError = e.message ?: AddTorrentCopy.addFailed
                    phase = if (meta != null) AddTorrentPhase.Preview else AddTorrentPhase.Timeout
                    return@launch
                }
            if (res["ok"] == true) {
                val id = res["id"] as? String
                if (queued) {
                    navigation.replace(Href.Path("/"))
                } else if (id != null) {
                    phase = AddTorrentPhase.Added
                    navigation.replace(Href.Named("/torrent/[id]", mapOf("id" to id)))
                } else {
                    navigation.replace(Href.Path("/"))
                }
                return@launch
            }
            if (res["code"] == "DUPLICATE") {
                showDuplicate(res["id"] as? String)
                return@launch
            }
            addStopped = isEngineStopped(res)
            addError = if (addStopped) engineStoppedBody(res) else failureMessage(res) ?: AddTorrentCopy.addFailed
            phase = if (meta != null) AddTorrentPhase.Preview else AddTorrentPhase.Timeout
        }
    }

    fun startNow() {
        if (starting) return
        starting = true
        job?.cancel()
        scope.launch {
            val hash = parseSource(source)?.infoHash
            if (hash != null) {
                try {
                    engine.cancelResolve(hash)
                } catch (_: Exception) {
                    // The resolve may already have ended; adding still works.
                }
            }
            val res =
                try {
                    engine.addTorrent(source, emptyMap())
                } catch (e: Exception) {
                    starting = false
                    addError = e.message ?: AddTorrentCopy.addFailed
                    phase = AddTorrentPhase.Timeout
                    return@launch
                }
            starting = false
            if (res["ok"] == true) {
                val id = res["id"] as? String
                if (id != null) navigation.replace(Href.Named("/torrent/[id]", mapOf("id" to id))) else navigation.replace(Href.Path("/"))
                return@launch
            }
            if (res["code"] == "DUPLICATE") {
                showDuplicate(res["id"] as? String)
                return@launch
            }
            addStopped = isEngineStopped(res)
            addError = if (addStopped) engineStoppedBody(res) else failureMessage(res) ?: AddTorrentCopy.addFailed
            phase = AddTorrentPhase.Timeout
        }
    }

    fun readClip(): String =
        try {
            val clip = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            clip?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString()?.trim().orEmpty()
        } catch (_: Exception) {
            ""
        }

    fun readTextFile(uri: Uri): TextRead =
        try {
            context.contentResolver.openInputStream(uri)?.use { stream ->
                val buffer = java.io.ByteArrayOutputStream()
                val chunk = ByteArray(16 * 1024)
                while (buffer.size() <= MAX_TEXT_BYTES) {
                    val n = stream.read(chunk)
                    if (n <= 0) break
                    buffer.write(chunk, 0, n)
                }
                if (buffer.size() > MAX_TEXT_BYTES) TextRead(tooBig = true) else TextRead(text = buffer.toByteArray().toString(Charsets.UTF_8))
            } ?: TextRead()
        } catch (_: Exception) {
            TextRead()
        }

    fun displayName(uri: Uri): String? =
        try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        } catch (_: Exception) {
            null
        }

    fun handleTorrentUri(uri: Uri) {
        val name = displayName(uri) ?: uri.lastPathSegment ?: ""
        text = name
        if (!name.endsWith(".torrent", ignoreCase = true)) {
            message = AddTorrentCopy.invalidText
            phase = AddTorrentPhase.Invalid
            return
        }
        submit(uri.toString(), picked = true)
    }

    fun handleTextUri(uri: Uri) {
        fileNote = null
        val read = readTextFile(uri)
        val body = read.text
        if (read.tooBig) {
            fileNote = AddTorrentCopy.fileTooBig
            return
        }
        if (body == null) {
            fileNote = AddTorrentCopy.fileUnreadable
            return
        }
        val found = LinkFinder.keys(body).size
        if (found == 0) {
            fileNote = AddTorrentCopy.noneFound
            return
        }
        fileNote = AddTorrentCopy.foundInFile(displayName(uri) ?: "", found)
        // The RN import goes straight to Review; the handoff carries the text and Add Links parses it.
        val id = AddLinksHandoff.put(body)
        if (!navigation.push(Href.Named("/add-links", mapOf("batch" to id)))) text = body.trim()
    }

    val torrentPicker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) handleTorrentUri(uri) }
    val txtPicker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> if (uri != null) handleTextUri(uri) }

    val links = remember(text) { LinkFinder.keys(text) }
    val manyLinks = links.size >= 2
    val canSubmit = text.trim().isNotEmpty() && phase != AddTorrentPhase.Added

    val title =
        when {
            phase.showsFiles || phase.resolving || phase == AddTorrentPhase.Duplicate || phase == AddTorrentPhase.Timeout || phase == AddTorrentPhase.Error -> AddTorrentCopy.title
            multiple -> AddTorrentCopy.titleMultiple
            else -> AddTorrentCopy.titleLink
        }

    Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        ScreenHeader(title, onBack = ::close)
        when {
            phase.showsFiles && meta != null -> {
                PreviewBody(
                    meta = meta!!,
                    view = view,
                    selected = selected,
                    free = free,
                    pendingNeed = pendingNeedOf(transferState.torrents, transferState.downloads),
                    adding = phase == AddTorrentPhase.Adding,
                    queuedAdd = queuedAdd,
                    addError = addError,
                    addStopped = addStopped,
                    searchOpen = searchOpen,
                    query = query,
                    show = show,
                    sort = sort,
                    sortOpen = sortOpen,
                    onQuery = { query = it },
                    onShow = { show = it },
                    onSortOpen = { sortOpen = true },
                    onSort = {
                        sort = it
                        sortOpen = false
                    },
                    onSortClose = { sortOpen = false },
                    onToggleSearch = {
                        searchOpen = !searchOpen
                        if (!searchOpen) query = ""
                    },
                    onEnter = { dir = it },
                    onGoUp = { dir = parentDir(dir) },
                    onBox = { files -> selected = toggleFiles(selected, files) },
                    onToggleFile = { index, next -> selected = if (next) selected + index else selected - index },
                    onBiggestFirst = { selected = untickBiggestUntilFits(meta!!.files, selected, roomOf(meta!!, selected, free, pendingNeedOf(transferState.torrents, transferState.downloads))) },
                    onCheckAgain = ::readFree,
                    onStart = { doAdd(false) },
                    onQueue = { doAdd(false, queued = true) },
                    onStartEngine = {
                        scope.launch {
                            if (engine.restartEngine()) {
                                addError = null
                                addStopped = false
                                doAdd(false)
                            }
                        }
                    },
                )
            }
            phase.resolving ->
                ResolveBody(
                    dht = activityDht,
                    peersFound = activityPeers,
                    elapsed = elapsed,
                    starting = starting,
                    isMagnet = !fromFile && source.startsWith("magnet:", ignoreCase = true),
                    onStartNow = ::startNow,
                    onCancel = {
                        job?.cancel()
                        phase = AddTorrentPhase.Input
                    },
                )
            phase == AddTorrentPhase.Duplicate ->
                TerminalBody(
                    icon = "check",
                    title = AddTorrentCopy.duplicateTitle,
                    body = AddTorrentCopy.duplicateBody,
                    primary = blockAction(AddTorrentCopy.openIt) {
                        if (dupId != null && !dupIsJob) {
                            navigation.replace(Href.Named("/torrent/[id]", mapOf("id" to dupId!!)))
                        } else {
                            navigation.replace(Href.Path("/"))
                        }
                    },
                    secondary = blockAction(AddTorrentCopy.back) { phase = AddTorrentPhase.Input },
                )
            phase == AddTorrentPhase.Timeout ->
                TerminalBody(
                    icon = "clock",
                    title = if (addStopped) AddTorrentCopy.engineStoppedTitle else AddTorrentCopy.timedOutTitle,
                    body = addError ?: if (!fromFile && source.startsWith("magnet:", ignoreCase = true)) AddTorrentCopy.timedOutMagnet else AddTorrentCopy.timedOutFile,
                    primary =
                        blockAction(if (addStopped) AddTorrentCopy.startEngine else AddTorrentCopy.retry) {
                            if (addStopped) {
                                scope.launch {
                                    if (engine.restartEngine()) {
                                        addStopped = false
                                        doAdd(false)
                                    }
                                }
                            } else {
                                resolve(source)
                            }
                        },
                    secondary =
                        blockAction(
                            if (!fromFile && source.startsWith("magnet:", ignoreCase = true)) AddTorrentCopy.addAnyway else AddTorrentCopy.back,
                        ) {
                            if (!fromFile && source.startsWith("magnet:", ignoreCase = true)) doAdd(true) else phase = AddTorrentPhase.Input
                        },
                )
            phase == AddTorrentPhase.Error ->
                TerminalBody(
                    icon = "warning",
                    title = if (addStopped) AddTorrentCopy.engineStoppedTitle else if (fileUnreadable) AddTorrentCopy.fileUnreadableTitle else AddTorrentCopy.readFailedTitle,
                    body = if (fileUnreadable) AddTorrentCopy.fileUnreadableBody else message,
                    error = true,
                    primary =
                        blockAction(
                            when {
                                addStopped -> AddTorrentCopy.startEngine
                                fileUnreadable -> AddTorrentCopy.pickTheFile
                                else -> AddTorrentCopy.retry
                            },
                        ) {
                            when {
                                addStopped -> scope.launch {
                                    if (engine.restartEngine()) {
                                        addStopped = false
                                        resolve(source)
                                    }
                                }
                                fileUnreadable -> torrentPicker.launch(arrayOf("application/x-bittorrent", "application/octet-stream", "*/*"))
                                else -> resolve(source)
                            }
                        },
                    secondary = blockAction(AddTorrentCopy.back) { phase = AddTorrentPhase.Input },
                )
            else ->
                InputBody(
                    text = text,
                    onText = { next ->
                        job?.cancel()
                        fromFile = false
                        text = next
                        message = null
                        meta = null
                        resetBrowser()
                        phase = AddTorrentPhase.Input
                    },
                    multiple = multiple,
                    error = if (phase == AddTorrentPhase.Invalid) message else null,
                    foundLine = fileNote ?: if (manyLinks) AddTorrentCopy.found(links.size) else null,
                    manyLinks = manyLinks,
                    linkCount = links.size,
                    canSubmit = canSubmit,
                    onSubmit = { submit(text) },
                    onReview = {
                        val id = AddLinksHandoff.put(text)
                        navigation.push(Href.Named("/add-links", mapOf("batch" to id)))
                    },
                    onPaste = {
                        val clip = readClip()
                        if (clip.isEmpty()) {
                            message = AddTorrentCopy.clipboardEmpty
                            phase = AddTorrentPhase.Invalid
                        } else {
                            text = clip
                            if (LinkFinder.keys(clip).size >= 2) {
                                phase = AddTorrentPhase.Input
                            } else {
                                submit(clip)
                            }
                        }
                    },
                    onPickTorrent = { torrentPicker.launch(arrayOf("application/x-bittorrent", "application/octet-stream", "*/*")) },
                    onImportTxt = { txtPicker.launch(arrayOf("text/plain")) },
                )
        }
    }
}

/** One action under an empty block; the press last so it can be a trailing lambda. */
private fun blockAction(label: String, onPress: () -> Unit): EmptyBlockAction = EmptyBlockAction(label = label, onPress = onPress)

/** The room the current selection has, in torrent bytes: what Biggest first unticking measures against. */
private fun roomOf(meta: TorrentMeta, selected: Set<Int>, free: FreeSpace?, pendingNeed: Long): Long {
    val admission = admissionOf(meta, selected, free, pendingNeed) ?: return 0
    return roomBytes(admission.budget, if (free?.mode == "staging") 2 else 1)
}

private fun admissionOf(meta: TorrentMeta, selected: Set<Int>, free: FreeSpace?, pendingNeed: Long): Admission.Outcome? {
    val bytes = meta.files.sumOf { if (it.index in selected) it.length else 0L }
    if (bytes <= 0) return null
    val freeBytes = free?.let { admissionFree(it.freeBytes, it.totalBytes, it.targetFreeBytes) } ?: return null
    return Admission.admit(freeBytes, pendingNeed, if (free.mode == "staging") 2 else 1, bytes)
}

// ---------------------------------------------------------------------------------------------
// The body of each state
// ---------------------------------------------------------------------------------------------

@Composable
private fun ScreenHeader(title: String, onBack: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PressableScale(
            onPress = onBack,
            modifier = Modifier
                .size(MaglevTouch.min)
                .clip(RoundedCornerShape(MaglevRadius.md))
                .semantics { contentDescription = "Go back" },
        ) {
            PixelIcon("back", size = 24.dp, color = colors.text)
        }
        KitText(
            title,
            type.heading,
            colors.text,
            Modifier.weight(1f).padding(start = MaglevSpacing.xs).semantics { heading() },
            MaglevTypeSize.xl,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun InputBody(
    text: String,
    onText: (String) -> Unit,
    multiple: Boolean,
    error: String?,
    foundLine: String?,
    manyLinks: Boolean,
    linkCount: Int,
    canSubmit: Boolean,
    onSubmit: () -> Unit,
    onReview: () -> Unit,
    onPaste: () -> Unit,
    onPickTorrent: () -> Unit,
    onImportTxt: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(MaglevSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        TextField(
            value = text,
            onValueChange = onText,
            label = AddTorrentCopy.linkLabel,
            help = if (multiple) AddTorrentCopy.helpMultiple else AddTorrentCopy.helpAny,
            error = error,
            mono = true,
            multiline = true,
            minLines = 3,
            placeholder = AddTorrentCopy.linkPlaceholder,
            accessibilityLabel = AddTorrentCopy.linkLabel,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { if (canSubmit && !manyLinks) onSubmit() }),
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            Button(AddTorrentCopy.paste, onPaste, variant = ButtonVariant.Secondary, icon = "clipboard")
            Button(AddTorrentCopy.openTorrentFile, onPickTorrent, variant = ButtonVariant.Secondary, icon = "file")
            Button(AddTorrentCopy.importTxt, onImportTxt, variant = ButtonVariant.Secondary, icon = "file")
        }
        if (foundLine != null) {
            KitText(
                foundLine,
                type.body,
                colors.textMuted,
                Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                MaglevTypeSize.md,
            )
        }
        Spacer(Modifier.heightIn(min = MaglevSpacing.xs))
        if (manyLinks) {
            Button(AddTorrentCopy.review(linkCount), onReview, size = ButtonSize.Lg, fullWidth = true)
        } else {
            Button(AddTorrentCopy.getInfo, onSubmit, size = ButtonSize.Lg, fullWidth = true, disabled = !canSubmit)
        }
    }
}

@Composable
private fun ResolveBody(
    dht: Boolean?,
    peersFound: Int,
    elapsed: Long,
    starting: Boolean,
    isMagnet: Boolean,
    onStartNow: () -> Unit,
    onCancel: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier
            .fillMaxSize()
            .padding(horizontal = MaglevSpacing.xxxl)
            .semantics { liveRegion = LiveRegionMode.Polite },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg, Alignment.CenterVertically),
    ) {
        KitText(
            AddTorrentCopy.gettingInfo,
            type.bodyStrong,
            colors.text,
            Modifier.semantics { heading() },
            MaglevTypeSize.xl,
            textAlign = TextAlign.Center,
        )
        Box(Modifier.fillMaxWidth(0.7f)) { ProgressBar(indeterminate = true, decorative = true) }
        if (isMagnet && dht != null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                PixelIcon(if (dht) "peers" else "network", size = 16.dp, color = colors.textMuted)
                KitText(resolveActivityLine(dht, peersFound), type.body, colors.textMuted, fontSize = MaglevTypeSize.md, textAlign = TextAlign.Center)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            PixelIcon("clock", size = 16.dp, color = colors.textMuted)
            KitText(
                clock(elapsed),
                type.mono,
                colors.textMuted,
                Modifier.semantics { contentDescription = AddTorrentCopy.seconds(elapsed / 1000) },
                MaglevTypeSize.sm,
            )
        }
        KitText(AddTorrentCopy.resolveNote, type.body, colors.textMuted, fontSize = MaglevTypeSize.md, textAlign = TextAlign.Center)
        if (isMagnet && startNowVisible(elapsed)) {
            Button(AddTorrentCopy.startNow, onStartNow, variant = ButtonVariant.Secondary, loading = starting)
        }
        Button(AddTorrentCopy.cancel, onCancel, variant = ButtonVariant.Ghost, disabled = starting)
    }
}

@Composable
private fun TerminalBody(
    icon: String,
    title: String,
    body: String?,
    primary: EmptyBlockAction,
    secondary: EmptyBlockAction? = null,
    error: Boolean = false,
) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        EmptyBlock(icon = icon, title = title, body = body, primary = primary, secondary = secondary, error = error)
    }
}

@Composable
private fun PreviewBody(
    meta: TorrentMeta,
    view: FileView,
    selected: Set<Int>,
    free: FreeSpace?,
    pendingNeed: Long,
    adding: Boolean,
    queuedAdd: Boolean,
    addError: String?,
    addStopped: Boolean,
    searchOpen: Boolean,
    query: String,
    show: ShowKind?,
    sort: FileSort,
    sortOpen: Boolean,
    onQuery: (String) -> Unit,
    onShow: (ShowKind?) -> Unit,
    onSortOpen: () -> Unit,
    onSort: (FileSort) -> Unit,
    onSortClose: () -> Unit,
    onToggleSearch: () -> Unit,
    onEnter: (String) -> Unit,
    onGoUp: () -> Unit,
    onBox: (List<TreeFile>) -> Unit,
    onToggleFile: (Int, Boolean) -> Unit,
    onBiggestFirst: () -> Unit,
    onCheckAgain: () -> Unit,
    onStart: () -> Unit,
    onQueue: () -> Unit,
    onStartEngine: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val selectedBytes = meta.files.sumOf { if (it.index in selected) it.length else 0L }
    val stagingFactor = if (free?.mode == "staging") 2 else 1
    val freeBytes = free?.let { admissionFree(it.freeBytes, it.totalBytes, it.targetFreeBytes) }
    val admission = if (freeBytes != null && selectedBytes > 0) Admission.admit(freeBytes, pendingNeed, stagingFactor, selectedBytes) else null
    val doesntFit = admission?.result == Admission.Result.DoesntFit
    val room = admission?.let { roomBytes(it.budget, stagingFactor) } ?: 0
    val boxState = tickState(view.visible, selected)
    val noun = show?.let { AddTorrentCopy.kindNouns[it] }

    Column(Modifier.fillMaxSize()) {
        LazyColumn(Modifier.weight(1f).padding(horizontal = MaglevSpacing.lg)) {
            item {
                Column(Modifier.padding(bottom = MaglevSpacing.md), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    KitText(meta.name, MaglevTheme.type.mono, colors.text, fontSize = MaglevTypeSize.lg, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    KitText(metaLine(meta.totalBytes, meta.files.size), MaglevTheme.type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                    SelectionSummary(
                        selectedCount = selected.size,
                        fileCount = meta.files.size,
                        selectedBytes = selectedBytes,
                        totalBytes = meta.totalBytes,
                        admission = admission,
                        pendingNeed = pendingNeed,
                        stagingFactor = stagingFactor,
                        free = free,
                        boxState = boxState,
                        counts = view.counts,
                        searchOpen = searchOpen,
                        query = query,
                        show = show,
                        onQuery = onQuery,
                        onShow = onShow,
                        onSortOpen = onSortOpen,
                        onToggleSearch = onToggleSearch,
                        onBox = { onBox(view.visible) },
                        onBiggestFirst = onBiggestFirst,
                        onCheckAgain = onCheckAgain,
                    )
                }
            }
            items(
                view.rows,
                key = { row ->
                    when (row) {
                        is FileListRow.Up -> "up"
                        is FileListRow.Folder -> "d:${row.node.path}"
                        is FileListRow.FileItem -> row.file.index.toString()
                    }
                },
            ) { row ->
                when (row) {
                    is FileListRow.Up -> UpRow(parent = row.parent, onPress = onGoUp)
                    is FileListRow.Folder -> FolderRow(
                        node = row.node,
                        selected = selected,
                        noun = noun,
                        onToggle = { onBox(row.node.all) },
                        onEnter = { onEnter(row.node.path) },
                    )
                    is FileListRow.FileItem -> FileRow(
                        file = row.file,
                        label = row.label,
                        checked = row.file.index in selected,
                        fitsIfUnticked = doesntFit && row.file.index in selected && fitsWithoutFile(selectedBytes, row.file.length, room, selected.size),
                        onToggle = onToggleFile,
                    )
                }
            }
            if (view.rows.isEmpty()) {
                item {
                    if (view.filtering) {
                        EmptyBlock(
                            icon = "search",
                            title = AddTorrentCopy.noMatchingTitle,
                            body = AddTorrentCopy.noMatchingBody,
                            secondary = blockAction(AddTorrentCopy.clearFilterButton) {
                                onShow(null)
                                onQuery("")
                            },
                        )
                    } else {
                        EmptyBlock(icon = "file", title = AddTorrentCopy.noFilesTitle, body = AddTorrentCopy.noFilesBody)
                    }
                }
            }
            item {
                Column(Modifier.padding(vertical = MaglevSpacing.md), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                    if (addError != null) {
                        if (addStopped) {
                            Banner(
                                title = AddTorrentCopy.engineStoppedTitle,
                                body = addError,
                                tone = BannerTone.Danger,
                                actionLabel = AddTorrentCopy.startEngine,
                                onAction = onStartEngine,
                                actionBeside = true,
                            )
                        } else {
                            Banner(title = AddTorrentCopy.addFailedTitle, body = addError, tone = BannerTone.Danger)
                        }
                    }
                }
            }
        }
        ActionBar(
            selectedCount = selected.size,
            selectedBytes = selectedBytes,
            doesntFit = doesntFit,
            adding = adding,
            queuedAdd = queuedAdd,
            onStart = onStart,
            onQueue = onQueue,
        )
    }
    if (sortOpen) SortSheet(sort = sort, onPick = onSort, onClose = onSortClose)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SelectionSummary(
    selectedCount: Int,
    fileCount: Int,
    selectedBytes: Long,
    totalBytes: Long,
    admission: Admission.Outcome?,
    pendingNeed: Long,
    stagingFactor: Int,
    free: FreeSpace?,
    boxState: TickState,
    counts: Map<ShowKind, Int>,
    searchOpen: Boolean,
    query: String,
    show: ShowKind?,
    onQuery: (String) -> Unit,
    onShow: (ShowKind?) -> Unit,
    onSortOpen: () -> Unit,
    onToggleSearch: () -> Unit,
    onBox: () -> Unit,
    onBiggestFirst: () -> Unit,
    onCheckAgain: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val doesntFit = admission?.result == Admission.Result.DoesntFit
    val room = admission?.let { roomBytes(it.budget, stagingFactor) } ?: 0
    val afterOthers = pendingNeed > 0
    val verdict: Pair<String, Color>? =
        when {
            admission == null -> null
            doesntFit -> AddTorrentCopy.over(formatBytes(overBytes(selectedBytes, room)), afterOthers) to colors.danger
            admission.result == Admission.Result.Tight -> AddTorrentCopy.tight(formatBytes(admission.leftAfter), afterOthers) to colors.warning
            else -> AddTorrentCopy.fits(formatBytes(admission.leftAfter), afterOthers) to colors.textMuted
        }
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(MaglevRadius.md))
            .background(colors.surface)
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
            .padding(MaglevSpacing.md),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            TriBox(
                state = boxState,
                label = if (boxState == TickState.All) AddTorrentCopy.deselectAll else AddTorrentCopy.selectAll,
                onToggle = onBox,
            )
            Column(Modifier.weight(1f)) {
                KitText(AddTorrentCopy.selectedOf(formatBytes(selectedBytes), formatBytes(totalBytes)), type.monoBold, colors.text, fontSize = MaglevTypeSize.md)
                KitText(verdict?.first ?: AddTorrentCopy.filesOf(selectedCount, fileCount), type.body, verdict?.second ?: colors.textMuted, fontSize = MaglevTypeSize.sm)
            }
            if (fileCount > 1) {
                PressableScale(
                    onPress = onToggleSearch,
                    modifier = Modifier.size(MaglevTouch.min).semantics { contentDescription = if (searchOpen) AddTorrentCopy.closeSearch else AddTorrentCopy.search },
                ) {
                    PixelIcon("search", size = 20.dp, color = colors.textMuted)
                }
            }
            PressableScale(onPress = onSortOpen, modifier = Modifier.size(MaglevTouch.min).semantics { contentDescription = AddTorrentCopy.sort }) {
                PixelIcon("sort", size = 20.dp, color = colors.textMuted)
            }
        }
        if (searchOpen) {
            TextField(
                value = query,
                onValueChange = onQuery,
                placeholder = AddTorrentCopy.filterPlaceholder,
                accessibilityLabel = AddTorrentCopy.filterLabel,
                clearable = true,
                clearLabel = AddTorrentCopy.clearFilter,
                size = FieldSize.Md,
                minLines = 1,
            )
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
            Chip(AddTorrentCopy.all, selected = show == null, onPress = { onShow(null) }, role = ChipRole.Radio)
            for (kind in SHOW_KINDS) {
                Chip(
                    AddTorrentCopy.kinds.getValue(kind),
                    selected = show == kind,
                    onPress = { onShow(if (show == kind) null else kind) },
                    count = counts[kind]?.takeIf { it > 0 },
                    role = ChipRole.Radio,
                )
            }
        }
        if (doesntFit) {
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(AddTorrentCopy.checkAgain, onCheckAgain, variant = ButtonVariant.Ghost)
                Button(AddTorrentCopy.biggestFirst, onBiggestFirst, variant = ButtonVariant.Ghost, accessibilityLabel = AddTorrentCopy.biggestFirstHint)
            }
        }
        if (free != null && free.mode == "staging") {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                StagingRow(AddTorrentCopy.stagingMaglev, AddTorrentCopy.stagingFree(formatBytes(free.freeBytes)))
                free.targetFreeBytes?.let { StagingRow(AddTorrentCopy.stagingTarget, AddTorrentCopy.stagingFree(formatBytes(it))) }
                KitText(AddTorrentCopy.stagingNote, type.body, colors.textMuted, fontSize = MaglevTypeSize.xs)
            }
        }
    }
}

@Composable
private fun StagingRow(label: String, value: String) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        KitText(label, type.body, colors.textMuted, fontSize = MaglevTypeSize.xs)
        KitText(value, type.mono, colors.text, fontSize = MaglevTypeSize.xs)
    }
}

@Composable
private fun UpRow(parent: String, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val parentName = dirName(parent)
    PressableScale(
        onPress = onPress,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .padding(bottom = MaglevSpacing.sm)
            .clip(RoundedCornerShape(MaglevRadius.md))
            .background(colors.surface)
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
            .semantics { contentDescription = AddTorrentCopy.upLabel(parentName.ifEmpty { AddTorrentCopy.allFiles }) },
    ) {
        Row(Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.md), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
            PixelIcon("back", size = 20.dp, color = colors.textMuted)
            Column(Modifier.weight(1f)) {
                KitText(AddTorrentCopy.upTitle, type.mono, colors.text, fontSize = MaglevTypeSize.md)
                KitText(if (parentName.isEmpty()) AddTorrentCopy.backToAll else AddTorrentCopy.backTo(parentName), type.mono, colors.textMuted, fontSize = MaglevTypeSize.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun FolderRow(node: DirNode, selected: Set<Int>, noun: String?, onToggle: () -> Unit, onEnter: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val ticked = tickTotals(node.all, selected)
    val state = tickState(node.all, selected)
    val folder = folderLine(node.bytes, ticked, node.all.size, noun = noun)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(bottom = MaglevSpacing.sm)
            .alpha(if (folder.skipped) 0.6f else 1f)
            .clip(RoundedCornerShape(MaglevRadius.md))
            .background(if (state == TickState.None) Color.Transparent else colors.surface)
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TriBox(state = state, label = AddTorrentCopy.tickFolder(node.name), onToggle = onToggle)
        PressableScale(
            onPress = onEnter,
            modifier = Modifier
                .weight(1f)
                .heightIn(min = MaglevTouch.min)
                .semantics { contentDescription = folderSpoken(node.name, node.all.size, ticked.count, noun = noun) },
        ) {
            Row(
                Modifier.fillMaxWidth().padding(end = MaglevSpacing.md, top = MaglevSpacing.sm, bottom = MaglevSpacing.sm),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                PixelIcon("folder", size = 20.dp, color = colors.textMuted)
                Column(Modifier.weight(1f)) {
                    KitText(node.name, type.mono, colors.text, fontSize = MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    KitText(folder.line, type.mono, colors.textMuted, fontSize = MaglevTypeSize.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                PixelIcon("chevron-right", size = 20.dp, color = colors.textMuted)
            }
        }
    }
}

@Composable
private fun FileRow(
    file: TreeFile,
    label: String,
    checked: Boolean,
    fitsIfUnticked: Boolean,
    onToggle: (Int, Boolean) -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier
            .fillMaxWidth()
            .padding(bottom = MaglevSpacing.sm)
            .alpha(if (checked) 1f else 0.6f)
            .clip(RoundedCornerShape(MaglevRadius.md))
            .background(if (checked) colors.surface else Color.Transparent)
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md)),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
    ) {
        FileBox(checked = checked, label = AddTorrentCopy.includeFile(label, formatBytes(file.length)), onToggle = { onToggle(file.index, it) })
        PressableScale(
            onPress = { onToggle(file.index, !checked) },
            modifier = Modifier
                .weight(1f)
                .heightIn(min = MaglevTouch.min)
                .semantics { contentDescription = AddTorrentCopy.fileLabel(label, formatBytes(file.length)) },
        ) {
            Row(
                Modifier.fillMaxWidth().padding(end = MaglevSpacing.md, top = MaglevSpacing.sm, bottom = MaglevSpacing.sm),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                PixelIcon(fileGlyph(file.path), size = 20.dp, color = if (checked) colors.textMuted else colors.textFaint)
                Column(Modifier.weight(1f)) {
                    KitText(label, type.mono, if (checked) colors.text else colors.textMuted, fontSize = MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    KitText(if (checked) formatBytes(file.length) else AddTorrentCopy.skippedSize(formatBytes(file.length)), type.mono, colors.textMuted, fontSize = MaglevTypeSize.xs)
                    if (checked && fitsIfUnticked) {
                        KitText(AddTorrentCopy.skipToFit, type.body, colors.accentText, fontSize = MaglevTypeSize.xs)
                    }
                }
            }
        }
    }
}

private fun fileGlyph(path: String): String =
    when (fileKind(path)) {
        "video" -> "file-video"
        "audio" -> "file-audio"
        "image" -> "file-image"
        "archive" -> "file-archive"
        "doc" -> "file-doc"
        "app" -> "file-app"
        "disc" -> "file-disc"
        else -> "file"
    }

/** A 44 dp target around the drawn box, for one file. */
@Composable
private fun FileBox(checked: Boolean, label: String, onToggle: (Boolean) -> Unit) {
    Box(
        Modifier
            .size(MaglevTouch.min)
            .toggleable(value = checked, role = Role.Checkbox, onValueChange = onToggle)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        DrawnBox(checked = checked, mixed = false)
    }
}

/** A folder's box: all, some (indeterminate) or none. */
@Composable
private fun TriBox(state: TickState, label: String, onToggle: () -> Unit) {
    val toggleState =
        when (state) {
            TickState.All -> ToggleableState.On
            TickState.Some -> ToggleableState.Indeterminate
            TickState.None -> ToggleableState.Off
        }
    Box(
        Modifier
            .size(MaglevTouch.min)
            .triStateToggleable(state = toggleState, role = Role.Checkbox, onClick = onToggle)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        DrawnBox(checked = state == TickState.All, mixed = state == TickState.Some)
    }
}

@Composable
private fun DrawnBox(checked: Boolean, mixed: Boolean) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(4.dp)
    Box(
        Modifier
            .size(22.dp)
            .clip(shape)
            .background(if (checked) colors.accent else Color.Transparent)
            .border(1.dp, if (checked || mixed) colors.accent else colors.borderStrong, shape),
        contentAlignment = Alignment.Center,
    ) {
        when {
            checked -> PixelIcon("check", size = 16.dp, color = colors.onAccent)
            mixed -> Box(Modifier.size(width = 10.dp, height = 2.dp).background(colors.accent))
        }
    }
}

@Composable
private fun ActionBar(
    selectedCount: Int,
    selectedBytes: Long,
    doesntFit: Boolean,
    adding: Boolean,
    queuedAdd: Boolean,
    onStart: () -> Unit,
    onQueue: () -> Unit,
) {
    val colors = MaglevTheme.colors
    Column(Modifier.fillMaxWidth().background(colors.bg)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        Column(Modifier.padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(
                startLabel(selectedCount, selectedBytes),
                onStart,
                fullWidth = true,
                loading = adding && !queuedAdd,
                disabled = selectedCount == 0 || doesntFit || adding,
            )
            Button(
                AddTorrentCopy.addToQueue,
                onQueue,
                variant = ButtonVariant.Secondary,
                size = ButtonSize.Lg,
                fullWidth = true,
                loading = queuedAdd && adding,
                disabled = (adding && !(queuedAdd && adding)) || selectedCount == 0,
            )
        }
    }
}

@Composable
private fun SortSheet(sort: FileSort, onPick: (FileSort) -> Unit, onClose: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Sheet(visible = true, onClose = onClose, title = AddTorrentCopy.sortTitle) {
        for (key in FileSortKey.entries) {
            SortRow(AddTorrentCopy.sortKeys.getValue(key), selected = sort.key == key) { onPick(sort.copy(key = key)) }
        }
        SortRow(AddTorrentCopy.ascending, selected = sort.ascending) { onPick(sort.copy(ascending = true)) }
        SortRow(AddTorrentCopy.descending, selected = !sort.ascending) { onPick(sort.copy(ascending = false)) }
    }
}

@Composable
private fun SortRow(label: String, selected: Boolean, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(MaglevRadius.md))
            .background(if (selected) colors.selBg else Color.Transparent)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onPress)
            .padding(horizontal = MaglevSpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(label, type.bodyStrong, colors.text, Modifier.weight(1f), MaglevTypeSize.base)
        if (selected) PixelIcon("check", size = 20.dp, color = colors.accentText)
    }
}
