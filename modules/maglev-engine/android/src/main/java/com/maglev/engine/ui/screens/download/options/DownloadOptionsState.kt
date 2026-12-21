package com.maglev.engine.ui.screens.download.options

import com.maglev.engine.ui.data.DownloadPrefs
import com.maglev.engine.videosites.AudioLadder
import com.maglev.engine.videosites.VideoHosts
import com.maglev.engine.videosites.VideoSiteInfo

/** The route's params, as app/download-options.tsx reads them. */
internal data class DownloadLinkParams(
    val url: String = "",
    val holder: String? = null,
    val since: Long? = null,
    val handoff: Boolean = false,
    val account: SignInMode? = null,
    val fresh: Boolean = false,
    val privateOpen: Boolean = false,
)

/**
 * The screen's transitions, one function per change, the Compose shape of the React Native
 * screen's setters. Each returns the next [DownloadOptionsUi]; none touches the engine or draws.
 * DownloadOptionsStateTest walks every one.
 */
internal object DownloadOptionsState {
    /** The state a route opens in: waiting for a tap when it has a link, an error when it does not. */
    fun initial(params: DownloadLinkParams, prefs: DownloadPrefs, musicLink: Boolean = false): DownloadOptionsUi =
        DownloadOptionsUi(
            url = params.url,
            holder = params.holder,
            since = params.since,
            handoff = params.handoff,
            account = params.account,
            fresh = params.fresh,
            privateOpen = params.privateOpen,
            phase = if (params.url.isNotEmpty()) DownloadPhase.Ask else DownloadPhase.Error,
            errorCode = if (params.url.isNotEmpty()) null else "SITE_FAILED",
            mode = if (musicLink) DownloadMode.Audio else DownloadMode.fromWire(prefs.videoType),
        )

    fun readStarted(ui: DownloadOptionsUi): DownloadOptionsUi =
        ui.copy(phase = DownloadPhase.Reading, refresh = false, addError = null)

    fun readFailed(ui: DownloadOptionsUi, code: String, text: String, details: DownloadErrorDetails?): DownloadOptionsUi =
        ui.copy(
            phase = DownloadPhase.Error,
            errorCode = code,
            errorText = text,
            errorDetails = details,
            refresh = false,
            startAfterRead = false,
        )

    /** How long a quiet read runs: null when the phase is not open. */
    fun isError(ui: DownloadOptionsUi): Boolean = ui.phase == DownloadPhase.Error

    /**
     * A read landed: the info, the track and row kept when the new read still offers them, and the
     * name and subtitle languages only replaced when the person has not set them.
     */
    fun readSucceeded(ui: DownloadOptionsUi, info: DownloadInfo, readAt: Long, prefs: DownloadPrefs, phoneTrackKey: String?): DownloadOptionsUi {
        val choices = DownloadOptionsLogic.modeChoices(info.options, info.photos.size, info.videoItems.size)
        val active = DownloadOptionsLogic.activeModeOf(ui.mode, choices, ui.modeTouched)
        val start = DownloadOptionsLogic.defaultVideoOption(info.options, prefs.streamQuality) ?: info.options.firstOrNull()
        val trackKey = ui.trackKey?.takeIf { k -> info.audioTracks.any { it.key == k } } ?: phoneTrackKey
        val pickKey =
            ui.pickKey?.takeIf { k -> info.options.any { !it.row.audioOnly && DownloadOptionsLogic.optionKey(it) == k } }
                ?: start?.let { DownloadOptionsLogic.optionKey(it) }
        val itemsFirst = start == null || (info.photos.isNotEmpty() && info.videoItems.isNotEmpty())
        val nameRow = if (active == DownloadMode.Audio) info.options.firstOrNull { it.row.audioOnly } ?: start else start
        val name =
            if (ui.baseName.isNotEmpty() && ui.nameTouched) {
                ui.baseName
            } else if (itemsFirst || nameRow == null) {
                DownloadOptionsLogic.photoBaseName(info)
            } else {
                DownloadOptionsLogic.suggestedBaseName(info, nameRow)
            }
        val langs =
            if (ui.subLangs.isNotEmpty()) {
                ui.subLangs.filter { l -> info.subtitles.any { it.language == l } }
            } else {
                DownloadOptionsLogic.defaultSubtitlePicks(info, prefs.subtitleLanguages)
            }
        return ui.copy(
            info = info,
            readAt = readAt,
            trackKey = trackKey,
            pickKey = pickKey,
            baseName = name,
            subLangs = langs,
            phase = DownloadPhase.Open,
            refresh = false,
            startTick = if (ui.startAfterRead) ui.startTick + 1 else ui.startTick,
        )
    }

    fun optionPicked(ui: DownloadOptionsUi, option: DownloadOption): DownloadOptionsUi {
        val info = ui.info
        return ui.copy(
            pickKey = DownloadOptionsLogic.optionKey(option),
            baseName = if (info != null && !ui.nameTouched) DownloadOptionsLogic.suggestedBaseName(info, option) else ui.baseName,
        )
    }

    fun languagePicked(ui: DownloadOptionsUi, key: String, currentTier: SoundQuality): DownloadOptionsUi {
        val track = ui.info?.audioTracks?.firstOrNull { it.key == key }
        return ui.copy(trackKey = key, tier = DownloadOptionsLogic.soundAfterLanguageChange(track, currentTier), langOpen = false)
    }

    fun tierPicked(ui: DownloadOptionsUi, tier: SoundQuality): DownloadOptionsUi = ui.copy(tier = tier)

    fun subtitleToggled(ui: DownloadOptionsUi, language: String, on: Boolean): DownloadOptionsUi =
        ui.copy(
            subLangs =
                if (on) {
                    if (language in ui.subLangs) ui.subLangs else ui.subLangs + language
                } else {
                    ui.subLangs.filter { it != language }
                },
        )

    fun itemToggled(ui: DownloadOptionsUi, position: Int, on: Boolean): DownloadOptionsUi =
        ui.copy(itemOff = if (on) ui.itemOff.filter { it != position } else ui.itemOff + position)

    fun allItemsToggled(ui: DownloadOptionsUi, rows: List<Int>, allOn: Boolean): DownloadOptionsUi = ui.copy(itemOff = if (allOn) rows else emptyList())

    fun nameChanged(ui: DownloadOptionsUi, name: String): DownloadOptionsUi = ui.copy(baseName = name, nameTouched = true)

    fun formatPicked(ui: DownloadOptionsUi, format: String): DownloadOptionsUi = ui.copy(formatPick = format)

    fun rungPicked(ui: DownloadOptionsUi, rung: AudioLadder.Rung): DownloadOptionsUi = ui.copy(rungPick = RungPick(rung.kbps, rung.lossless))

    fun mp3Picked(ui: DownloadOptionsUi, rate: String): DownloadOptionsUi = ui.copy(mp3Pick = rate)

    fun refreshStarted(ui: DownloadOptionsUi): DownloadOptionsUi = ui.copy(refresh = true)

    fun addStarted(ui: DownloadOptionsUi, queued: Boolean): DownloadOptionsUi =
        ui.copy(adding = true, addError = null, addStopped = false, refresh = false, queuedAdd = queued)

    fun addFailed(ui: DownloadOptionsUi, error: String, stopped: Boolean): DownloadOptionsUi =
        ui.copy(adding = false, addError = error, addStopped = stopped)

    fun addFinished(ui: DownloadOptionsUi): DownloadOptionsUi = ui.copy(adding = false)

    /** Download was tapped while the answer is checked again: start by itself when the new answer is in. */
    fun waitsForRead(ui: DownloadOptionsUi, queued: Boolean): DownloadOptionsUi = ui.copy(startAfterRead = true, queuedAfterRead = queued)

    fun startCleared(ui: DownloadOptionsUi): DownloadOptionsUi = ui.copy(startAfterRead = false)

    fun languageSheet(ui: DownloadOptionsUi, open: Boolean): DownloadOptionsUi = ui.copy(langOpen = open)

    fun subtitleSheet(ui: DownloadOptionsUi, open: Boolean): DownloadOptionsUi = ui.copy(subsOpen = open)

    fun subtitlesOn(ui: DownloadOptionsUi, on: Boolean): DownloadOptionsUi = ui.copy(subsOn = on)

    fun signInUse(ui: DownloadOptionsUi, use: SignInUse?, accountOn: Boolean): DownloadOptionsUi = ui.copy(signInUse = use, accountOn = accountOn)

    fun accountSite(ui: DownloadOptionsUi, site: String?): DownloadOptionsUi = ui.copy(accountSite = site)

    fun accountOn(ui: DownloadOptionsUi, on: Boolean): DownloadOptionsUi = ui.copy(accountOn = on)
}

/**
 * What the screen shows for one state: every row, chip and line derived from
 * [DownloadOptionsUi] and the saved defaults, with the same rules as the RN render body.
 */
internal data class DownloadOptionsView(
    val activeMode: DownloadMode,
    val switchKinds: List<DownloadMode>,
    val itemMode: Boolean,
    val choices: ModeChoices,
    val displayed: List<DownloadOption>,
    val videoRows: List<DownloadOption>,
    val audioRow: DownloadOption?,
    val picked: DownloadOption?,
    val activeTier: SoundQuality,
    val track: DownloadTrack?,
    val ladderMode: Boolean,
    val formats: List<String>,
    val audioFormat: String,
    val formatFallback: String?,
    val mp3Rate: String,
    val ladder: List<AudioLadder.Rung>,
    val rung: AudioLadder.Rung?,
    val audioSource: AudioLadder.Source?,
    val audioSave: AudioLadder.Save?,
    val audioEst: DownloadOptionsLogic.Estimate?,
    val audioPicked: DownloadOption?,
    val shownPicked: DownloadOptionsLogic.PickedSummary?,
    val shownFormat: String,
    val audioRate: String?,
    val mp3Mode: Boolean,
    val opusNote: Boolean,
    val aboveKbps: Int?,
    val outExtShown: String,
    val summary: String,
    val mobileNote: String?,
    val nameProblem: String?,
    val nameError: String?,
    val needsLanguage: Boolean,
    val blocked: Boolean,
    val showSoundLanguage: Boolean,
    val showSoundQuality: Boolean,
    val photos: List<DownloadPhoto>,
    val videoItems: List<DownloadVideoItem>,
    val photoPicks: List<DownloadPhoto>,
    val videoPicks: List<DownloadVideoItem>,
    val itemCount: Int,
    val itemRows: List<DownloadOptionsLogic.ItemRow>,
    val allItemsOn: Boolean,
    val singlePhoto: Boolean,
    val firstExt: String,
    val itemSummary: String?,
    val itemMeta: String,
    val siteName: String,
    val meta: String,
    val thumbUri: String?,
) {
    companion object {
        /** Builds the view for [ui]; [metered] is whether the phone is on mobile data, [doesntFit] the space answer, [saveBlocked] a gone folder. */
        fun of(
            ui: DownloadOptionsUi,
            prefs: DownloadPrefs,
            metered: Boolean = false,
            doesntFit: Boolean = false,
            saveBlocked: Boolean = false,
        ): DownloadOptionsView {
            val info = ui.info
            val displayed = if (info == null) emptyList() else if (ui.tier != null) DownloadOptionsLogic.applySoundQuality(info, ui.tier) else info.options
            val photos = info?.photos.orEmpty()
            val videoItems = info?.videoItems.orEmpty()
            val choices = DownloadOptionsLogic.modeChoices(displayed, photos.size, videoItems.size)
            val activeMode = DownloadOptionsLogic.activeModeOf(ui.mode, choices, ui.modeTouched)
            val itemMode = activeMode == DownloadMode.Photo || activeMode == DownloadMode.All
            val videoRows = displayed.filter { !it.row.audioOnly }
            val audioRow = displayed.firstOrNull { it.row.audioOnly }
            val sources = info?.audioSources.orEmpty()
            val ladderMode = sources.isNotEmpty()

            val audioFormat = AudioLadder.effectiveFormat(ui.formatPick ?: prefs.audioFormat, sources)
            val formatFallback = if (ladderMode && ui.formatPick == null) DownloadAudioCopy.fallbackNote(prefs.audioFormat, audioFormat) else null
            val mp3Rate = ui.mp3Pick ?: prefs.mp3Bitrate
            val ladder = if (ladderMode) AudioLadder.ladder(sources, audioFormat) else emptyList()
            val rung =
                ui.rungPick?.let { pick -> ladder.firstOrNull { it.kbps == pick.kbps && it.lossless == pick.lossless } }
                    ?: AudioLadder.pickRung(ladder, prefs.audioQuality)
            val duration = info?.durationSec
            val source = rung?.sources?.firstOrNull()
            val save = source?.let { AudioLadder.saveOf(it, audioFormat, mp3Rate) }
            val est = rung?.let { DownloadOptionsLogic.rungEstimate(it, audioFormat, mp3Rate, duration) }
            val audioPicked =
                if (info != null && rung != null && source != null && save != null && est != null) {
                    DownloadOption(
                        AudioLadder.optionOf(source, save).copy(estBytes = est.bytes, sizeExact = est.exact),
                        AudioLadder.rungLabel(rung, audioFormat, mp3Rate, duration),
                    )
                } else {
                    null
                }

            val picked =
                if (activeMode == DownloadMode.Audio) {
                    if (ladderMode) audioPicked else audioRow
                } else {
                    videoRows.firstOrNull { DownloadOptionsLogic.optionKey(it) == ui.pickKey }
                        ?: DownloadOptionsLogic.defaultVideoOption(displayed, prefs.streamQuality)
                        ?: displayed.firstOrNull()
                }
            val activeTier = ui.tier ?: DownloadOptionsLogic.defaultSoundQuality(picked, info?.audioOptions.orEmpty())
            val track = info?.audioTracks?.firstOrNull { it.key == (ui.trackKey ?: info.trackKey) }
            val mp3Mode = activeMode == DownloadMode.Audio && audioFormat == "mp3"
            val audioMode = activeMode == DownloadMode.Audio

            val mp3Est =
                if (mp3Mode && !ladderMode) {
                    DownloadOptionsLogic.rungEstimate(AudioLadder.Rung(null, false, emptyList(), best = true, smallest = true), "mp3", mp3Rate, duration).bytes
                } else {
                    null
                }
            val shownPicked =
                picked?.let { p ->
                    val s = DownloadOptionsLogic.pickedSummary(p)
                    if (mp3Mode && !ladderMode) s.copy(estBytes = mp3Est, sizeExact = false) else s
                }
            val shownFormat = if (source != null) AudioLadder.resolvedFormat(source, audioFormat) else audioFormat
            val audioRate =
                when {
                    mp3Mode -> if (mp3Rate == "variable") "Variable" else "$mp3Rate kbps"
                    rung?.lossless == true -> "Lossless"
                    rung?.kbps != null -> "${rung.kbps} kbps"
                    else -> null
                }
            val outExtShown =
                if (audioMode) {
                    save?.ext ?: if (mp3Mode) "mp3" else picked?.row?.ext.orEmpty()
                } else {
                    picked?.row?.ext.orEmpty()
                }
            val showSoundLanguage = info?.audioTracks.orEmpty().size > 1
            val showSoundQuality =
                !audioMode && info != null && info.audioOptions.size > 1 &&
                    picked != null && (picked.row.audio != null || picked.row.audioOnly) && !picked.row.extractAudio

            val photoPicks: List<DownloadPhoto>
            val videoPicks: List<DownloadVideoItem>
            val rows: List<DownloadOptionsLogic.ItemRow>
            if (info != null) {
                val (pp, vp) = DownloadOptionsLogic.itemPicks(photos, videoItems, activeMode, ui.itemOff)
                photoPicks = pp
                videoPicks = vp
                rows = DownloadOptionsLogic.itemRows(photos, videoItems, activeMode == DownloadMode.All)
            } else {
                photoPicks = emptyList()
                videoPicks = emptyList()
                rows = emptyList()
            }
            val itemCount = photoPicks.size + videoPicks.size
            val singlePhoto = activeMode == DownloadMode.Photo && photos.size == 1
            val firstExt = (photoPicks.firstOrNull() ?: photos.firstOrNull())?.ext ?: "jpg"
            val itemSummary =
                if (info != null) {
                    DownloadOptionsLogic.itemSummary(singlePhoto, activeMode == DownloadMode.All, photoPicks.size, videoPicks.size, photos)
                } else {
                    null
                }
            val siteName =
                info?.siteName?.takeIf { it.isNotEmpty() }
                    ?: if (info != null) VideoHosts.displayName(ui.url, null, info.site) else VideoHosts.hostOf(ui.url)?.removePrefix("www.") ?: ""
            val summary =
                if (itemMode) {
                    itemSummary.orEmpty()
                } else if (shownPicked == null) {
                    ""
                } else {
                    DownloadOptionsLogic.youllGet(
                        DownloadOptionsLogic.YoullGetInput(
                            mode = activeMode,
                            picked = shownPicked,
                            soundLanguage = if (showSoundLanguage && track != null) DownloadOptionsLogic.soundLanguageName(track) else null,
                            soundQuality = if (showSoundQuality) activeTier else null,
                            subtitleCount = if (ui.subsOn && info?.subtitles.orEmpty().isNotEmpty()) ui.subLangs.size else 0,
                            audio = if (audioMode) DownloadOptionsLogic.AudioSummary(shownFormat, audioRate, if (shownFormat == "original") DownloadOptionsLogic.containerName(outExtShown) else null) else null,
                        ),
                    )
                }
            val nameProblem = DownloadOptionsLogic.baseNameProblem(ui.baseName)
            val needsLanguage = DownloadOptionsLogic.needsLanguage(activeMode, ui.subsOn, info?.subtitles.orEmpty().size, ui.subLangs)
            return DownloadOptionsView(
                activeMode = activeMode,
                switchKinds = DownloadOptionsLogic.modeOptions(choices),
                itemMode = itemMode,
                choices = choices,
                displayed = displayed,
                videoRows = videoRows,
                audioRow = audioRow,
                picked = picked,
                activeTier = activeTier,
                track = track,
                ladderMode = ladderMode,
                formats = if (ladderMode) AudioLadder.formatsOffered(sources) else listOf("m4a", "mp3"),
                audioFormat = audioFormat,
                formatFallback = formatFallback,
                mp3Rate = mp3Rate,
                ladder = ladder,
                rung = rung,
                audioSource = source,
                audioSave = save,
                audioEst = est,
                audioPicked = audioPicked,
                shownPicked = shownPicked,
                shownFormat = shownFormat,
                audioRate = audioRate,
                mp3Mode = mp3Mode,
                opusNote = audioMode && ladderMode && (audioFormat == "opus" || ((audioFormat == "original" || audioFormat == "best") && source?.codec == "opus")),
                aboveKbps = if (mp3Mode && rung != null) DownloadOptionsLogic.mp3AboveSource(rung, mp3Rate) else null,
                outExtShown = outExtShown,
                summary = summary,
                mobileNote = if (itemMode) null else DownloadOptionsLogic.mobileDataLine(metered, prefs.wifiOnly, shownPicked?.estBytes, shownPicked?.sizeExact ?: true),
                nameProblem = nameProblem,
                nameError = DownloadOptionsLogic.nameError(nameProblem),
                needsLanguage = needsLanguage,
                blocked = ui.adding || doesntFit || nameProblem != null || needsLanguage || saveBlocked,
                showSoundLanguage = showSoundLanguage,
                showSoundQuality = showSoundQuality,
                photos = photos,
                videoItems = videoItems,
                photoPicks = photoPicks,
                videoPicks = videoPicks,
                itemCount = itemCount,
                itemRows = rows,
                allItemsOn = itemCount == rows.size,
                singlePhoto = singlePhoto,
                firstExt = firstExt,
                itemSummary = itemSummary,
                itemMeta = DownloadOptionsLogic.itemMeta(siteName, singlePhoto, photos.size, videoItems.size),
                siteName = siteName,
                meta = listOfNotNull(siteName.takeIf { it.isNotEmpty() }, info?.durationSec?.let { DownloadOptionsLogic.clock(it) }).joinToString(" · "),
                thumbUri = info?.thumbnail?.takeIf { it.startsWith("https://", ignoreCase = true) },
            )
        }

        /**
         * The switch: this download only, the setting stays. The file name follows the row it lands on
         * when the person has not typed one.
         */
        fun switchMode(ui: DownloadOptionsUi, prefs: DownloadPrefs, next: DownloadMode): DownloadOptionsUi {
            val info = ui.info
            val view = of(ui, prefs)
            val touched = ui.copy(mode = next, modeTouched = true)
            if (next == DownloadMode.Photo || next == DownloadMode.All) {
                return if (info != null && !ui.nameTouched) touched.copy(baseName = DownloadOptionsLogic.photoBaseName(info)) else touched
            }
            val row =
                if (next == DownloadMode.Audio) {
                    view.audioPicked ?: view.audioRow
                } else {
                    view.videoRows.firstOrNull { DownloadOptionsLogic.optionKey(it) == ui.pickKey }
                        ?: DownloadOptionsLogic.defaultVideoOption(view.displayed, prefs.streamQuality)
                }
            return if (info != null && row != null && !ui.nameTouched) touched.copy(baseName = DownloadOptionsLogic.suggestedBaseName(info, row)) else touched
        }
    }
}
