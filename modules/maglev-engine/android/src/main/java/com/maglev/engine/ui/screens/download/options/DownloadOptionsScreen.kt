package com.maglev.engine.ui.screens.download.options

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.selection.toggleable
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.DownloadOptionsStore
import com.maglev.engine.ui.data.DownloadPrefs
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
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.SegmentOption
import com.maglev.engine.ui.kit.SegmentedControl
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import com.maglev.engine.videosites.VideoHosts
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Download options (US15): every choice for one video link - picture quality, sound language and
 * quality, subtitles, file name, folder - or a post's items, or the waiting, reading and error
 * states before them. The Compose port of app/download-options.tsx, drawing the one state the
 * [DownloadOptionsStore] holds and sending every action back to it.
 *
 * The route's params are read once, as useLocalSearchParams did; a second link on top starts the
 * store over. The read is cancelled when the screen leaves, and an answer that lands after it is
 * dropped by the store's one-read rule.
 */
@Composable
internal fun DownloadOptionsScreen(
    params: Map<String, String>,
    navigation: ComposeNavigation,
    store: DownloadOptionsStore,
) {
    val ui by store.ui.collectAsState()
    val save by store.save.collectAsState()
    val admission by store.admission.collectAsState()
    val prefs by store.prefsState.collectAsState()
    val view = DownloadOptionsView.of(ui, prefs, doesntFit = admission.doesntFit, saveBlocked = save.blocked)
    val scope = rememberCoroutineScope()
    // One open per link, as the RN screen's key is `url|holder`: a new map with the same params must not restart it.
    val link =
        remember(params["url"], params["holder"], params["since"], params["from"], params["account"], params["fresh"], params["private"]) {
            linkParams(params)
        }

    LaunchedEffect(link) {
        store.open(link)
        store.start()
    }
    // The stale answer is read again behind the form, keeping every choice.
    LaunchedEffect(ui.phase, ui.readAt, ui.adding, ui.langOpen, ui.subsOpen, ui.refresh) {
        val wait = store.msUntilRefresh() ?: return@LaunchedEffect
        delay(wait)
        store.refreshIfStale()
    }
    // A tap that waited for a fresh read starts now that it is in.
    LaunchedEffect(ui.startTick) {
        if (ui.startTick > 0) store.startAfterRead()
    }

    Column(Modifier.fillMaxSize().background(MaglevTheme.colors.bg).safeDrawingPadding()) {
        DownloadOptionsHeader(DownloadOptionsCopy.title, onBack = store::close)
        when (ui.phase) {
            DownloadPhase.Ask -> AskState(host = VideoHosts.hostOf(ui.url) ?: ui.url, onRead = { scope.launch { store.startRead(fresh = false, takeOver = null) } })
            DownloadPhase.Reading -> ReadingState(readAgain = ui.info != null, onCancel = store::close)
            DownloadPhase.Error ->
                if (DownloadErrorCopy.isSignInCode(ui.errorCode)) {
                    SignInErrorState(ui, store, scope)
                } else {
                    ErrorState(ui, store, scope)
                }
            DownloadPhase.Open ->
                if (view.itemMode) {
                    ItemBody(ui, view, save, admission, store, prefs, scope)
                } else {
                    ChoicesBody(ui, view, save, admission, store, prefs, scope)
                }
        }
    }

    if (ui.langOpen) {
        Sheet(visible = true, onClose = store::closeLanguageSheet, title = DownloadOptionsCopy.soundLanguage) {
            DownloadOptionsLogic.orderTracks(ui.info?.audioTracks.orEmpty(), prefs.phoneLanguage).forEach { track ->
                ListRow(
                    title = DownloadOptionsLogic.soundLanguageName(track),
                    subtitle = DownloadOptionsLogic.soundLanguageTag(track),
                    selected = track.key == (ui.trackKey ?: ui.info?.trackKey),
                    onPress = { store.pickLanguage(track.key) },
                )
            }
        }
    }
    if (ui.subsOpen) {
        val (own, auto) = DownloadOptionsLogic.splitSubtitles(ui.info?.subtitles.orEmpty())
        Sheet(
            visible = true,
            onClose = store::closeSubtitleSheet,
            title = DownloadOptionsCopy.subtitleLanguages,
            subtitle = DownloadOptionsCopy.subtitleLanguagesBody,
        ) {
            own.forEach { SubtitleRow(it, ui.subLangs.contains(it.language), store) }
            if (auto.isNotEmpty()) SectionLabel(DownloadOptionsCopy.madeAutomatically)
            auto.forEach { SubtitleRow(it, ui.subLangs.contains(it.language), store, note = DownloadOptionsCopy.madeAutomaticallyBody) }
            Button(DownloadOptionsCopy.done, onPress = store::closeSubtitleSheet, size = ButtonSize.Lg, fullWidth = true, modifier = Modifier.padding(top = MaglevSpacing.md))
        }
    }
}

/** The route's params, as app/download-options.tsx reads them. */
private fun linkParams(params: Map<String, String>): DownloadLinkParams {
    val url = params["url"]?.trim().orEmpty()
    val since = params["since"]?.takeIf { Regex("^\\d{1,15}$").matches(it) }?.toLongOrNull()
    val handoff = params["from"] == "add-link"
    val account = if (handoff && (params["account"] == "on" || params["account"] == "off")) SignInMode.fromWire(params["account"]) else null
    return DownloadLinkParams(
        url = url,
        holder = params["holder"]?.takeIf { it.isNotEmpty() },
        since = since,
        handoff = handoff,
        account = account,
        fresh = handoff && params["fresh"] == "1",
        privateOpen = params["private"] == "1",
    )
}

@Composable
private fun DownloadOptionsHeader(title: String, onBack: () -> Unit) {
    val colors = MaglevTheme.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(icon = "back", accessibilityLabel = "Go back", onPress = onBack)
        KitText(
            title,
            MaglevTheme.type.heading,
            colors.text,
            Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
            MaglevTypeSize.xl,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

// ---------- waiting, reading, error ----------

@Composable
private fun AskState(host: String, onRead: () -> Unit) {
    EmptyBlock(
        icon = "file-video",
        title = DownloadOptionsCopy.readThisFrom(host),
        body = DownloadOptionsCopy.readThisBody,
        primary = EmptyBlockAction(DownloadOptionsCopy.readThis, onRead),
    )
}

@Composable
private fun ReadingState(readAgain: Boolean, onCancel: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(horizontal = MaglevSpacing.xxxl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        KitText(
            if (readAgain) DownloadOptionsCopy.readAgain else DownloadOptionsCopy.reading,
            MaglevTheme.type.bodyStrong,
            MaglevTheme.colors.text,
            Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            MaglevTypeSize.xl,
        )
        ProgressBar(Modifier.padding(vertical = MaglevSpacing.lg).fillMaxWidth(0.7f), indeterminate = true, decorative = true)
        Button(DownloadOptionsCopy.cancel, onPress = onCancel, variant = ButtonVariant.Ghost)
    }
}

@Composable
private fun ErrorState(ui: DownloadOptionsUi, store: DownloadOptionsStore, scope: kotlinx.coroutines.CoroutineScope) {
    val post = ui.post
    val (primary, secondary) = DownloadErrorCopy.actions(ui.errorCode)
    val canRetry = primary == "retry" || secondary == "retry"
    val toBrowser = primary == "browser" || secondary == "browser"
    val title = if (ui.url.isNotEmpty()) DownloadErrorCopy.title(ui.errorCode, post) else "Couldn't use this link"
    val body = ui.errorText ?: DownloadErrorCopy.body(ui.errorCode, ui.errorDetails, post)
    val first =
        when {
            canRetry -> EmptyBlockAction(DownloadOptionsCopy.tryAgain, { scope.launch { store.readAgain() } })
            toBrowser -> EmptyBlockAction(DownloadOptionsCopy.openInBrowser, store::openInBrowser)
            else -> EmptyBlockAction(DownloadOptionsCopy.close, store::close)
        }
    EmptyBlock(
        icon = "warning",
        title = title,
        body = body,
        error = true,
        primary = first,
        secondary = if (canRetry && toBrowser) EmptyBlockAction(DownloadOptionsCopy.openInBrowser, store::openInBrowser) else null,
    )
}

@Composable
private fun SignInErrorState(ui: DownloadOptionsUi, store: DownloadOptionsStore, scope: kotlinx.coroutines.CoroutineScope) {
    val code = ui.errorCode ?: return
    val site = ui.errorDetails?.site
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(MaglevSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        KitText(DownloadErrorCopy.title(code), MaglevTheme.type.bodyStrong, MaglevTheme.colors.text, fontSize = MaglevTypeSize.xl)
        KitText(DownloadErrorCopy.body(code, ui.errorDetails), MaglevTheme.type.body, MaglevTheme.colors.textMuted)
        if (site != null) {
            Button(
                "Sign in to ${VideoHosts.displayName(ui.url, null, site)}",
                onPress = { store.openSignInTab() },
                variant = ButtonVariant.Primary,
                fullWidth = true,
            )
        }
        Button("Try again with my account", onPress = { scope.launch { store.startRead(fresh = true, takeOver = null, mode = SignInMode.On) } }, fullWidth = true)
        Button(DownloadOptionsCopy.tryAgain, onPress = { scope.launch { store.readAgain() } }, variant = ButtonVariant.Secondary, fullWidth = true)
        Button(DownloadOptionsCopy.close, onPress = store::close, variant = ButtonVariant.Ghost, fullWidth = true)
    }
}

// ---------- the choices ----------

@Composable
private fun ChoicesBody(
    ui: DownloadOptionsUi,
    view: DownloadOptionsView,
    save: DownloadSaveState,
    admission: Admission,
    store: DownloadOptionsStore,
    prefs: DownloadPrefs,
    scope: kotlinx.coroutines.CoroutineScope,
) {
    Column(Modifier.fillMaxSize()) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            HeadBlock(ui, view)
            AccountControls(ui, store, scope)
            if (ui.refresh) Banner(title = DownloadSignInCopy.checkingAgain, tone = BannerTone.Info)
            ModeSwitch(ui, view, store)
            QualitySection(ui, view, store)
            if (view.activeMode == DownloadMode.Audio) AudioExtras(ui, view, store)
            SoundSection(ui, view, store)
            SubtitlesSection(ui, view, store)
            TextField(
                value = ui.baseName,
                onValueChange = store::setName,
                label = DownloadOptionsCopy.fileName,
                mono = true,
                multiline = true,
                minLines = 1,
                maxLines = 4,
                enabled = !ui.adding,
                error = view.nameError,
                trailing = { KitText(".${view.outExtShown}", MaglevTheme.type.mono, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.lg) },
                accessibilityLabel = DownloadOptionsCopy.fileName,
            )
            SaveToCard(save, enabled = !ui.adding, onPick = store::pickSave)
            view.mobileNote?.let { Banner(title = it, tone = BannerTone.Info) }
            NoSpaceBanner(admission, store, scope)
            AddErrorBanner(ui, store, scope)
        }
        ChoicesFooter(ui, view, store, scope)
    }
}

@Composable
private fun HeadBlock(ui: DownloadOptionsUi, view: DownloadOptionsView) {
    val info = ui.info
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
        KitText(
            info?.title?.takeIf { it.isNotEmpty() } ?: view.picked?.label.orEmpty(),
            MaglevTheme.type.bodyStrong,
            MaglevTheme.colors.text,
            fontSize = MaglevTypeSize.md,
            maxLines = 3,
        )
        if (view.meta.isNotEmpty()) {
            KitText(view.meta, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
        }
    }
}

@Composable
private fun AccountControls(ui: DownloadOptionsUi, store: DownloadOptionsStore, scope: kotlinx.coroutines.CoroutineScope) {
    if (ui.accountSite == null) return
    ChipGroup(
        label = DownloadSignInCopy.optionsRow,
        options = listOf("off" to DownloadSignInCopy.optionsDontUse, "on" to DownloadSignInCopy.optionsUse),
        value = if (ui.accountOn) "on" else "off",
        onChange = { next -> scope.launch { store.pickAccount(next == "on") } },
    )
}

@Composable
private fun ModeSwitch(ui: DownloadOptionsUi, view: DownloadOptionsView, store: DownloadOptionsStore) {
    if (view.switchKinds.size < 2) return
    SegmentedControl(
        options = view.switchKinds.map { SegmentOption(it, DownloadModeCopy.label(it)) },
        value = view.activeMode,
        onChange = store::switchMode,
        accessibilityLabel = DownloadOptionsCopy.saves,
    )
}

@Composable
private fun QualitySection(ui: DownloadOptionsUi, view: DownloadOptionsView, store: DownloadOptionsStore) {
    val audioMode = view.activeMode == DownloadMode.Audio
    SectionLabel(if (audioMode) (if (view.ladderMode) DownloadAudioCopy.soundQuality else DownloadOptionsCopy.audio) else DownloadOptionsCopy.video)
    Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        if (audioMode && view.ladderMode) {
            view.ladder.forEachIndexed { index, rung ->
                RadioCard(
                    title = com.maglev.engine.videosites.AudioLadder.rungLabel(rung, view.audioFormat, view.mp3Rate, ui.info?.durationSec),
                    icon = "file-audio",
                    selected = rung == view.rung,
                    onPress = { store.pickRung(index) },
                )
            }
        } else {
            val rows = if (audioMode) listOfNotNull(view.picked) else view.videoRows
            rows.forEach { option ->
                RadioCard(
                    title = if (view.mp3Mode) DownloadOptionsLogic.mp3RowLabel(view.audioEst?.bytes) else option.label,
                    description = if (!audioMode && option.row.wontPlay) DownloadOptionsCopy.wontPlay else "",
                    icon = if (option.row.audioOnly) "file-audio" else "file-video",
                    selected = DownloadOptionsLogic.optionKey(option) == view.picked?.let(DownloadOptionsLogic::optionKey),
                    onPress = { store.pickOption(option) },
                )
            }
        }
    }
}

@Composable
private fun AudioExtras(ui: DownloadOptionsUi, view: DownloadOptionsView, store: DownloadOptionsStore) {
    ChipGroup(
        label = DownloadAudioCopy.format,
        caption = view.formatFallback,
        options = view.formats.map { it to (DownloadAudioCopy.formats[it] ?: it) },
        value = view.audioFormat,
        onChange = store::pickFormat,
    )
    if (view.mp3Mode) {
        ChipGroup(
            label = DownloadAudioCopy.mp3Bitrate,
            caption = view.aboveKbps?.let(DownloadAudioCopy::mp3Above),
            options = MP3_RATE_ORDER.map { it to (DownloadAudioCopy.mp3Rates[it] ?: it) },
            value = view.mp3Rate,
            onChange = store::pickMp3,
        )
    }
    if (view.opusNote) {
        KitText(DownloadAudioCopy.opusNote, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
    }
}

/** MP3_BITRATES in its ladder order, highest first after Variable. */
private val MP3_RATE_ORDER = listOf("variable", "320", "256", "192", "128", "96")

@Composable
private fun SoundSection(ui: DownloadOptionsUi, view: DownloadOptionsView, store: DownloadOptionsStore) {
    if (!view.showSoundLanguage && !view.showSoundQuality) return
    SectionLabel(DownloadOptionsCopy.sound)
    if (view.showSoundLanguage && view.track != null) {
        ListRow(
            title = DownloadOptionsCopy.soundLanguage,
            value = DownloadOptionsLogic.soundLanguageLabel(view.track),
            onPress = store::openLanguageSheet,
        )
    }
    if (view.showSoundQuality) {
        ChipGroup(
            label = DownloadOptionsCopy.soundQuality,
            options = ui.info?.audioOptions.orEmpty().map { it.tier to it.label },
            value = view.activeTier,
            onChange = store::pickTier,
        )
    }
}

@Composable
private fun SubtitlesSection(ui: DownloadOptionsUi, view: DownloadOptionsView, store: DownloadOptionsStore) {
    val info = ui.info ?: return
    if (info.subtitles.isEmpty() || view.activeMode == DownloadMode.Audio) return
    SectionLabel(DownloadOptionsCopy.subtitles)
    ListRow(
        title = DownloadOptionsCopy.saveSubtitles,
        subtitle = DownloadOptionsCopy.saveSubtitlesBody,
        accessory = {
            Toggle(
                value = ui.subsOn,
                onValueChange = store::subtitlesOn,
                accessibilityLabel = DownloadOptionsCopy.saveSubtitles,
                disabled = ui.adding,
            )
        },
    )
    if (ui.subsOn) {
        ListRow(
            title = DownloadOptionsCopy.languages,
            value = DownloadOptionsLogic.subtitleSummary(ui.subLangs),
            onPress = store::openSubtitleSheet,
        )
    }
    if (view.needsLanguage) {
        KitText(
            DownloadOptionsCopy.pickLanguage,
            MaglevTheme.type.body,
            MaglevTheme.colors.textMuted,
            Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            MaglevTypeSize.sm,
        )
    }
}

@Composable
private fun ChoicesFooter(ui: DownloadOptionsUi, view: DownloadOptionsView, store: DownloadOptionsStore, scope: kotlinx.coroutines.CoroutineScope) {
    val busy = ui.adding || ui.startAfterRead
    Column(
        Modifier.fillMaxWidth().border(1.dp, MaglevTheme.colors.border, RoundedCornerShape(topStart = MaglevRadius.md, topEnd = MaglevRadius.md))
            .background(MaglevTheme.colors.bg).padding(MaglevSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        KitText(
            "${DownloadOptionsCopy.youllGet} ${view.summary}",
            MaglevTheme.type.body,
            MaglevTheme.colors.textMuted,
            Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
            MaglevTypeSize.sm,
        )
        Button(
            DownloadOptionsCopy.download,
            onPress = { scope.launch { store.download() } },
            size = ButtonSize.Lg,
            fullWidth = true,
            loading = busy && !ui.queuedAdd,
            disabled = view.blocked || (busy && ui.queuedAdd),
        )
        Button(
            DownloadQueueCopy.addToQueue,
            onPress = { scope.launch { store.download(queued = true) } },
            variant = ButtonVariant.Secondary,
            size = ButtonSize.Lg,
            fullWidth = true,
            loading = busy && ui.queuedAdd,
            disabled = (busy && !ui.queuedAdd) || view.nameProblem != null || view.needsLanguage || view.blocked,
        )
    }
}

@Composable
private fun AddErrorBanner(ui: DownloadOptionsUi, store: DownloadOptionsStore, scope: kotlinx.coroutines.CoroutineScope) {
    val error = ui.addError ?: return
    if (ui.addStopped) {
        Banner(
            title = DownloadQueueCopy.engineStoppedTitle,
            tone = BannerTone.Danger,
            body = error,
            actionLabel = DownloadQueueCopy.startEngine,
            onAction = { scope.launch { store.retryWithEngine() } },
            actionBeside = true,
        )
    } else {
        Banner(title = error, tone = BannerTone.Danger)
    }
}

// ---------- a post's items ----------

@Composable
private fun ItemBody(
    ui: DownloadOptionsUi,
    view: DownloadOptionsView,
    save: DownloadSaveState,
    admission: Admission,
    store: DownloadOptionsStore,
    prefs: DownloadPrefs,
    scope: kotlinx.coroutines.CoroutineScope,
) {
    val colors = MaglevTheme.colors
    val all = view.activeMode == DownloadMode.All
    Column(Modifier.fillMaxSize()) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            HeadBlock(ui, view)
            ModeSwitch(ui, view, store)
            AccountControls(ui, store, scope)
            SectionLabel(if (view.singlePhoto) DownloadPhotoCopy.label else if (all) DownloadPhotoCopy.itemsLabel else DownloadPhotoCopy.listLabel)
            if (view.singlePhoto) {
                Column(Modifier.selectableGroup()) {
                    val photo = view.photos.first()
                    RadioCard(
                        title = DownloadPhotoCopy.one(photo.width, photo.height),
                        icon = "file-image",
                        selected = true,
                        onPress = {},
                    )
                }
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    KitText(
                        DownloadPhotoCopy.picked(view.itemCount, view.itemRows.size),
                        MaglevTheme.type.body,
                        colors.textMuted,
                        Modifier.weight(1f),
                        MaglevTypeSize.sm,
                    )
                    Button(
                        if (view.allItemsOn) DownloadPhotoCopy.clearAll else DownloadPhotoCopy.pickAll,
                        onPress = store::toggleAllItems,
                        variant = ButtonVariant.Ghost,
                        disabled = ui.adding,
                    )
                }
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(MaglevRadius.md)).background(colors.surface)
                        .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md)),
                ) {
                    view.itemRows.forEachIndexed { index, row ->
                        val on = row.position !in ui.itemOff
                        val name = if (row.photo != null) DownloadPhotoCopy.row(row.position) else DownloadPhotoCopy.videoRow(row.position)
                        val detail =
                            if (row.photo != null) {
                                DownloadPhotoCopy.size(row.photo.width, row.photo.height)
                            } else {
                                row.video?.durationSec?.let { "${DownloadOptionsCopy.video} · ${DownloadOptionsLogic.clock(it)}" } ?: DownloadOptionsCopy.video
                            }
                        DownloadSelectionRow(
                            checked = on,
                            onChange = { store.toggleItem(row.position, it) },
                            title = name,
                            subtitle = detail,
                            accessibilityLabel = "$name, $detail",
                            leading = {
                                Box(
                                    Modifier.size(48.dp).clip(RoundedCornerShape(MaglevRadius.sm)).background(colors.bg),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    PixelIcon(if (row.photo != null) "file-image" else "file-video", size = 20.dp, color = colors.textMuted)
                                }
                            },
                            disabled = ui.adding,
                            divider = index > 0,
                        )
                    }
                }
                if (view.itemCount == 0) {
                    KitText(
                        if (all) DownloadPhotoCopy.pickOneItem else DownloadPhotoCopy.pickOne,
                        MaglevTheme.type.body,
                        colors.textMuted,
                        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        MaglevTypeSize.sm,
                    )
                }
            }
            TextField(
                value = ui.baseName,
                onValueChange = store::setName,
                label = DownloadOptionsCopy.fileName,
                mono = true,
                multiline = true,
                minLines = 1,
                maxLines = 4,
                enabled = !ui.adding,
                error = view.nameError,
                trailing = { KitText(".${view.firstExt}", MaglevTheme.type.mono, colors.textMuted, fontSize = MaglevTypeSize.lg) },
                accessibilityLabel = DownloadOptionsCopy.fileName,
            )
            if (!view.singlePhoto) {
                KitText(
                    if (all) DownloadPhotoCopy.itemNamesHint else DownloadPhotoCopy.namesHint(view.firstExt),
                    MaglevTheme.type.body,
                    colors.textMuted,
                    fontSize = MaglevTypeSize.sm,
                )
            }
            if (all) {
                KitText(
                    DownloadPhotoCopy.allOneByOne(DownloadOptionsLogic.allQueueQuality(prefs.streamQuality)),
                    MaglevTheme.type.body,
                    colors.textMuted,
                    fontSize = MaglevTypeSize.sm,
                )
            }
            SaveToCard(save, enabled = !ui.adding, onPick = store::pickSave)
            NoSpaceBanner(admission, store, scope)
            AddErrorBanner(ui, store, scope)
        }
        Column(
            Modifier.fillMaxWidth().background(colors.bg).padding(MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            KitText(
                view.itemSummary.orEmpty(),
                MaglevTheme.type.body,
                colors.textMuted,
                Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
                MaglevTypeSize.sm,
            )
            Button(
                DownloadOptionsCopy.download,
                onPress = { scope.launch { store.download() } },
                size = ButtonSize.Lg,
                fullWidth = true,
                loading = ui.adding || ui.startAfterRead,
                disabled = ui.adding || view.nameProblem != null || view.itemCount == 0 || save.blocked,
            )
        }
    }
}

// ---------- shared pieces ----------

@Composable
private fun SectionLabel(text: String) {
    KitText(text, MaglevTheme.type.bodyStrong, MaglevTheme.colors.textMuted, Modifier.padding(top = MaglevSpacing.sm), MaglevTypeSize.sm)
}

@Composable
private fun RadioCard(title: String, icon: String, selected: Boolean, onPress: () -> Unit, description: String = "") {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.md)
    Box(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .clip(shape)
            .background(if (selected) colors.selBg else colors.bg)
            .border(1.dp, if (selected) colors.selBorder else colors.border, shape)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onPress)
            .padding(MaglevSpacing.md),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
            Box(
                Modifier.size(32.dp).border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm)),
                contentAlignment = Alignment.Center,
            ) {
                PixelIcon(icon, size = 20.dp, color = colors.textMuted)
            }
            Column(Modifier.weight(1f)) {
                KitText(title, MaglevTheme.type.monoBold, colors.text, fontSize = MaglevTypeSize.md)
                if (description.isNotEmpty()) {
                    KitText(description, MaglevTheme.type.body, colors.textMuted, Modifier.padding(top = MaglevSpacing.xs), MaglevTypeSize.sm)
                }
            }
            Box(
                Modifier.size(18.dp).border(2.dp, if (selected) colors.accent else colors.borderStrong),
                contentAlignment = Alignment.Center,
            ) {
                if (selected) Box(Modifier.size(8.dp).background(colors.accent))
            }
        }
    }
}

@Composable
private fun <T : Any> ChipGroup(
    label: String,
    options: List<Pair<T, String>>,
    value: T,
    onChange: (T) -> Unit,
    caption: String? = null,
) {
    Column(Modifier.semantics { contentDescription = label }, verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        KitText(label, MaglevTheme.type.bodyStrong, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
        Chips(options, value, onChange)
        if (caption != null) KitText(caption, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun <T : Any> Chips(options: List<Pair<T, String>>, value: T, onChange: (T) -> Unit) {
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        options.forEach { (option, label) ->
            Chip(label = label, selected = option == value, onPress = { onChange(option) }, role = ChipRole.Radio)
        }
    }
}

@Composable
private fun DownloadSelectionRow(
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    title: String,
    subtitle: String,
    accessibilityLabel: String,
    leading: @Composable () -> Unit = {},
    disabled: Boolean = false,
    divider: Boolean = false,
    /** The box first, as the RN SelectionRow's default; the item rows put it last. */
    boxFirst: Boolean = false,
) {
    val colors = MaglevTheme.colors
    Column {
        if (divider) Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = MaglevTouch.min)
                .toggleable(value = checked, enabled = !disabled, role = Role.Checkbox, onValueChange = onChange)
                .padding(horizontal = MaglevSpacing.md, vertical = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            if (boxFirst) CheckBox(checked)
            leading()
            Column(Modifier.weight(1f)) {
                KitText(title, MaglevTheme.type.body, colors.text, fontSize = MaglevTypeSize.md)
                if (subtitle.isNotEmpty()) KitText(subtitle, MaglevTheme.type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
            }
            if (!boxFirst) CheckBox(checked)
        }
    }
}

/** The row's state drawn, not its own target: the whole row toggles. */
@Composable
private fun CheckBox(checked: Boolean) {
    val colors = MaglevTheme.colors
    Box(
        Modifier.size(20.dp)
            .background(if (checked) colors.accent else androidx.compose.ui.graphics.Color.Transparent)
            .border(1.dp, if (checked) colors.accent else colors.borderStrong),
        contentAlignment = Alignment.Center,
    ) {
        if (checked) PixelIcon("check", size = 16.dp, color = colors.onAccent)
    }
}

@Composable
private fun SubtitleRow(subtitle: DownloadSubtitle, checked: Boolean, store: DownloadOptionsStore, note: String? = null) {
    val name = com.maglev.engine.videosites.VideoSiteInfo.languageName(subtitle.language).ifEmpty { subtitle.language }
    DownloadSelectionRow(
        checked = checked,
        onChange = { store.toggleSubtitle(subtitle.language, it) },
        title = name,
        subtitle = note.orEmpty(),
        accessibilityLabel = if (note != null) "$name, $note" else name,
        boxFirst = true,
    )
}

@Composable
private fun SaveToCard(save: DownloadSaveState, enabled: Boolean, onPick: (SaveChoice) -> Unit) {
    val colors = MaglevTheme.colors
    val choice = save.choice
    var moreOpen by remember { mutableStateOf(false) }
    val folders = save.typeFolders.ifEmpty { com.maglev.engine.ui.data.DEFAULT_TYPE_FOLDERS }
    val (destination, note) = DownloadOptionsLogic.savePreview(choice, save.root, folders, save.detectedFolder, batch = false)
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        KitText(DownloadSaveCopy.title, MaglevTheme.type.bodyStrong, colors.textMuted, fontSize = MaglevTypeSize.sm)
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(MaglevRadius.md)).background(colors.surface)
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md)).padding(MaglevSpacing.md),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            KitText(destination, MaglevTheme.type.mono, colors.text, fontSize = MaglevTypeSize.md, maxLines = 2)
            if (note != null) KitText(note, MaglevTheme.type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
            FlowChips {
                if (save.offerDefault) {
                    Chip(DownloadSaveCopy.chipDefault, selected = choice == SaveChoice.Default, onPress = { onPick(SaveChoice.Default) }, role = ChipRole.Radio, disabled = !enabled)
                }
                if (save.sortEnabled) {
                    Chip(DownloadSaveCopy.chipByType, selected = choice == SaveChoice.Auto, onPress = { onPick(SaveChoice.Auto) }, role = ChipRole.Radio, disabled = !enabled)
                }
                DownloadOptionsLogic.chipsShown(save.savedFolders, choice).forEach { path ->
                    val label = save.savedLabels.getOrNull(save.savedFolders.indexOf(path)) ?: path.substringAfterLast('/')
                    Chip(label, selected = choice == SaveChoice.Folder(path), onPress = { onPick(SaveChoice.Folder(path)) }, role = ChipRole.Radio, disabled = !enabled)
                }
                Chip(DownloadSaveCopy.chipMore, onPress = { moreOpen = true }, role = ChipRole.Button, disabled = !enabled)
            }
        }
        if (save.blocked) {
            Banner(title = DownloadSaveCopy.missingTitle(destination), tone = BannerTone.Danger, body = DownloadSaveCopy.missingBody)
        }
    }
    if (moreOpen) {
        Sheet(visible = true, onClose = { moreOpen = false }, title = DownloadSaveCopy.title, subtitle = DownloadSaveCopy.sheetSubtitle) {
            ListRow(
                title = DownloadSaveCopy.defaultFolder,
                selected = choice == SaveChoice.Default,
                onPress = { onPick(SaveChoice.Default); moreOpen = false },
            )
            if (save.sortEnabled) {
                SectionLabel(DownloadSaveCopy.typeFolders)
                folders.entries.sortedBy { it.key }.forEach { (id, name) ->
                    ListRow(
                        title = name,
                        selected = choice == SaveChoice.Type(id),
                        onPress = { onPick(SaveChoice.Type(id)); moreOpen = false },
                    )
                }
            }
            if (save.savedFolders.isNotEmpty()) {
                SectionLabel(DownloadSaveCopy.yourFolders)
                save.savedFolders.forEachIndexed { index, path ->
                    ListRow(
                        title = save.savedLabels.getOrNull(index) ?: path.substringAfterLast('/'),
                        subtitle = path,
                        selected = choice == SaveChoice.Folder(path),
                        onPress = { onPick(SaveChoice.Folder(path)); moreOpen = false },
                    )
                }
            }
            KitText(DownloadSaveCopy.choosePhone, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
            Button(DownloadSaveCopy.cancel, onPress = { moreOpen = false }, variant = ButtonVariant.Ghost, fullWidth = true)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FlowChips(content: @Composable () -> Unit) {
    FlowRow(
        Modifier.selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
    ) {
        content()
    }
}

@Composable
private fun NoSpaceBanner(admission: Admission, store: DownloadOptionsStore, scope: kotlinx.coroutines.CoroutineScope) {
    if (!admission.doesntFit) return
    Banner(
        title = DownloadSpaceCopy.notEnoughTitle,
        tone = BannerTone.Danger,
        body = admission.line,
        extraAction = {
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(DownloadSpaceCopy.checkAgain, onPress = { scope.launch { store.recheckSpace() } }, variant = ButtonVariant.Secondary)
                Button(DownloadSpaceCopy.freeUp, onPress = store::openFreeSpace, variant = ButtonVariant.Ghost)
                if (admission.holderId != null) {
                    Button(
                        DownloadSpaceCopy.openHolder,
                        onPress = { store.openHolder(admission.holderId) },
                        variant = ButtonVariant.Ghost,
                        accessibilityLabel = admission.holderName?.let { "Open $it" },
                    )
                }
            }
        },
    )
}
