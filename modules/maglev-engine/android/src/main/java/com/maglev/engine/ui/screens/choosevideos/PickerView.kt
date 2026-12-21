package com.maglev.engine.ui.screens.choosevideos

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.random.Random

/** The playlist's own page size: Kotlin reads 100 entries from `start`. */
internal const val PLAYLIST_PAGE = 100

/** How long the button's squeeze into the bar is given before the screen changes. */
private const val MORPH_SETTLE_MS = 220L

private enum class PickerPhase { Reading, Ready, Error }

/**
 * Choose videos with a playlist link: reads the list, lets the person tick videos, and hands the
 * picks to the queue (app/choose-videos.tsx, PickerView). Every state the RN screen has is here:
 * reading (with Cancel), a sign-in error block, a plain error card, and the list with its
 * header, rows, load-more footer and bottom bar.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun PickerView(
    url: String,
    onClose: () -> Unit,
    navigation: ComposeNavigation,
    host: ChooseVideosHost,
    prefs: VideoPrefs,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val music = remember(url) { url.isNotEmpty() && host.isMusic(url) }
    val copy = remember(music) { playlistCopy(music) }
    val reduceMotion = rememberReduceMotion()
    val scope = rememberCoroutineScope()

    var phase by remember { mutableStateOf(PickerPhase.Reading) }
    var error by remember { mutableStateOf("") }
    var errorCode by remember { mutableStateOf<String?>(null) }
    var errorDetails by remember { mutableStateOf<VideoSiteErrorDetails?>(null) }
    var accountSite by remember { mutableStateOf<String?>(null) }
    var useAccount by remember { mutableStateOf(true) }
    var alsoNextTime by remember { mutableStateOf(false) }
    var title by remember { mutableStateOf("") }
    var entries by remember { mutableStateOf<List<PlaylistEntry>>(emptyList()) }
    var total by remember { mutableStateOf<Int?>(null) }
    var more by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }
    var moreFailed by remember { mutableStateOf(false) }
    var picked by remember { mutableStateOf<Set<String>>(emptySet()) }
    var quality by remember { mutableStateOf<PlaylistQuality?>(null) }
    var rangeOpen by remember { mutableStateOf(false) }
    var from by remember { mutableStateOf("") }
    var to by remember { mutableStateOf("") }
    var starting by remember { mutableStateOf(false) }
    var startError by remember { mutableStateOf("") }
    var nextStart by remember { mutableIntStateOf(1) }
    var token by remember { mutableIntStateOf(0) }
    var mode by remember { mutableStateOf<String?>(null) }
    var readId by remember { mutableStateOf<String?>(null) }
    var signInStatus by remember { mutableStateOf<SignInBlockStatus?>(null) }
    var arriving by remember { mutableStateOf(false) }

    val chosen = quality ?: defaultPlaylistQuality(prefs.streamQuality, prefs.videoType, music)
    val count = picked.size

    suspend fun read(readMode: String? = null) {
        if (url.isEmpty()) {
            errorCode = "PLAYLIST_EMPTY"
            errorDetails = null
            error = videoSiteErrorMessage("PLAYLIST_EMPTY")
            phase = PickerPhase.Error
            return
        }
        readId?.let { host.cancelRead(it) }
        val mine = ++token
        mode = readMode
        phase = PickerPhase.Reading
        nextStart = 1
        accountSite = null
        val id = newReadId(System.currentTimeMillis(), Random.nextInt().toString(36).trimStart('-'))
        readId = id
        val res = host.resolvePlaylist(url, 1, id, readMode)
        if (readId == id) readId = null
        if (mine != token) return
        if (!res.ok) {
            errorCode = res.code
            errorDetails = res.details
            error = videoSiteErrorMessage(res.code, res.details)
            phase = PickerPhase.Error
            return
        }
        val info = buildPlaylistInfo(res.json) { host.isMusic(it) }
        if (info == null || info.entries.isEmpty()) {
            errorCode = "PLAYLIST_EMPTY"
            errorDetails = null
            error = videoSiteErrorMessage("PLAYLIST_EMPTY")
            phase = PickerPhase.Error
            return
        }
        nextStart = info.next ?: 1 + PLAYLIST_PAGE
        title = info.title
        entries = info.entries
        total = info.total
        more = info.truncated
        moreFailed = false
        picked = info.entries.filter { !it.unavailable }.map { it.url }.toSet()
        useAccount = true
        alsoNextTime = false
        val used = if (res.signInUsed) res.signInSite else null
        if (used != null) {
            val status = host.signInStatus(used)
            if (mine != token) return
            if (status.ok && !status.listed) accountSite = used
        }
        phase = PickerPhase.Ready
        arriving = true
        delay(1000)
        arriving = false
    }

    LaunchedEffect(url) { read() }
    // Leaving the screen stops the read it is waiting on, like the RN cleanup.
    androidx.compose.runtime.DisposableEffect(url) {
        onDispose {
            token++
            readId?.let { host.cancelRead(it) }
        }
    }
    // The sign-in block's status, read again when the code or site changes.
    LaunchedEffect(errorCode, errorDetails?.site) {
        val site = errorDetails?.site
        signInStatus =
            if (site == null) {
                null
            } else {
                val st = host.signInStatus(site)
                if (st.ok) SignInBlockStatus(known = st.known, browserAvailable = st.browserAvailable, fileCovers = st.fileCovers) else null
            }
    }

    val toggle: (PlaylistEntry, Boolean) -> Unit = { e, on ->
        if (!e.unavailable) {
            picked = if (on) picked + e.url else picked - e.url
        }
    }
    val selectAll = { picked = entries.filter { !it.unavailable }.map { it.url }.toSet() }
    val clearAll = { picked = emptySet<String>() }
    val rangeIdx = rangeIndexes(from, to, entries.size)
    val rangeBad = rangeError(from, to, entries.size, copy)
    val applyRange = {
        if (rangeIdx != null) {
            picked = picked + rangeIdx.filter { !entries[it].unavailable }.map { entries[it].url }
            rangeOpen = false
        }
    }

    fun start() {
        if (starting || count == 0) return
        scope.launch {
            starting = true
            startError = ""
            val request = queueRequest(title, url, chosen, entries, picked, total, more, prefs, accountSite, useAccount, copy)
            val res = host.startQueue(request)
            if (!res.ok) {
                starting = false
                startError = if (res.code != null && VIDEO_SITE_MESSAGES.containsKey(res.code)) videoSiteErrorMessage(res.code, res.details) else copy.startFailed
                return@launch
            }
            // Also use it next time: the site joins the list. The queue already runs, so a refusal costs nothing.
            if (accountSite != null && alsoNextTime) host.addSite(accountSite!!)
            // The button has become the bar: let it finish before the screen changes (nothing to wait for with reduce motion).
            if (!reduceMotion) delay(MORPH_SETTLE_MS)
            starting = false
            navigation.replace(Href.Named("/choose-videos", mapOf("queue" to res.id)))
        }
    }

    val openBrowser: () -> Unit = {
        val params = buildMap { if (url.isNotEmpty()) put("url", url); put("open", System.currentTimeMillis().toString(36)) }
        navigation.replace(Href.Named("/browser", params))
    }
    val openSignIn: (String) -> Unit = { site ->
        navigation.push(Href.Named("/browser", mapOf("url" to signInPageFor(site, url), "signInFor" to site)))
    }

    // --- reading -------------------------------------------------------------------------------
    if (phase == PickerPhase.Reading) {
        ChooseVideosPage(copy.title, onClose) {
            Column(
                Modifier.fillMaxSize().padding(horizontal = MaglevSpacing.xxxl),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg, Alignment.CenterVertically),
            ) {
                KitText(
                    copy.reading,
                    type.bodyStrong,
                    colors.text,
                    Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    MaglevTypeSize.xl,
                    textAlign = TextAlign.Center,
                )
                Box(Modifier.fillMaxWidth(0.7f)) { ProgressBar(indeterminate = true, decorative = true) }
                Button(label = "Cancel", variant = ButtonVariant.Ghost, onPress = onClose)
            }
        }
        return
    }

    // --- a sign-in error ------------------------------------------------------------------------
    if (phase == PickerPhase.Error && errorCode != null && isSignInCode(errorCode)) {
        val model =
            signInBlock(
                SignInBlockInput(
                    code = errorCode!!,
                    details = errorDetails,
                    status = signInStatus,
                    privateOnFallback = prefs.privateBrowsing && !host.privateProfiles(),
                ),
            )
        ChooseVideosPage(copy.title, onClose, scroll = true) {
            SignInErrorBlock(
                model = model,
                onButton = { id ->
                    when (id) {
                        SignInButtonId.SignIn, SignInButtonId.AnotherAccount -> errorDetails?.site?.trim()?.takeIf { it.isNotEmpty() }?.let(openSignIn)
                        SignInButtonId.TryWithAccount -> scope.launch { read("on") }
                        SignInButtonId.Retry -> scope.launch { read("auto") }
                        SignInButtonId.OtherWays, SignInButtonId.OpenCookiesFile ->
                            navigation.push(Href.Named("/settings/video-sites-sign-in", mapOf("other" to "1")))
                        SignInButtonId.OpenSettings -> navigation.push(Href.Path("/settings/browser-privacy"))
                        SignInButtonId.Close -> onClose()
                    }
                },
                onOpenSettings = { navigation.push(Href.Path("/settings/browser-privacy")) },
            )
        }
        return
    }

    // --- a plain error --------------------------------------------------------------------------
    if (phase == PickerPhase.Error) {
        val steps = videoSiteErrorAction(errorCode)
        fun action(step: VideoSiteErrorStep): EmptyBlockAction =
            when (step) {
                VideoSiteErrorStep.Browser -> EmptyBlockAction("Open in Maglev's browser", openBrowser)
                VideoSiteErrorStep.Close -> EmptyBlockAction(copy.back, onClose)
                else -> EmptyBlockAction(copy.tryAgain, onPress = { scope.launch { read() } })
            }
        val ownTitle = errorCode?.let { videoReadErrorTitle(it) }
        val shownTitle = if (ownTitle != null && ownTitle != videoReadErrorTitle(null)) ownTitle else copy.readFailedTitle
        ChooseVideosPage(copy.title, onClose) {
            EmptyBlock(
                icon = "warning",
                error = true,
                title = shownTitle,
                body = error,
                primary = action(steps.primary),
                secondary = steps.secondary?.let { action(it) } ?: if (steps.primary == VideoSiteErrorStep.Close) null else EmptyBlockAction(copy.back, onClose),
            )
        }
        return
    }

    // --- the list -------------------------------------------------------------------------------
    ChooseVideosPage(copy.title, onClose) {
        LazyColumn(Modifier.weight(1f)) {
            item {
                Column(
                    Modifier.fillMaxWidth().padding(MaglevSpacing.lg),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                    horizontalAlignment = Alignment.Start,
                ) {
                    KitText(
                        title,
                        type.heading,
                        colors.text,
                        Modifier.semantics { heading() },
                        MaglevTypeSize.xl,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val shown = showingFirst(entries.size, more, total, copy)
                    if (shown != null) KitText(shown, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                    KitText(
                        pickedLine(count, entries.size, copy),
                        type.bodyStrong,
                        colors.text,
                        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        MaglevTypeSize.lg,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    ) {
                        Button(label = copy.selectAll, variant = ButtonVariant.Secondary, onPress = selectAll)
                        Button(label = copy.clear, variant = ButtonVariant.Secondary, onPress = clearAll)
                        Button(
                            label = copy.pickRange,
                            variant = ButtonVariant.Secondary,
                            onPress = {
                                from = ""
                                to = ""
                                rangeOpen = true
                            },
                        )
                    }
                    ChooseVideosChipGroup(
                        label = copy.qualityLabel,
                        options = qualityOptions(copy),
                        value = chosen,
                        onChange = { quality = it },
                    )
                }
            }
            itemsIndexed(entries, key = { _, e -> e.url }) { index, e ->
                val on = e.url in picked
                ArrivalSlide(arriving, index) {
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = MaglevTouch.min).padding(horizontal = MaglevSpacing.sm),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(
                            checked = on,
                            onChange = { next -> toggle(e, next) },
                            accessibilityLabel = "${index + 1}. ${e.title}",
                            disabled = e.unavailable,
                        )
                        PressableScale(
                            onPress = { toggle(e, !on) },
                            enabled = !e.unavailable,
                            modifier = Modifier.weight(1f).heightIn(min = MaglevTouch.min).a11yHidden(),
                        ) {
                            Row(
                                Modifier.fillMaxWidth().padding(vertical = MaglevSpacing.sm).padding(end = MaglevSpacing.lg),
                                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                RowThumb(e.thumbnail, Modifier.size(width = 96.dp, height = 54.dp))
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                                    KitText(
                                        "${index + 1}. ${e.title}",
                                        type.mono,
                                        if (e.unavailable) colors.textMuted else colors.text,
                                        fontSize = MaglevTypeSize.md,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    val dur = formatPlaylistDuration(e.durationSec)
                                    if (e.unavailable) {
                                        KitText(copy.unavailable, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                                    } else if (dur.isNotEmpty()) {
                                        KitText(dur, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if (more) {
                item {
                    Column(Modifier.fillMaxWidth().padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                        if (moreFailed) KitText(videoSiteErrorMessage("SITE_FAILED"), type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                        Button(
                            label = if (loadingMore) copy.loadingMore else copy.loadMore,
                            variant = ButtonVariant.Secondary,
                            disabled = loadingMore,
                            fullWidth = true,
                            onPress = {
                                if (!loadingMore) {
                                    scope.launch {
                                        loadingMore = true
                                        moreFailed = false
                                        val mine = token
                                        val id = newReadId(System.currentTimeMillis(), Random.nextInt().toString(36).trimStart('-'))
                                        readId = id
                                        val res = host.resolvePlaylist(url, nextStart, id, mode)
                                        if (readId == id) readId = null
                                        if (mine != token) return@launch
                                        loadingMore = false
                                        val info = if (res.ok) buildPlaylistInfo(res.json) { host.isMusic(it) } else null
                                        if (info == null) {
                                            moreFailed = true
                                            return@launch
                                        }
                                        nextStart = info.next ?: (nextStart + PLAYLIST_PAGE)
                                        val seen = entries.map { it.url }.toSet()
                                        val fresh = info.entries.filter { it.url !in seen }
                                        entries = entries + fresh
                                        picked = picked + fresh.filter { !it.unavailable }.map { it.url }
                                        more = info.truncated
                                    }
                                }
                            },
                        )
                    }
                }
            }
        }
        Column {
            Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
            Column(Modifier.padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                if (accountSite != null) {
                    ListRow(
                        title = signInCopy.queueUseAccount(count),
                        accessory = {
                            Toggle(value = useAccount, onValueChange = { useAccount = it }, accessibilityLabel = signInCopy.queueUseAccount(count), disabled = starting)
                        },
                    )
                    ListRow(
                        title = signInCopy.queueNextTime(accountSite!!),
                        accessory = {
                            Toggle(value = alsoNextTime, onValueChange = { alsoNextTime = it }, accessibilityLabel = signInCopy.queueNextTime(accountSite!!), disabled = starting)
                        },
                    )
                    if (accountSite == "youtube.com") {
                        KitText(signInCopy.ytRisk, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                    }
                }
                capNote(count, copy)?.let { KitText(it, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm) }
                if (startError.isNotEmpty()) {
                    KitText(
                        startError,
                        type.body,
                        colors.danger,
                        Modifier.semantics { liveRegion = LiveRegionMode.Assertive },
                        MaglevTypeSize.md,
                    )
                }
                MorphButton(
                    label = downloadLabel(count, copy),
                    morphed = starting,
                    disabled = count == 0,
                    onPress = { start() },
                )
            }
        }
    }

    if (rangeOpen) {
        Sheet(visible = rangeOpen, onClose = { rangeOpen = false }, title = copy.rangeTitle, subtitle = copy.rangeHelper) {
            Column(Modifier.padding(bottom = MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                TextField(
                    value = from,
                    onValueChange = { from = it.take(5) },
                    label = copy.from,
                    placeholder = "1",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    mono = true,
                    onSurface = true,
                )
                TextField(
                    value = to,
                    onValueChange = { to = it.take(5) },
                    label = copy.to,
                    placeholder = entries.size.toString(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    mono = true,
                    onSurface = true,
                    error = rangeBad,
                )
                Button(
                    label = copy.pickThese,
                    size = ButtonSize.Lg,
                    fullWidth = true,
                    disabled = rangeIdx == null,
                    onPress = { applyRange() },
                )
            }
        }
    }
}

/**
 * The error block of a video that needs your account, or that failed with it: icon, title, body,
 * the signed-in line and the buttons for the code (the first is filled), plus the private
 * browsing dialog when signing in can't last. Port of SignInErrorBlock in
 * components/videoSites/SignInBlock.tsx; the words and buttons are signInBlock's.
 */
@Composable
private fun SignInErrorBlock(
    model: SignInBlockModel,
    onButton: (SignInButtonId) -> Unit,
    onOpenSettings: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var privateAsk by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.xxxl),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier
                .size(56.dp)
                .background(colors.surfaceRaised, RoundedCornerShape(MaglevRadius.lg))
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg)),
            contentAlignment = Alignment.Center,
        ) {
            PixelIcon(model.icon.name.lowercase(), size = 24.dp, color = if (model.icon == SignInIcon.Clock) colors.textMuted else colors.warning)
        }
        Column(
            Modifier.fillMaxWidth().padding(top = MaglevSpacing.lg).semantics(mergeDescendants = true) { contentDescription = model.a11yLabel },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            KitText(
                model.title,
                type.bodyStrong,
                colors.text,
                Modifier.semantics { heading() },
                MaglevTypeSize.xl,
                textAlign = TextAlign.Center,
            )
            KitText(
                model.body,
                type.body,
                colors.textMuted,
                Modifier.padding(top = MaglevSpacing.sm),
                MaglevTypeSize.md,
                textAlign = TextAlign.Center,
            )
            if (model.signedInLine != null) {
                Row(
                    Modifier.padding(top = MaglevSpacing.lg),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    PixelIcon("check", size = 16.dp, color = colors.success)
                    KitText(model.signedInLine, type.bodyStrong, colors.success, fontSize = MaglevTypeSize.md)
                }
            }
        }
        Column(
            Modifier.fillMaxWidth().padding(top = MaglevSpacing.xl),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            model.buttons.forEach { b ->
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                    Button(
                        label = b.label,
                        variant = if (b.primary) ButtonVariant.Primary else ButtonVariant.Secondary,
                        fullWidth = true,
                        onPress = {
                            if (model.askPrivateFirst && (b.id == SignInButtonId.SignIn || b.id == SignInButtonId.AnotherAccount)) {
                                privateAsk = true
                            } else {
                                onButton(b.id)
                            }
                        },
                    )
                    if (b.caption != null) {
                        KitText(b.caption, type.body, colors.textMuted, Modifier.fillMaxWidth(), MaglevTypeSize.sm, textAlign = TextAlign.Center)
                    }
                }
            }
        }
    }
    if (privateAsk) {
        Dialog(onDismissRequest = { privateAsk = false }) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(colors.surface, RoundedCornerShape(MaglevRadius.lg))
                    .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg))
                    .padding(MaglevSpacing.lg),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            ) {
                KitText(signInCopy.privateSignInTitle, type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.lg)
                KitText(signInCopy.privateSignInBody, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(
                        label = signInCopy.openSettings,
                        fullWidth = true,
                        modifier = Modifier.weight(1f),
                        onPress = {
                            privateAsk = false
                            onOpenSettings()
                        },
                    )
                    Button(
                        label = signInCopy.close,
                        variant = ButtonVariant.Secondary,
                        fullWidth = true,
                        modifier = Modifier.weight(1f),
                        onPress = { privateAsk = false },
                    )
                }
            }
        }
    }
}
