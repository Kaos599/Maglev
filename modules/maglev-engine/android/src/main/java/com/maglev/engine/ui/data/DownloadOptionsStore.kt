package com.maglev.engine.ui.data

import com.maglev.engine.ui.screens.download.options.AddAnswer
import com.maglev.engine.ui.screens.download.options.Admission
import com.maglev.engine.ui.screens.download.options.DownloadAddLogic
import com.maglev.engine.ui.screens.download.options.DownloadLinkParams
import com.maglev.engine.ui.screens.download.options.DownloadMode
import com.maglev.engine.ui.screens.download.options.DownloadOption
import com.maglev.engine.ui.screens.download.options.DownloadOptionsLogic
import com.maglev.engine.ui.screens.download.options.DownloadOptionsState
import com.maglev.engine.ui.screens.download.options.DownloadOptionsUi
import com.maglev.engine.ui.screens.download.options.DownloadOptionsView
import com.maglev.engine.ui.screens.download.options.DownloadPhase
import com.maglev.engine.ui.screens.download.options.DownloadQueueCopy
import com.maglev.engine.ui.screens.download.options.DownloadSaveState
import com.maglev.engine.ui.screens.download.options.DownloadErrorCopy
import com.maglev.engine.ui.screens.download.options.SaveChoice
import com.maglev.engine.ui.screens.download.options.SignInMode
import com.maglev.engine.ui.screens.download.options.SoundQuality
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The Download options screen's state holder: it runs the reads and adds through
 * [DownloadOptionsHost] and keeps the one [DownloadOptionsUi] the screen draws. Every decision
 * it makes is a pure function in the screen package (DownloadOptionsState, DownloadOptionsView,
 * DownloadAddLogic); this class is only the order of the calls and the one-read-at-a-time rule.
 *
 * One read runs at a time: a new start bumps [token] and cancels the old read, so its late
 * answer counts for nothing. The sheet's choices live in the one state, never in the screen.
 */
internal class DownloadOptionsStore(
    private val host: DownloadOptionsHost,
    val prefsState: StateFlow<DownloadPrefs>,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val _ui = MutableStateFlow(DownloadOptionsUi())
    val ui: StateFlow<DownloadOptionsUi> = _ui.asStateFlow()

    private val _save = MutableStateFlow(DownloadSaveState())
    val save: StateFlow<DownloadSaveState> = _save.asStateFlow()

    private val _admission = MutableStateFlow(Admission())
    val admission: StateFlow<Admission> = _admission.asStateFlow()

    private var token = 0
    private var readId: String? = null
    private var accountMode: SignInMode? = null
    private var adding = false
    private var left = false

    val prefs: DownloadPrefs get() = prefsState.value

    /** The state the screen draws: the UI and everything derived from it. */
    fun view(metered: Boolean = host.metered()): DownloadOptionsView =
        DownloadOptionsView.of(_ui.value, prefs, metered, _admission.value.doesntFit, _save.value.blocked)

    /** Opens the route's params: waiting for a tap, or reading at once when the link was vouched for. */
    fun open(params: DownloadLinkParams) {
        left = false
        _ui.value = DownloadOptionsState.initial(params, prefs, host.isMusicLink(params.url)).copy(post = host.isPostLink(params.url))
        // The Save to card starts from the saved folder and type folders, one read each; a second
        // link on the same store does not keep the first one's pick.
        _save.value =
            DownloadSaveState(
                root = prefs.downloadFolder,
                typeFolders = prefs.typeFolders,
                sortEnabled = prefs.sortByType,
            )
    }

    /** The opening read: a hand-off or a trusted share reads at once; any other link waits for a tap. */
    suspend fun start() {
        val ui = _ui.value
        if (ui.url.isEmpty()) return
        if (ui.handoff) {
            startRead(ui.fresh, ui.holder, fromDownload = false, mode = ui.account)
            return
        }
        if (host.consumeTrustedShare(ui.url)) startRead(fresh = false, takeOver = ui.holder)
    }

    fun close() {
        left = true
        cancelRead()
        host.close()
    }

    /** Kills the read this screen holds. */
    fun cancelRead() {
        token++
        val id = readId
        readId = null
        if (id != null) host.cancelRead(id)
    }

    /**
     * Starts a read. [quiet] reads behind the open form (the typing and sheets stay); its failure is
     * shown only when [fromDownload], because the person tapped Download for it.
     */
    suspend fun startRead(fresh: Boolean, takeOver: String?, quiet: Boolean = false, fromDownload: Boolean = false, mode: SignInMode? = null) {
        if (quiet && adding) return
        cancelRead()
        val mine = ++token
        val id = "options-${now().toString(36)}-$mine"
        readId = id
        _ui.value = if (quiet) DownloadOptionsState.refreshStarted(_ui.value) else DownloadOptionsState.readStarted(_ui.value)
        if (mode != null) accountMode = mode
        val ui = _ui.value
        val since = if (takeOver != null) ui.since else null
        val answer =
            host.read(
                DownloadReadRequest(
                    url = ui.url,
                    readId = id,
                    takeOver = takeOver,
                    fresh = fresh,
                    since = since,
                    account = accountMode,
                    limitMs = DownloadOptionsLogic.msLeftOfReadLimit(since, now()),
                ),
            )
        if (mine != token) return
        readId = null
        if (!answer.ok) {
            if (quiet && !fromDownload && mode == null) {
                // The form stays as it is; the next Download tries again. A tap that waited
                // for this read is released, as the RN fail() clears startAfterRead first.
                _ui.value = _ui.value.copy(refresh = false, startAfterRead = false)
                return
            }
            // The engine ends a read at the limit itself (CANCELLED): the screen says it took too long.
            val code = if (answer.code == "CANCELLED") "READ_TIMEOUT" else answer.code ?: "SITE_FAILED"
            val details = answer.details
            _ui.value = DownloadOptionsState.readFailed(_ui.value, code, DownloadErrorCopy.body(code, details, host.isPostLink(_ui.value.url)), details)
            return
        }
        val info =
            answer.info ?: run {
                val details = answer.details
                _ui.value = DownloadOptionsState.readFailed(_ui.value, "SITE_FAILED", DownloadErrorCopy.body("SITE_FAILED", details, host.isPostLink(_ui.value.url)), details)
                return
            }
        val phoneKey = if (prefs.soundLanguage == "phone") DownloadOptionsLogic.phoneTrackKey(info.audioTracks, prefs.phoneLanguage) else null
        _ui.value = DownloadOptionsState.readSucceeded(_ui.value, info, answer.readAt, prefs, phoneKey)
        val use = answer.signIn
        _ui.value = DownloadOptionsState.signInUse(_ui.value, use, signInRow(use, accountMode))
        if (use?.site != null) {
            // The row stays once shown; only a fresh read decides it again.
            val signedIn = use.used || host.signInStatus(use.site)
            // A newer read may have started while the status was read: this answer is then older than the state.
            if (mine != token) return
            if (signedIn) _ui.value = DownloadOptionsState.accountSite(_ui.value, use.site)
        }
        refreshSpace()
    }

    /** How long until the answer goes stale, or null when the screen should not refresh yet. */
    fun msUntilRefresh(): Long? {
        val ui = _ui.value
        if (ui.phase != DownloadPhase.Open || ui.readAt == 0L || ui.adding || ui.langOpen || ui.subsOpen || ui.refresh) return null
        return DownloadOptionsLogic.msUntilStale(ui.readAt, now())
    }

    /** The stale-answer read: behind the form, keeping everything the person chose. */
    suspend fun refreshIfStale() {
        val ui = _ui.value
        if (ui.phase != DownloadPhase.Open || ui.readAt == 0L || ui.adding || ui.langOpen || ui.subsOpen || ui.refresh) return
        if (DownloadOptionsLogic.msUntilStale(ui.readAt, now()) > 0) return
        startRead(fresh = true, takeOver = null, quiet = true)
    }

    private suspend fun refreshSpace() {
        val view = view()
        val size = if (view.itemMode) null else view.shownPicked?.estBytes
        val target = DownloadAddLogic.saveTargetFor(_save.value.choice, sortEnabled = _save.value.sortEnabled, detectedId = _save.value.detectedId)
        _admission.value = host.admit(size, target.folder ?: _save.value.root)
    }

    fun pickOption(option: DownloadOption) {
        _ui.value = DownloadOptionsState.optionPicked(_ui.value, option)
    }

    fun switchMode(next: DownloadMode) {
        _ui.value = DownloadOptionsView.switchMode(_ui.value, prefs, next)
    }

    fun pickLanguage(key: String) {
        _ui.value = DownloadOptionsState.languagePicked(_ui.value, key, view().activeTier)
    }

    fun pickTier(tier: SoundQuality) {
        _ui.value = DownloadOptionsState.tierPicked(_ui.value, tier)
    }

    fun toggleSubtitle(language: String, on: Boolean) {
        _ui.value = DownloadOptionsState.subtitleToggled(_ui.value, language, on)
    }

    fun toggleItem(position: Int, on: Boolean) {
        _ui.value = DownloadOptionsState.itemToggled(_ui.value, position, on)
    }

    fun toggleAllItems() {
        val view = view()
        _ui.value = DownloadOptionsState.allItemsToggled(_ui.value, view.itemRows.map { it.position }, view.allItemsOn)
    }

    fun setName(name: String) {
        _ui.value = DownloadOptionsState.nameChanged(_ui.value, name)
    }

    fun pickFormat(format: String) {
        _ui.value = DownloadOptionsState.formatPicked(_ui.value, format)
    }

    fun pickRung(rungIndex: Int) {
        val rungs = view().ladder
        if (rungIndex !in rungs.indices) return
        _ui.value = DownloadOptionsState.rungPicked(_ui.value, rungs[rungIndex])
    }

    fun pickMp3(rate: String) {
        _ui.value = DownloadOptionsState.mp3Picked(_ui.value, rate)
    }

    fun openLanguageSheet() {
        _ui.value = DownloadOptionsState.languageSheet(_ui.value, true)
    }

    fun closeLanguageSheet() {
        _ui.value = DownloadOptionsState.languageSheet(_ui.value, false)
    }

    fun openSubtitleSheet() {
        _ui.value = DownloadOptionsState.subtitleSheet(_ui.value, true)
    }

    fun closeSubtitleSheet() {
        _ui.value = DownloadOptionsState.subtitleSheet(_ui.value, false)
    }

    fun subtitlesOn(on: Boolean) {
        _ui.value = DownloadOptionsState.subtitlesOn(_ui.value, on)
    }

    /** The account choice re-reads behind the form, then Download can use the new answer. */
    suspend fun pickAccount(on: Boolean) {
        if (adding || _ui.value.refresh || on == _ui.value.accountOn) return
        _ui.value = DownloadOptionsState.accountOn(_ui.value, on)
        startRead(fresh = true, takeOver = null, quiet = true, fromDownload = true, mode = if (on) SignInMode.On else SignInMode.Off)
    }

    fun pickSave(choice: SaveChoice) {
        _save.value = _save.value.copy(choice = choice)
    }

    fun saveRoot(root: String?) {
        _save.value = _save.value.copy(root = root)
    }

    fun saveDetected(id: String?, folder: String?) {
        _save.value = _save.value.copy(detectedId = id, detectedFolder = folder)
    }

    fun saveBlocked(blocked: Boolean) {
        _save.value = _save.value.copy(blocked = blocked)
    }

    /** Download, or Add to queue. Only from an answer under 10 minutes old; an older one is read again first. */
    suspend fun download(queued: Boolean = false) {
        val view = view()
        val ui = _ui.value
        val info = ui.info ?: return
        if ((view.picked == null && !view.itemMode) || adding || view.needsLanguage) return
        if (view.itemMode && view.itemCount == 0) return
        if (ui.refresh || !DownloadOptionsLogic.answerIsFresh(ui.readAt, now())) {
            // Wait for the check, then start by itself: a tap is never lost.
            _ui.value = DownloadOptionsState.waitsForRead(ui, queued)
            if (!ui.refresh) startRead(fresh = true, takeOver = null, quiet = true, fromDownload = true)
            return
        }
        _ui.value = DownloadOptionsState.startCleared(ui)
        adding = true
        _ui.value = DownloadOptionsState.addStarted(_ui.value, queued)
        try {
            if (view.itemMode || view.picked == null) {
                downloadItems(view)
                return
            }
            val plan = DownloadAddLogic.addPlan(_ui.value, view, _save.value, prefs.downloadParts) ?: return
            val res = host.add(DownloadAddRequest(plan.url, plan.options, plan.stream))
            if (res.ok) {
                // The subtitles are fetched in the background and saved next to the video when it finishes.
                if (view.activeMode == DownloadMode.Video && ui.subsOn && ui.subLangs.isNotEmpty()) {
                    host.fetchSubtitles(ui.url, ui.subLangs, res.id, accountMode)
                }
                if (queued) host.showNotice(DownloadQueueCopy.added, DownloadQueueCopy.view) { host.openTransfers() }
                if (!left) host.close()
                return
            }
            if (res.code == "DUPLICATE") {
                host.showNotice(DownloadQueueCopy.duplicate, if (res.id != null) DownloadQueueCopy.view else null) { res.id?.let(host::openDownload) }
                if (!left) host.close()
                return
            }
            addFailed(res)
        } finally {
            adding = false
            _ui.value = DownloadOptionsState.addFinished(_ui.value)
        }
    }

    /** A post's items: one photo is a plain file, anything more goes through the queue. */
    private suspend fun downloadItems(view: DownloadOptionsView) {
        val ui = _ui.value
        val info = ui.info ?: return
        val all = view.activeMode == DownloadMode.All
        if (!all && view.photos.size == 1) {
            val photo = view.photoPicks.firstOrNull() ?: view.photos.first()
            val plan = DownloadAddLogic.photoPlan(ui, photo, view.photos.size, _save.value) ?: return
            val res = host.add(DownloadAddRequest(plan.url, plan.options))
            if (res.ok) {
                if (!left) host.close()
                return
            }
            if (res.code == "DUPLICATE") {
                host.showNotice(DownloadQueueCopy.duplicate, if (res.id != null) DownloadQueueCopy.view else null) { res.id?.let(host::openDownload) }
                if (!left) host.close()
                return
            }
            addFailed(res)
            return
        }
        val request = DownloadAddLogic.queuePlan(ui, view, prefs, _save.value, accountMode) ?: return
        val res = host.queue(request)
        if (res.ok) {
            if (!left) host.close()
            return
        }
        addFailed(res)
    }

    private fun addFailed(res: AddAnswer) {
        val stopped = DownloadAddLogic.isEngineStopped(res.code, res.engineStopped)
        _ui.value =
            DownloadOptionsState.addFailed(
                _ui.value,
                if (stopped) DownloadAddLogic.engineStoppedBody(res.message) else DownloadAddLogic.startFailureText(res.code),
                stopped,
            )
    }

    /** Runs the download a finished check was waiting for. The screen calls it once per new [DownloadOptionsUi.startTick]. */
    suspend fun startAfterRead() {
        val ui = _ui.value
        if (ui.startTick == 0 || !ui.startAfterRead || ui.refresh || adding || ui.info == null) return
        val view = view()
        if (view.picked == null && !view.itemMode) return
        download(ui.queuedAfterRead)
    }

    /** The stopped-engine banner's action: start the engine, then try the same add again. */
    suspend fun retryWithEngine() {
        if (host.restartEngine()) download(_ui.value.queuedAdd)
    }

    /** Try again on the error screen. */
    suspend fun readAgain() {
        startRead(fresh = true, takeOver = null)
    }

    /** Open in Maglev's browser, from the error screen. */
    fun openInBrowser() {
        host.openBrowser(_ui.value.url)
    }

    /** Open the sign-in tab for the site the error names. */
    fun openSignInTab() {
        val site = _ui.value.errorDetails?.site ?: _ui.value.accountSite ?: return
        host.openSignIn(site, _ui.value.url)
    }

    /** The space banner's Check again. */
    suspend fun recheckSpace() {
        refreshSpace()
    }

    /** The space banner's Free up space. */
    fun openFreeSpace() {
        host.openFreeSpace()
    }

    /** The space banner's Open it: the download holding the space. */
    fun openHolder(id: String) {
        host.openDownload(id)
    }
}
