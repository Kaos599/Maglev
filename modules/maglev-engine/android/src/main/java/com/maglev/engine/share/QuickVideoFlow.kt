package com.maglev.engine.share

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Handler
import android.util.Log
import android.util.LruCache
import com.maglev.engine.CodecProbe
import com.maglev.engine.EngineHost
import com.maglev.engine.R
import com.maglev.engine.browser.LocalHost
import com.maglev.engine.news.News
import com.maglev.engine.text
import com.maglev.engine.util.readAtMost
import com.maglev.engine.videosites.AudioAdd
import com.maglev.engine.videosites.AudioLadder
import com.maglev.engine.videosites.PlaylistQueue
import com.maglev.engine.videosites.ReadTiming
import com.maglev.engine.videosites.VideoHosts
import com.maglev.engine.videosites.VideoJobs
import com.maglev.engine.videosites.VideoSiteInfo
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.YouTubePeek
import com.maglev.engine.videosites.signin.SignInCookies
import com.maglev.engine.videosites.signin.SignInGrants
import com.maglev.engine.videosites.signin.SignInSites
import com.maglev.engine.videosites.signin.SignInSources
import com.maglev.engine.videosites.signin.SignInStore
import com.maglev.engine.videosites.signin.SignInTickets
import org.json.JSONObject
import java.net.URL
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The Quick card for a video link ([model](../../../../../../../../../../specs/video-sites-quick/QuickCard.tla)). It
 * opens at once, before anything is read; Download and More options are on at once and stay on while the read runs,
 * also after 60 s. Each model action is one function here, on the main thread:
 *
 * - [share] (`YouShare`), [kill] (`YouClose`, and the old read on a second share), [tryAgain] (`YouTryAgain`),
 *   [pickQuality], [pickType], [download] (`YouTapDownload`), [moreOptions] (`YouTapMoreOptions`), [chooseVideos], [openBrowser].
 * - [onAnswer] is `ReadAnswers` for the card's read: only the read the card waits for ([readId]) is shown, and a
 *   killed read shows nothing. [sixtySeconds] and [hardLimit] are the timers, started once yt-dlp is ready.
 * - A read's answer goes stale after [VideoSites.FRESH_MS]: Download writes the job with no answer then, so the job
 *   reads again ([VideoJobs.create] decides by the answer's time).
 */
class QuickVideoFlow(
    private val app: Context,
    private val ui: Handler,
    private val worker: ExecutorService,
    private val host: Host,
) {
    /** What the card needs from its activity. */
    interface Host {
        fun render()
        fun finishCard()
        fun launch(link: String, trustedUrl: String?)
        fun toast(text: String)
        /** The "Saves to" line; [audio] adds the folder music is sorted into, when Sort by type is on. */
        fun folderName(audio: Boolean): String
        fun gone(): Boolean
        /**
         * A quiet read ended without a video or sound. [says]: the reader says why (a sign-in, a lock, a reader that didn't
         * start), or found a playlist or only pictures. True when the card shows what the server says instead, or waits for it.
         */
        fun readOver(says: Boolean): Boolean = false
        /** The file the server named while the page is still read, or null. */
        fun knownFile(): QuickShareAdd.Info? = null
        /** True while the server hasn't said yet what the link is, so it may still name a file. */
        fun asking(): Boolean = false
    }

    /** The model's `card`: what the card shows. `PAGE_LINK` is a link from a web page, not read until you tap. */
    enum class Phase { PAGE_LINK, READING, SLOW, VIDEO, PLAYLIST, ERROR }

    private sealed class Result {
        class Video(
            val json: String, val info: VideoSiteInfo.Info, val trimmed: JSONObject,
            /** The space check for the video row and for the audio row: the card's switch picks which one counts. */
            val lowVideo: QuickShareAdd.LowSpace?, val lowAudio: QuickShareAdd.LowSpace?, val askSpace: List<QuickShareAdd.LowSpace?>,
            /** The Audio the settings ask for, when the read has sound-only files to choose from; null saves the Audio only row. */
            val plan: AudioLadder.Plan?,
            /** The site to ask "Use your account automatically next time?" about, when a read with your account just worked. */
            val askSite: String? = null,
            /** You tapped Try again with my account and this read used it. */
            val accountSite: String? = null,
            val privateRead: Boolean = false,
            val answerRoute: String?,
        ) : Result() {
            val withAccount: Boolean get() = !accountSite.isNullOrBlank()
        }
        /** [unavailable] entries are private or removed; [noLink] ones came without an address. */
        class Playlist(val title: String, val count: Int, val shown: Int, val unavailable: Int, val noLink: Int, val truncated: Boolean, var handoff: VideoSites.Answer?, val readAt: Long, val privateRead: Boolean) : Result()
        /** [site] and [source] are the error's `details`; [snap] is what Maglev knows about [site]'s sign-in, for the block. */
        class Failed(
            val code: String, val site: String? = null, val source: String? = null, val snap: SignInSources.Snapshot? = null,
            val browserOk: Boolean = true,
        ) : Result()
    }

    var phase = Phase.READING
        private set
    private var url = ""
    private var sharedTitle: String? = null
    /** "host" (a known video host and path), or "page" (a server check said page or 403): the quiet read. */
    private var via = "host"
    private val quality = QuickSharePrefs.videoQuality(app)
    /** The Quick card's switch: starts on the Save as setting (on Audio for a music site, see [share]) and changes this download only. */
    private var audio = QuickSharePrefs.videoType(app) == "audio"
    /** Photo on the switch: the post's photos, saved full size through the playlist queue. Only offered when the read has photos. */
    private var photo = false
    /** All on the switch: every item of a post with photos and videos, photos as photos and videos as video. Where such a post opens. */
    private var all = false
    private var pickedKind: Kind? = null
    private val phoneLanguage = QuickSharePrefs.soundLanguage(app)
    private val audioPrefs = QuickSharePrefs.audio(app)

    private var readSeq = 0
    /** The read the card waits for; 0 for none. */
    private var readId = 0
    private var holder: String? = null
    /** When the current read began (epoch ms); handed to Download options so the 3-minute limit isn't restarted. */
    private var readStartedAt = 0L
    private var preparing = false
    private var still = false
    private var errCode: String? = null
    private var errSite: String? = null
    private var errSource: String? = null
    private var errSnap: SignInSources.Snapshot? = null
    private var errBrowserOk = true
    /** True while a guess at the page still runs and nothing was tapped: a late answer of the server may still end it. */
    val guessing: Boolean get() = via == "page" && phase == Phase.READING && !leaving
    /** The next read's `signIn`: "auto", or "on" after Try again with my account. */
    private var signInMode = SIGN_AUTO
    /** The account switch: on puts the site under Sites that use your account. A new read starts with it off. */
    @Volatile private var accountOn = false
    private val accountLock = Any()
    /** The list entry the account switch added: its site and `addedAt`. Read and written under [accountLock]. */
    private var accountEntry: Pair<String, Long>? = null
    private var selection = PostSelection()
    /** The view and the place of the post's pictures. A new read starts them over, with the selection. */
    private var place = PostPlace()
    private val postPreviews = PostPreviews<Bitmap>(::loadPreview)
    /** The files of the last pictures, so a picture's other view, the whole screen and its return to the screen fetch nothing again. */
    private val previewBytes = object : LruCache<String, ByteArray>(minOf(PREVIEW_BYTES.toLong(), Runtime.getRuntime().maxMemory() / 8).toInt()) {
        override fun sizeOf(key: String, value: ByteArray) = value.size
    }
    private var video: Result.Video? = null
    private var answerAt = 0L
    private var privateRead: Boolean? = null
    private var postGeneration: String? = null
    private var playlist: Result.Playlist? = null
    private var picked: Int? = null
    /** Download or More options was tapped: the card is on its way out and ignores any answer. */
    private var leaving = false
    /** The button whose add is being written: it says "Adding…" until the card closes. Null when none is. */
    private var addingBy: CardAction? = null
    private var answerDuringSave: Result? = null
    private var addFailed = false
    /**
     * A muted line the share adds when Download right away is on but the card opened anyway because notifications are
     * off: a failure after the bar would have nowhere to show.
     */
    var shareNote: String? = null
    var picture: Bitmap? = null
        private set
    private var pictureFrom: String? = null
    /** A YouTube video's title and channel from its oEmbed page, shown while the read runs. The read's own title wins. */
    private var peeked: YouTubePeek.Peek? = null

    private val stillTimer = Runnable { still = true; host.render() }
    private val slowTimer = Runnable { sixtySeconds() }
    private val hardTimer = Runnable { hardLimit() }
    private val pageTimer = Runnable { pageGiveUp() }

    /** The page-link card also offers the browser when the link came through Open with: that person may only want to watch. */
    private var openInBrowserLine = false

    /** A link to a post site: its errors say "post", not "video". */
    private val post get() = VideoHosts.isPostLink(url)
    /** Nothing says yet what the link holds (a post or an unknown page), so the card says "media" and not "video". */
    private val media get() = VideoHosts.kind(app, url).let { it == VideoHosts.Kind.POST || it == VideoHosts.Kind.PAGE }
    private val isPlaylistLink get() = VideoHosts.isPlaylist(app, url)

    // region the model's actions

    /** `YouShare`: a link on a known video host is read at once; [fromPage] links wait for a tap. */
    fun share(link: String, title: String?, viaPage: Boolean, fromPage: Boolean, viaAlias: Boolean = false) {
        url = link
        openInBrowserLine = viaAlias
        sharedTitle = title?.trim()?.takeIf { it.isNotEmpty() && !it.startsWith("http", ignoreCase = true) }
        via = if (viaPage) "page" else "host"
        // A music site's link is a song: the card opens on Audio, also where the song has a picture (YouTube Music).
        if (VideoHosts.isMusic(app, link)) audio = true
        if (fromPage) {
            phase = Phase.PAGE_LINK
            host.render()
            return
        }
        VideoHosts.youTubeId(url)?.let { fetchPicture("https://i.ytimg.com/vi/$it/hqdefault.jpg") }
        peek()
        startRead(fresh = false)
    }

    /** The share couldn't write its job: the card it opened instead says so, and Download tries again. */
    fun writeFailed() {
        addFailed = true
        host.render()
    }

    /** The lines the share path adds to a reading or read card. */
    private fun shareLines(): List<String> = listOfNotNull(shareNote, if (asks) QuickShareText.ASK_HINT else null)

    /** Add to queue: the same job as Download, saved paused. Only while a single video is in view (not a post's photos or All). */
    private fun queueButton(): List<VButton> =
        if (photo || all) emptyList() else listOf(VButton(CardAction.ADD_TO_QUEUE, addLabel(CardAction.ADD_TO_QUEUE, QuickShareText.ADD_TO_QUEUE), enabled = downloadEnabled()))

    /** [label], or "Adding…" while [action] is the button that was tapped. */
    private fun addLabel(action: CardAction, label: String): String = if (addingBy == action) QuickShareText.ADDING else label

    /** Change, for the Ask each time hint: Settings › Video sites with Video quality in view. */
    private fun changeButton(): List<VButton> = if (asks) listOf(VButton(CardAction.CHANGE_SETTINGS, QuickShareText.CHANGE)) else emptyList()

    fun changeSettings() {
        if (leaving) return
        leaving = true
        host.launch("maglev://settings/video-sites?focus=video-sites-quality", null)
    }

    /** Kills the card's read and forgets it: `YouClose`, a second share, Try again and the hard limit all go through here. */
    fun kill() {
        clocks(false)
        holder?.let { VideoSites.cancel(it) }
        holder = null
        readId = 0
        answerDuringSave = null
    }

    /** `YouTryAgain`: on "taking too long" or a failed read. The old read is killed and a fresh one starts, with a new clock. */
    fun tryAgain() {
        if (phase != Phase.SLOW && phase != Phase.ERROR && phase != Phase.PAGE_LINK) return
        // A link from a web page fetches nothing, its picture included, until this tap.
        if (phase == Phase.PAGE_LINK) {
            VideoHosts.youTubeId(url)?.let { fetchPicture("https://i.ytimg.com/vi/$it/hqdefault.jpg") }
            peek()
        }
        kill()
        startRead(fresh = true)
    }

    /**
     * Try again with my account: a fresh read with `signIn: "on"` (Maglev picks where the account comes from). Only from a
     * sign-in error; the job a Download then saves keeps `auto`, so it uses your account only for a listed site.
     */
    fun tryWithAccount() {
        if (phase != Phase.ERROR) return
        kill()
        startRead(fresh = true, mode = SIGN_ON)
    }

    /**
     * Sign in to {site} (and Sign in with another account): Download options opens with Maglev's sign-in tab on top. The card
     * has no screen under the browser, so it asks Kotlin for a one-shot ticket for the site (128 random bits, in memory, 2
     * minutes) that Download options takes once (`signInTakeTicket`). A link from a web page can't carry a ticket Kotlin issued.
     */
    fun signIn() {
        val site = errSite ?: return
        if (phase != Phase.ERROR || leaving) return
        leaving = true
        val ticket = SignInTickets.issue(site)
        launchLink("download-options", url) { "&signInTicket=" + Uri.encode(ticket) }
    }

    /** Open: Download options for the link, which reads again and shows the code's block. */
    fun openOptions() {
        if (leaving) return
        leaving = true
        launchLink("download-options", url)
    }

    /** Use a cookies file, Open cookies file: Settings → Sites that use your account, with that section open. */
    fun otherWays() = host.launch("maglev://settings/video-sites-sign-in?other=1", null)

    /** Open settings for a private-browsing refusal: Settings → Browser → Privacy and site data. */
    fun privateSettings() = host.launch("maglev://settings/browser-privacy", null)

    /**
     * The account switch: on adds the site to Sites that use your account, off takes that entry back. A site listed some
     * other way stays listed, and playlists already running keep the yes you gave them. Two quick taps can reach the
     * workers in any order, so each one saves what the switch says by then, and the last one saves the final answer.
     */
    fun answerNextTime(yes: Boolean) {
        val site = video?.askSite ?: return
        if (leaving || accountOn == yes) return
        accountOn = yes
        worker.execute {
            synchronized(accountLock) {
                val on = accountOn
                try {
                    if (on) {
                        SignInStore.addSite(app, site)?.let { accountEntry = site to it }
                    } else {
                        accountEntry?.takeIf { it.first == site }?.let {
                            SignInStore.takeBackSite(app, site, it.second)
                            accountEntry = null
                        }
                    }
                } catch (t: Throwable) {
                    Log.w(TAG, "account switch not saved: ${t.javaClass.simpleName}")
                    // The switch must not claim what isn't saved.
                    ui.post { if (!host.gone() && accountOn == on) { accountOn = !on; host.render() } }
                }
            }
        }
    }

    fun pickQuality(i: Int) {
        if (phase != Phase.VIDEO || !asks) return
        // The chip's place in the list is not its row's place when the audio rows are left out of the chips.
        picked = askIndexes().getOrNull(i) ?: return
        host.render()
    }

    internal enum class Kind { ALL, VIDEO, AUDIO, PHOTO }

    /**
     * The All | Video | Audio | Photo switch: [i] is the place of the half tapped among the kinds the read has ([kinds]). It
     * changes this download only, and needs no new read: every row comes from the read the card already has.
     */
    fun pickType(i: Int) {
        if (leaving || phase !in ACTION_PHASES) return
        val next = kinds().getOrNull(i) ?: return
        pickedKind = pickedByTap(next, phase == Phase.VIDEO, media)
        if (next == kind()) return
        setKind(next)
        fetchCardPicture()
        host.render()
    }

    private fun setKind(k: Kind) {
        all = k == Kind.ALL
        audio = k == Kind.AUDIO
        photo = k == Kind.PHOTO
    }

    private fun kind(): Kind = if (all) Kind.ALL else if (photo) Kind.PHOTO else if (audio) Kind.AUDIO else Kind.VIDEO

    /**
     * The kinds the switch offers, in its order: only what the post has. A video (a reel) is Video and Audio, never Photo:
     * its cover is not a photo. Photos only is Photo alone. Photos and videos together add All. Before the read, Video
     * and Audio (a card can't know about photos yet). Keep a tapped choice visible if the read cannot save that format.
     */
    private fun kinds(keepPicked: Boolean = true): List<Kind> = listOfNotNull(
        Kind.ALL.takeIf { isMixed() },
        Kind.VIDEO.takeIf { hasVideo() || (keepPicked && pickedKind == it) },
        Kind.AUDIO.takeIf { hasAudio() || (keepPicked && pickedKind == it) },
        Kind.PHOTO.takeIf { hasPhoto() },
    )

    /** True when the read found photos in the post (Instagram). False before the read. */
    private fun hasPhoto(): Boolean = video?.info?.photos?.isNotEmpty() == true

    /** All reads each video separately, even when the first one has no usable picture. */
    private fun isMixed(): Boolean = video?.info?.mixed == true

    /** "Ask each time" applies to pictures only: Audio has no heights to ask about, a photo is saved full size, and All uses the setting's height. */
    private val asks get() = quality == "ask" && !audio && !photo && !all

    /** True when the read has a row that saves as audio. A card that hasn't read yet assumes it does. */
    private fun hasAudio(): Boolean = video?.let { it.plan != null || it.info.options.any { o -> o.audioOnly } } ?: true

    /** True when the read has a picture row. A card that hasn't read yet assumes it does. */
    private fun hasVideo(): Boolean = video?.info?.options?.any { !it.audioOnly } ?: true

    /** The switch is only a choice when the read has two kinds or more. */
    private fun hasSwitch(): Boolean = kinds().size > 1

    /** The rows "Ask each time" lists as chips: with the switch on the card, Audio is the switch's job, not a chip's. */
    private fun askIndexes(): List<Int> {
        val options = video?.info?.options ?: return emptyList()
        // A height this phone can't play is left off the chips while another one plays (Download options lists it and
        // says so): a chip becomes a height for the job, and `VideoSiteInfo.pick` would not take that height anyway.
        val plays = options.any { !it.audioOnly && !it.wontPlay }
        return options.withIndex().filter { !hasSwitch() || !it.value.audioOnly }.filter { !(plays && it.value.wontPlay) }.map { it.index }
    }

    private fun selectedSpace(): QuickShareAdd.LowSpace? {
        val v = video ?: return null
        if (!asks) return if (audio) v.lowAudio else v.lowVideo
        if (picked == null) return null
        return v.askSpace.getOrNull(picked ?: return null)
    }

    private fun downloadEnabled(): Boolean {
        if (leaving) return false
        if (phase !in ACTION_PHASES) return false
        if (phase == Phase.VIDEO && kind() !in kinds(keepPicked = false)) return false
        if (photo || all) {
            val info = video?.info ?: return false
            return phase == Phase.VIDEO && (if (all) isMixed() else hasPhoto()) &&
                selection.picked(postTiles(info, all)).isNotEmpty()
        }
        if (phase == Phase.VIDEO && selectedSpace()?.tooBigForCard == true) return false
        return !asks || (phase == Phase.VIDEO && picked != null)
    }

    /** The quality the job uses: the setting, "audio" for Audio, or the chip picked with "Ask each time". */
    private fun jobQuality(): String {
        if (audio) return "audio"
        if (quality != "ask") return quality
        val o = video?.info?.options?.getOrNull(picked ?: -1) ?: return "best"
        return when {
            o.audioOnly -> "audio"
            o.height != null -> "${o.height}p"
            else -> "best"
        }
    }

    /**
     * `YouTapDownload`. The job is written to disk before the card closes. A read still running goes to the job; a
     * fresh answer is added as it is; a stale one (10 minutes old) is read again by the job.
     */
    fun download(anyway: Boolean = false, queued: Boolean = false) {
        if (!downloadEnabled()) return
        // Add to queue is not offered for a post's photos or All: they go to the playlist queue, which has its own list.
        if (photo || all) { downloadItems(all); return }
        leaving = true
        addingBy = if (queued) CardAction.ADD_TO_QUEUE else if (anyway) CardAction.DOWNLOAD_ANYWAY else CardAction.DOWNLOAD
        addFailed = false
        clocks(false)
        val reading = phase == Phase.READING || phase == Phase.SLOW
        val cardHolder = if (reading) holder else null
        val v = video
        val title = v?.info?.title?.ifEmpty { null } ?: peeked?.title ?: sharedTitle
        val q = jobQuality()
        val answer = if (phase == Phase.VIDEO) v?.json else null
        val at = if (answer != null) answerAt else null
        val link = url
        val videoOnly = kind() == Kind.VIDEO && (phase == Phase.VIDEO || pickedKind == Kind.VIDEO)
        val audioOnly = pickedKind == Kind.AUDIO
        val file = if (reading) host.knownFile() else null
        val askFile = reading && host.asking()
        val account = answer != null && v?.withAccount == true
        val keepPrivate = (cardHolder != null && privateRead != false) || v?.privateRead == true
        val cardReadId = readId
        val generation = postGeneration
        host.render()
        worker.execute {
            // First, as it is at the tap: the private tab may be gone by the time the job reads or adds. It can take a file and
            // its lock to know, so never on the main thread.
            val noSession = keepPrivate || runCatching { LinkSignIn.heldBack(app) }.getOrDefault(true)
            val id = VideoJobs.create(
                app, link, title, q, cardHolder, answer, at, anyway = anyway, queued = queued, videoOnly = videoOnly, audioOnly = audioOnly, file = file, askFile = askFile, noSession = noSession, account = account,
                postGeneration = generation, answerRoute = v?.answerRoute,
            )
            ui.post {
                val pending = answerDuringSave
                answerDuringSave = null
                if (id != null) {
                    // The read is the job's now: closing the card must not kill it.
                    if (cardHolder != null) { holder = null; readId = 0 }
                    host.toast(if (queued) QuickShareText.ADDING_TO_QUEUE else QuickShareText.ADDING_TO_MAGLEV)
                    host.finishCard()
                } else {
                    leaving = false
                    addingBy = null
                    addFailed = true
                    if (pending != null) onAnswer(cardReadId, pending)
                    host.render()
                }
            }
        }
    }

    /**
     * Download on Photo or All: each selected item goes to the playlist queue, written to
     * disk before the card closes. Each entry is the post link with the item's place (`img_index`): a photo reads the post
     * once (the read cache answers the rest) and a video reads its own place. The queue verifies the selected
     * identity before adding. Transfers use the saved mark to find a photo again even if its place changes.
     */
    private fun downloadItems(withVideos: Boolean) {
        val v = video ?: return
        val picked = selection.picked(postTiles(v.info, withVideos))
        if (picked.isEmpty()) return
        leaving = true
        addingBy = CardAction.DOWNLOAD
        addFailed = false
        clocks(false)
        host.render()
        val link = url
        val generation = postGeneration
        val id = readId
        worker.execute {
            val noSession = v.privateRead || runCatching { LinkSignIn.heldBack(app) }.getOrDefault(true)
            val items = itemsSpec(v.info, link, withVideos, quality, picked)
            val granted = VideoJobs.postQueueSpec(items, link, noSession, v.accountSite, generation)
            val res = try { PlaylistQueue.start(app, granted) } catch (t: Throwable) { mapOf("ok" to false) }
            ui.post {
                if (id != readId || host.gone()) return@post
                if (res["ok"] == true) {
                    host.toast(QuickShareText.ADDING_TO_MAGLEV)
                    host.finishCard()
                } else {
                    leaving = false
                    addingBy = null
                    addFailed = true
                    host.render()
                }
            }
        }
    }

    /**
     * `YouTapMoreOptions`: Download options in Maglev. A read still running goes with it: its hold moves to a holder id
     * the screen takes over (`maglev://download-options?url=&holder=`), so the read is never read twice and never
     * left running. If the screen never takes it, the 3-minute limit lets the read go. A finished read waits in the
     * read cache with its time, which the screen checks for age. `file=1` goes along when the server named a file meanwhile, or
     * hasn't answered yet: a read that finds no video then ends on Add a link, which asks the server, once. With `private=1` private browsing held the browser's sign-in back at
     * this tap: the read goes on without your account, and all that the screen saves is private.
     */
    fun moreOptions() {
        if (leaving || phase !in ACTION_PHASES) return
        val file = (phase == Phase.READING || phase == Phase.SLOW) && (host.knownFile() != null || host.asking())
        leaving = true
        clocks(false)
        val link = url
        val cardHolder = holder
        val keepPrivate = (cardHolder != null && privateRead != false) || video?.privateRead == true
        launchLink("download-options", link, keepPrivate = keepPrivate) { held ->
            var taken: String? = null
            var since = ""
            cardHolder?.let { h ->
                val options = "options-" + VideoSites.newHolder()
                taken = VideoSites.handoffToOptions(h, options, link, held)
                if (taken == options) {
                    since = "&since=" + readStartedAt
                    val left = (readStartedAt + VideoJobs.READ_LIMIT_MS - System.currentTimeMillis()).coerceAtLeast(0)
                    OPTIONS_TIMER.schedule({ VideoSites.cancel(options) }, left, TimeUnit.MILLISECONDS)
                }
            }
            holder = null
            readId = 0
            (taken?.let { "&holder=" + Uri.encode(it) + since } ?: "") + (if (file) "&file=1" else "")
        }
    }

    /**
     * Opens Maglev's [screen] on [link], with `private=1` when private browsing holds the browser's sign-in back at the tap:
     * that screen reads the link itself. [more] is the rest of the route, made on the main thread just before the card goes.
     */
    private fun launchLink(screen: String, link: String, keepPrivate: Boolean = false, more: (held: Boolean) -> String = { "" }) = worker.execute {
        val held = keepPrivate || runCatching { LinkSignIn.heldBack(app) }.getOrDefault(true)
        ui.post { if (!host.gone()) host.launch("maglev://$screen?url=" + Uri.encode(link) + more(held) + VideoJobs.privateParam(held), link) }
    }

    /** `YouChooseVideos`: a playlist always opens the picker. */
    fun chooseVideos() {
        if (phase != Phase.PLAYLIST) return
        val current = playlist
        val link = url
        launchLink("choose-videos", link, keepPrivate = current?.privateRead != false) { held ->
            val handoff = if (!held && playlist === current) current?.handoff?.let { VideoSites.holdPlaylistPage(link, it, current.readAt) } else null
            if (handoff == null) "" else "&playlistRead=" + Uri.encode(handoff)
        }
    }

    /** "Get the playlist" on a video that is part of one. */
    fun getPlaylist() {
        val list = playlistOf(url) ?: return
        val link = "https://www.youtube.com/playlist?list=" + Uri.encode(list)
        launchLink("choose-videos", link, keepPrivate = video?.privateRead != false)
    }

    /** `YouOpenBrowser`: the page in Maglev's browser, where a found stream opens the stream sheet. */
    fun openBrowser() = host.launch("maglev://browser?url=" + Uri.encode(url), null)

    fun update() = host.launch("maglev://settings/updates", null)

    /** An error's step: its main or second button. */
    fun step(s: ErrorStep) = when (s) {
        ErrorStep.BROWSER -> openBrowser()
        ErrorStep.RETRY -> tryAgain()
        ErrorStep.CLOSE -> host.finishCard()
        ErrorStep.UPDATE -> update()
        ErrorStep.OPEN -> openOptions()
    }

    // endregion

    // region reads and timers

    private fun startRead(fresh: Boolean, mode: String = SIGN_AUTO) {
        signInMode = mode
        accountOn = false
        val id = ++readSeq
        val h = VideoSites.newHolder()
        val link = url
        val list = isPlaylistLink
        // Reserve before showing the buttons, so another action can arrive even before the worker starts.
        postGeneration = if (!list && fresh && mode == SIGN_ON) SignInGrants.postGeneration() else null
        if (!list && fresh && mode == SIGN_ON) VideoSites.reserveAccountRetry(h, link) else VideoSites.reserve(h)
        readId = id
        holder = h
        readStartedAt = System.currentTimeMillis()
        privateRead = null
        val arrived = ReadTiming.now()
        phase = Phase.READING
        errCode = null
        errSite = null
        errSource = null
        errSnap = null
        still = false
        video = null
        playlist = null
        picked = null
        preparing = !VideoSites.isReady()
        host.render()
        val q = quality
        worker.execute {
            val held = runCatching { LinkSignIn.heldBack(app) }.getOrDefault(true)
            if (held && !list && fresh && mode == SIGN_ON) VideoSites.bindPrivateCardRetry(h)
            ui.post { if (id == readId) privateRead = held }
            val result = try {
                // The first read after an install unpacks Python. The clocks start once that's done.
                if (!held) News.noteNewsUse(app, "video")
                VideoSites.prepare(app, h)
                if (!held) ReadTiming.mark("card$id", VideoHosts.hostOf(link), "card_prepared", arrived)
                ui.post { if (id == readId) { preparing = false; clocks(true); host.render() } }
                val how = modeFor(mode, held)
                if (list) {
                    val answer = VideoSites.readPlaylist(app, link, 1, h, how)
                    val readAt = android.os.SystemClock.elapsedRealtime()
                    val handoff = answer.takeIf { !held && how == SIGN_AUTO && !it.signIn.used && !it.keepsCookies }
                    playlistResult(answer.json, handoff, readAt, held)
                } else {
                    val explicit = fresh && how == SIGN_ON
                    val answer = VideoSites.read(app, link, h, fresh, null, how, privateRead = held, retainForOptions = explicit && held)
                    videoResult(answer, q, asked = explicit, held = held)
                }
            } catch (e: VideoSites.VideoSitesException) {
                failed(e)
            } catch (t: Throwable) {
                // The exception's class only: its text can be yt-dlp's, which can hold the account's cookies.
                Log.w(TAG, "read failed: ${t.javaClass.simpleName}")
                Result.Failed(VideoSites.FAILED)
            }
            if (!held) ReadTiming.mark("card$id", VideoHosts.hostOf(link), "card_answer", arrived)
            ui.post {
                onAnswer(id, result)
                if (!held) ReadTiming.mark("card$id", VideoHosts.hostOf(link), "card_shown", arrived)
            }
        }
    }

    /** Builds what the card shows from a read, off the main thread: the quality pick and the space check. */
    private fun videoResult(answer: VideoSites.Answer, q: String, asked: Boolean, held: Boolean): Result {
        val json = answer.json
        val trimmed = JSONObject(json)
        if (trimmed.optString("_type") == "playlist") return Result.Failed(PLAYLIST)
        val buildBegan = ReadTiming.now()
        val info = VideoSiteInfo.build(trimmed, phoneLanguage, CodecProbe.get(app)) { VideoHosts.siteOf(VideoHosts.all(app), it) != null }
        if (!held) ReadTiming.mark("card", VideoHosts.hostOf(url), "info_build", buildBegan)
        // A page no site-specific reader knows: no formats at all is just a page, not a video Maglev can't save.
        if (via == "page" && (trimmed.optJSONArray("formats")?.length() ?: 0) == 0 && info.photos.isEmpty()) return Result.Failed(VideoSites.NOT_SUPPORTED)
        if (info.options.isEmpty() && info.photos.isEmpty()) return Result.Failed("SITE_NO_FORMAT")
        val space = try { EngineHost.admissionSnapshot() } catch (t: Throwable) { null }
        fun low(bytes: Long?, output: Long?): QuickShareAdd.LowSpace? =
            bytes?.let { QuickShareAdd.lowSpace(space, it, output) }
        // Check each chip on the worker, using the same quality selection the job will use.
        val askSpace = if (q == "ask") info.options.map { option ->
            val quality = when {
                option.audioOnly -> "audio"
                option.height != null -> "${option.height}p"
                else -> "best"
            }
            val choice = VideoSiteInfo.pick(info, quality)
            low(choice?.estBytes, choice?.outputBytes)
        } else emptyList()
        val row = if (q == "ask") null else VideoSiteInfo.pick(info, q)
        // A read with your account worked: ask about the site once, unless it is listed or you already said No.
        val askSite = if (answer.signIn.used) answer.signIn.site.takeIf { it.isNotEmpty() && !SignInStore.isListed(app, it) && !SignInStore.isDeclined(app, it) } else null
        // The Audio the settings ask for, chosen once here so the card's line and its space check agree.
        val audioChoice = AudioAdd.choose(info, audioPrefs)
        return Result.Video(
            json, info, trimmed, low(row?.estBytes, row?.outputBytes), low(audioChoice?.needBytes, audioChoice?.outputBytes), askSpace,
            audioChoice?.plan, askSite, accountSite = if (asked && answer.signIn.used) answer.signIn.site else null,
            privateRead = held, answerRoute = answer.routeId,
        )
    }

    /**
     * A failed read with what the sign-in block needs, found off the main thread (`SignInSources.snapshot` reads the jar and
     * the files): the error's site and source, whether Maglev knows you're signed in, whether its browser can share a sign-in.
     */
    private fun failed(e: VideoSites.VideoSitesException): Result {
        val site = e.site
        val askedFor = e.code == VideoSites.NEEDS_LOGIN || e.code == VideoSites.MAY_NEED_LOGIN || (e.code == SIGN_MISSING && e.source != "file")
        val snap = if (site != null && askedFor) try { SignInSources.snapshot(app, site) } catch (t: Throwable) { null } else null
        val ok = try { SignInCookies.browserSupported() } catch (t: Throwable) { false }
        return Result.Failed(e.code, site, e.source, snap, ok)
    }

    private fun playlistResult(json: String, handoff: VideoSites.Answer?, readAt: Long, held: Boolean): Result {
        val o = JSONObject(json)
        val entries = o.optJSONArray("entries")
        val shown = entries?.length() ?: 0
        val count = o.optInt("playlist_count", shown).coerceAtLeast(shown)
        val noLink = o.optInt("no_link", 0)
        // Entries left out as private or removed: the site's count minus what's listed, when the list isn't cut at 100.
        val truncated = o.optBoolean("truncated")
        val unavailable = if (truncated) 0 else (count - shown - noLink).coerceAtLeast(0)
        val privatePage = held || o.optBoolean("private_read")
        return Result.Playlist(o.optString("title").trim(), count, shown, unavailable, noLink, truncated,
            handoff.takeUnless { privatePage }, readAt, privatePage)
    }

    private fun expirePlaylistPreview(result: Result.Playlist) {
        if (result.handoff == null) return
        val remaining = VideoSites.playlistHandoffRemaining(result.readAt)
        if (remaining == 0L) result.handoff = null
        else ui.postDelayed({ result.handoff = null }, remaining)
    }

    /** `ReadAnswers` for the card's read. A read the card no longer waits for, or a killed one, changes nothing. */
    private fun onAnswer(id: Int, r: Result) {
        if (id != readId || id == 0 || host.gone()) return
        if (r is Result.Failed && r.code == VideoSites.CANCELLED) return
        if (leaving) {
            // If the job cannot be saved, the card still needs the answer that arrived during the save.
            if (addingBy != null) answerDuringSave = r
            return
        }
        clocks(false)
        if (r !is Result.Video || !r.withAccount) {
            holder?.let { VideoSites.cancel(it) }
            holder = null
        }
        when (r) {
            is Result.Video -> {
                selection = PostSelection()
                place = PostPlace()
                video = r
                setKind(kindAfterRead(pickedKind, kind(), kinds(keepPicked = false)))
                answerAt = System.currentTimeMillis()
                phase = Phase.VIDEO
                fetchCardPicture()
                // Pictures are no video: a file the server named, or may still name, comes first.
                if (via == "page" && r.info.options.isEmpty() && host.readOver(says = true)) return
            }
            is Result.Playlist -> {
                playlist = r
                expirePlaylistPreview(r)
                phase = Phase.PLAYLIST
                // A playlist is no video either: a file the server named, or may still name, comes first.
                if (via == "page" && host.readOver(says = true)) return
            }
            is Result.Failed -> {
                if (r.code == PLAYLIST) {
                    phase = Phase.PLAYLIST
                    playlist = null
                    if (via == "page" && host.readOver(says = true)) return
                } else {
                    errCode = codeShown(r.code, viaPage = via == "page")
                    errSite = r.site
                    errSource = r.source
                    errSnap = r.snap
                    errBrowserOk = r.browserOk
                    phase = Phase.ERROR
                    if (via == "page" && host.readOver(says = !saysNothing(r.code))) return
                }
            }
        }
        host.render()
    }

    /**
     * `PageGiveUp`: a guess on an unlisted page takes about 20 s, not the 60 s a known site gets. The read is killed and
     * the card says the site didn't answer, with Try again and Maglev's browser.
     */
    private fun pageGiveUp() {
        if (phase != Phase.READING || readId == 0 || via != "page") return
        kill()
        errCode = VideoSites.READ_TIMEOUT
        phase = Phase.ERROR
        if (host.readOver(says = false)) return
        host.render()
    }

    /** `SixtySecondsPass`: "This site is taking too long". The read keeps going, so a late answer still lands. */
    private fun sixtySeconds() {
        if (phase != Phase.READING || readId == 0) return
        phase = Phase.SLOW
        host.render()
    }

    /** `HardLimit`: 3 minutes with no answer. The read is killed and the card says it couldn't read the video. */
    private fun hardLimit() {
        if (phase != Phase.SLOW || readId == 0) return
        kill()
        errCode = VideoSites.READ_TIMEOUT
        phase = Phase.ERROR
        host.render()
    }

    private fun clocks(on: Boolean) {
        ui.removeCallbacks(stillTimer)
        ui.removeCallbacks(slowTimer)
        ui.removeCallbacks(hardTimer)
        ui.removeCallbacks(pageTimer)
        if (!on) return
        ui.postDelayed(stillTimer, STILL_MS)
        if (via == "page") {
            ui.postDelayed(pageTimer, PAGE_MS)
            return
        }
        ui.postDelayed(slowTimer, SLOW_MS)
        ui.postDelayed(hardTimer, HARD_MS)
    }

    // endregion

    // region picture

    /**
     * Asks YouTube's oEmbed page for the title and channel, beside the read (a YouTube video only, never a playlist). Only
     * data shown inside the reading card: it changes no phase, and a miss leaves the card as it was.
     */
    private fun peek() {
        if (peeked != null || isPlaylistLink || VideoHosts.youTubeId(url) == null) return
        val link = url
        worker.execute {
            val p = YouTubePeek.peek(link) ?: return@execute
            ui.post {
                if (!host.gone() && url == link) {
                    peeked = p
                    // Once the card has loaded, a late peek must not pop a line in.
                    if (phase == Phase.READING || phase == Phase.SLOW) host.render()
                }
            }
        }
    }

    /** The thumbnail, fetched off the main thread: https only, never a local address, at most [MAX_PICTURE] bytes. */
    private fun fetchPicture(link: String) {
        if (!link.startsWith("https://", ignoreCase = true) || pictureFrom == link) return
        pictureFrom = link
        loadPreview(PreviewCell(link, CARD_PICTURE) {}) { b ->
            if (b != null && pictureFrom == link) {
                picture = b
                if (!choosing()) host.render()
            }
        }
    }

    /** True while the card shows the picker, which has no place for the one big picture. Drawing the card again would close an open one. */
    private fun choosing(): Boolean = (photo || all) && video?.info?.let { postTiles(it, all).size > 1 } == true

    /** The one big picture of a video or a single photo, once the card has a place for it. */
    private fun fetchCardPicture() {
        val info = video?.info ?: return
        if (picture != null || choosing()) return
        val link = if (!hasPhoto()) info.thumbnail else info.photos.singleOrNull()?.let { photoPreview(it.url, it.preview) }
        link?.let { fetchPicture(it) }
    }

    /** The picker asks only for previews on screen. No account headers, redirects or original fallback. */
    private fun loadPreview(cell: PreviewCell<Bitmap>, done: (Bitmap?) -> Unit) {
        val links = listOfNotNull(cell.link, cell.spare).distinct().filter(::mayFetch)
        if (host.gone() || links.isEmpty()) return done(null)
        worker.execute {
            val b = links.firstNotNullOfOrNull { pictureAt(it, cell.box) }
            ui.post { done(if (host.gone()) null else b) }
        }
    }

    private fun mayFetch(link: String): Boolean {
        if (!link.startsWith("https://", ignoreCase = true)) return false
        val h = Uri.parse(link).host ?: return false
        return !LocalHost.isLanHost(h)
    }

    private fun pictureAt(link: String, box: PreviewBox): Bitmap? = try {
        (previewBytes.get(link) ?: fetchPreview(link)?.also { previewBytes.put(link, it) })?.let { scaled(it, box) }
    } catch (t: Throwable) {
        null
    }

    private fun fetchPreview(link: String): ByteArray? {
        val c = EngineHost.openPage(URL(link))
        c.connectTimeout = 5000
        c.readTimeout = 5000
        c.instanceFollowRedirects = false
        try {
            if (c.responseCode != 200 || c.contentLength > MAX_PICTURE) return null
            return c.inputStream.use { readAtMost(it, MAX_PICTURE) }
        } finally {
            c.disconnect()
        }
    }

    /** The picture at the size it is shown. A box to fill gets the middle of it, any other the whole picture. */
    private fun scaled(bytes: ByteArray, box: PreviewBox): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val size = pictureSize(bounds.outWidth, bounds.outHeight, box) ?: return null
        val read = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = size.sample }) ?: return null
        val part = if (!box.fill) read else {
            val w = minOf(read.width, read.height * size.width / size.height).coerceAtLeast(1)
            val h = minOf(read.height, read.width * size.height / size.width).coerceAtLeast(1)
            Bitmap.createBitmap(read, (read.width - w) / 2, (read.height - h) / 2, w, h)
        }
        // A picture decoded smaller than its box, to spare memory, is left as it is.
        if (part.width <= size.width && part.height <= size.height) return part
        return Bitmap.createScaledBitmap(part, size.width, size.height, true)
    }

    // endregion

    // region what the card shows

    fun state(): VideoCardState {
        val site = siteName()
        val close = VButton(CardAction.CLOSE, QuickShareText.CLOSE)
        val more = VButton(CardAction.MORE_OPTIONS, QuickShareText.MORE_OPTIONS, enabled = !leaving)
        val folder = host.folderName(audio && !photo && !all)
        val pl = playlist
        return when (phase) {
            Phase.ERROR -> errorCard(site)
            Phase.PLAYLIST -> {
                val lines = ArrayList<String>()
                // An album or set on a music site is songs.
                val songs = VideoHosts.isMusic(app, url)
                if (pl != null && pl.truncated) lines += QuickShareText.firstOf(pl.shown, pl.count)
                if (pl != null && pl.unavailable > 0) lines += QuickShareText.unavailableLine(pl.unavailable, songs)
                if (pl != null && pl.noLink > 0) lines += QuickShareText.noLinkLine(pl.noLink, songs)
                VideoCardState(
                    site, Icon.QUEUE, null, pl?.title?.ifEmpty { null } ?: sharedTitle ?: QuickShareText.PLAYLIST_TITLE, null, false, null,
                    pl?.let { QuickShareText.playlistMeta(it.count, songs) }, lines, emptyList(), null, folder,
                    emptyList(), VButton(CardAction.CHOOSE_VIDEOS, if (songs) QuickShareText.CHOOSE_SONGS else QuickShareText.CHOOSE_VIDEOS),
                )
            }
            Phase.PAGE_LINK -> VideoCardState(
                site, if (media) Icon.LINK else Icon.VIDEO, null, sharedTitle ?: if (media) QuickShareText.PAGE_MEDIA_TITLE else QuickShareText.PAGE_LINK_TITLE, null, false, null, null,
                listOf(VideoHosts.hostOf(url) ?: url), emptyList(), null, folder,
                (if (openInBrowserLine) listOf(VButton(CardAction.OPEN_BROWSER, QuickShareText.OPEN_IN_BROWSER)) else emptyList<VButton>()) +
                    VButton(CardAction.READ_VIDEO, if (media) QuickShareText.LOOK_FOR_MEDIA else QuickShareText.READ_THIS_VIDEO),
                downloadButton(), segment = segment(),
            )
            Phase.READING, Phase.SLOW -> {
                val list = isPlaylistLink
                val waiting = when {
                    list -> QuickShareText.READING_PLAYLIST
                    VideoHosts.isMusic(app, url) -> QuickShareText.READING_SONG
                    via == "page" -> if (media) QuickShareText.LOOKING_FOR_MEDIA else QuickShareText.LOOKING_FOR_VIDEO
                    media -> QuickShareText.READING_MEDIA
                    else -> QuickShareText.READING_VIDEO
                }
                val known = if (list) sharedTitle else peeked?.title ?: sharedTitle
                val title = known ?: waiting
                val status = when {
                    preparing -> QuickShareText.GETTING_READY
                    still -> QuickShareText.STILL_READING
                    known != null -> waiting
                    // Only once Download was tapped: the job then waits for the read. Before that nothing is queued. Not for Add
                    // to queue, which saves nothing until it is started.
                    leaving && addingBy != CardAction.ADD_TO_QUEUE && !list && via != "page" -> QuickShareText.DOWNLOAD_AFTER_READ
                    else -> null
                }
                val slow = phase == Phase.SLOW
                VideoCardState(
                    site, if (list) Icon.QUEUE else if (media) Icon.LINK else if (audio && !photo && !all) Icon.AUDIO else Icon.VIDEO, null, title, if (slow) null else status, !slow,
                    if (slow) Notice(Icon.CLOCK, QuickShareText.SLOW_TITLE, QuickShareText.SLOW_BODY, null, error = true) else null,
                    if (list) null else if (audio) QuickShareText.audioBeforeRead(audioPrefs.format) else if (quality == "ask") null else if (media) QuickShareText.videosAndPhotos(quality) else QuickShareText.upTo(quality), if (list) emptyList() else shareLines(), emptyList(),
                    if (addFailed) QuickShareText.COULD_NOT_ADD else null, folder,
                    // Download and More options stay on, also after 60 s: the read keeps going. Close stops it with the card.
                    when {
                        list -> emptyList()
                        slow -> listOf(VButton(CardAction.TRY_AGAIN, QuickShareText.TRY_AGAIN), VButton(CardAction.OPEN_BROWSER, QuickShareText.OPEN_IN_BROWSER), more)
                        via == "page" -> listOf(more)
                        else -> changeButton() + queueButton() + more
                    },
                    if (list) close else downloadButton(),
                    segment = if (list) emptyList() else segment(),
                    channel = if (list) null else peeked?.channel,
                )
            }
            Phase.VIDEO -> if (photo || all) photoCard(site, folder) else {
                val v = video!!
                val info = v.info
                val ask = asks
                val pick = when {
                    audio -> VideoSiteInfo.pick(info, "audio")
                    ask -> info.options.getOrNull(picked ?: -1)
                    else -> VideoSiteInfo.pick(info, quality)
                }
                val lines = ArrayList<String>()
                val count = v.trimmed.optInt("playlist_count", 0)
                if (count > 1) lines += QuickShareText.postVideos(count)
                // The height line tells the truth: when the video has nothing at the asked height, it says so.
                val want = quality.removeSuffix("p").toIntOrNull()
                val tallest = info.options.filter { !it.audioOnly }.maxOfOrNull { it.height ?: 0 } ?: 0
                if (!audio && !ask && want != null && pick?.height != null && pick.height < want && pick.height == tallest) lines += QuickShareText.TALLEST
                // A picture this phone can't decode is said plainly: the row it got, or the taller ones the setting skipped.
                if (!audio && pick != null && !pick.audioOnly) {
                    val skipped = !ask && pick.height != null &&
                        info.options.any { !it.audioOnly && it.wontPlay && it.height != null && it.height > pick.height && (want == null || it.height <= want) }
                    if (pick.wontPlay) lines += QuickShareText.WONT_PLAY else if (skipped) lines += QuickShareText.TALLER_WONT_PLAY
                }
                lines += shareLines()
                val available = if (audio) hasAudio() else hasVideo()
                val low = if (available) selectedSpace() else null
                val tooBig = low?.tooBigForCard == true
                val main = if (tooBig) more else if (low != null) VButton(CardAction.FREE_UP_SPACE, QuickShareText.FREE_UP_SPACE) else downloadButton()
                val above: List<VButton> = if (tooBig) emptyList() else if (low != null) {
                    // Freeing space is the safe answer, so it gets the main place and Download anyway sits above it.
                    queueButton() + more + VButton(CardAction.DOWNLOAD_ANYWAY, addLabel(CardAction.DOWNLOAD_ANYWAY, QuickShareText.DOWNLOAD_ANYWAY), enabled = !leaving)
                } else {
                    changeButton() + queueButton() + more
                }
                val warning = when {
                    addFailed -> QuickShareText.COULD_NOT_ADD
                    !available && hasPhoto() -> if (audio) QuickShareText.PHOTO_HAS_NO_SOUND else QuickShareText.ONLY_PHOTOS
                    !available -> if (audio) QuickShareText.NO_AUDIO else QuickShareText.NO_SAVEABLE_VIDEO
                    tooBig -> QuickShareText.TOO_BIG_FOR_CARD
                    low != null -> QuickShareText.notEnoughSpace(VideoSiteInfo.bytes(low.shortfallBytes), low.othersPending)
                    else -> null
                }
                val selectionLine = when {
                    ask || !available -> null
                    audio && v.plan != null -> QuickShareText.youllGetLine(v.plan.line)
                    pick != null -> {
                        val sound = info.soundName
                        val height = pick.height
                        val kind = when {
                            pick.audioOnly -> if (audioPrefs.format == "mp3") QuickShareText.MP3_AUDIO else QuickShareText.M4A_AUDIO
                            height != null && sound != null -> text(R.string.maglev_share_video_height_and_sound, height, sound)
                            height != null -> text(R.string.maglev_share_video_height, height)
                            sound != null -> text(R.string.maglev_share_video_sound, sound)
                            else -> text(R.string.maglev_share_video_type)
                        }
                        val size = pick.estBytes?.let { bytes ->
                            val label = VideoSiteInfo.sizeLabel(bytes, !pick.extractAudio && pick.sizeExact)
                            if (pick.extractAudio) text(R.string.maglev_share_video_download_size, label) else label
                        }
                        QuickShareText.youllGet(kind, size, joined = pick.audio != null)
                    }
                    else -> null
                }
                VideoCardState(
                    site, if (audio) Icon.AUDIO else Icon.VIDEO, info.durationSec?.let { duration(it) }, info.title.ifEmpty { null } ?: peeked?.title ?: sharedTitle ?: titleFallback(info),
                    null, false, null,
                    selectionLine, lines,
                    if (ask) askIndexes().map { i -> VChip(chipLabel(info.options[i]), picked == i) } else emptyList(),
                    warning, folder, above, main,
                    if (playlistOf(url) != null) VButton(CardAction.GET_PLAYLIST, QuickShareText.GET_PLAYLIST) else null,
                    // One choice isn't a switch: a read with only pictures or only audio leaves it out.
                    if (hasSwitch()) segment() else emptyList(),
                    question = nextTimeQuestion(v),
                    // The channel line the peek showed stays once the read lands (the read's own name for it first), so
                    // the card doesn't jump. Other sites' cards are as before.
                    channel = info.uploader?.trim()?.ifEmpty { null } ?: peeked?.channel,
                )
            }
        }
    }

    /**
     * An error replaces the card: the reason, then its way out. A sign-in code shows the block of the spec's table
     * ([signInBlock]); every other code keeps its main and second step ([VideoErrorSteps]).
     */
    private fun errorCard(siteName: String): VideoCardState {
        val code = errCode
        val shown = QuickShareAdd.displayUrl(url).removePrefix("https://").removePrefix("http://")
        val block = signInBlock(code)
        val notice: Notice
        val main: VButton
        val other: VButton?
        if (block != null) {
            notice = Notice(block.icon, block.title, block.body, shown, error = true)
            main = block.main
            other = block.other
        } else {
            val (first, second) = VideoErrorSteps.of(code)
            val icon = when (code) {
                "SITE_PROTECTED", "SITE_UNAVAILABLE" -> Icon.LOCK
                else -> Icon.WARNING
            }
            val title = QuickShareText.errorTitle(code, errSource, post, song = !isPlaylistLink && VideoHosts.isMusic(app, url), page = VideoHosts.kind(app, url) == VideoHosts.Kind.PAGE)
            notice = Notice(icon, title, QuickShareText.errorBody(code, errSite, errSource, post = post), shown, error = true)
            main = stepButton(first)
            // Close is on the card anyway.
            other = second?.takeIf { it != ErrorStep.CLOSE }?.let { stepButton(it) }
        }
        // A post a site didn't show may simply be gone: Maglev's browser shows which.
        val browser = if (code == VideoSites.MAY_NEED_LOGIN) stepButton(ErrorStep.BROWSER) else null
        val compactSite = errSite?.takeIf { it.isNotBlank() }
        val compact = compactSite != null && QuickShareText.compactAccountActions(code, main.action.name, other?.action?.name, browser != null)
        val compactBody = QuickShareText.MAY_NEED_ACCOUNT_BODY +
            (compactSite?.takeIf { compact && errSnap?.known == true }?.let { "\n" + QuickShareText.signedInTo(it) } ?: "")
        val mayNeedBody = code == VideoSites.MAY_NEED_LOGIN && block?.privateBrowsing != true
        val shownNotice = if (mayNeedBody) Notice(notice.icon, notice.title, compactBody, notice.meta, notice.error) else notice
        return VideoCardState(
            siteName, Icon.VIDEO, null, null, null, false, shownNotice,
            null, emptyList(), emptyList(), null, null, listOfNotNull(browser, other), main,
            showAccountClose = code == VideoSites.MAY_NEED_LOGIN,
            compactAccountSite = if (compact) compactSite else null,
        )
    }

    /** [other] sits above [main]; the card adds Close by itself. */
    private class SignInBlock(
        val icon: Icon,
        val title: String,
        val body: String,
        val main: VButton,
        val other: VButton? = null,
        val privateBrowsing: Boolean = false,
    )

    /**
     * The sign-in block for [code] (spec: A video needs your account, and the code table), or null for a code that isn't one.
     * Same buttons and rules as the screens, with no switch. Without `GET_COOKIE_INFO` no Sign in button is shown anywhere.
     */
    private fun signInBlock(code: String?): SignInBlock? {
        val site = errSite?.trim()?.takeIf { it.isNotEmpty() }
        val close = VButton(CardAction.CLOSE, QuickShareText.CLOSE)
        val otherWays = VButton(CardAction.OTHER_WAYS, QuickShareText.OTHER_WAYS)
        return when (code) {
            VideoSites.NEEDS_LOGIN, SIGN_MISSING, VideoSites.MAY_NEED_LOGIN -> {
                if (code == SIGN_MISSING && errSource == "file") {
                    return SignInBlock(
                        Icon.LOCK, QuickShareText.errorTitle(code, errSource, post), QuickShareText.errorBody(code, site, errSource, post = post),
                        VButton(CardAction.OTHER_WAYS, QuickShareText.OPEN_COOKIES_FILE),
                    )
                }
                // A site that didn't say why it turned the read away is not claimed to have asked for an account.
                val asked = if (code == VideoSites.MAY_NEED_LOGIN) VideoSites.MAY_NEED_LOGIN else VideoSites.NEEDS_LOGIN
                val title = if (code == VideoSites.MAY_NEED_LOGIN) QuickShareText.errorTitle(code) else QuickShareText.NEEDS_TITLE_SHORT
                val snap = errSnap
                if (site == null || snap == null) {
                    // Nothing known about the site: the way on is Download options, which reads again and shows the block.
                    return SignInBlock(Icon.LOCK, title, QuickShareText.errorBody(asked, site, null, post = post), stepButton(ErrorStep.OPEN))
                }
                val body = QuickShareText.errorBody(asked, site, null, post = post)
                when {
                    // A phone without profiles with private browsing in use: signing in only lasts until you leave the browser.
                    snap.privateActive && !snap.fileCovers && snap.browserAvailable ->
                        SignInBlock(Icon.LOCK, QuickShareText.PRIVATE_SIGN_IN_TITLE, QuickShareText.PRIVATE_SIGN_IN_BODY,
                            VButton(CardAction.PRIVATE_SETTINGS, QuickShareText.OPEN_SETTINGS), privateBrowsing = true)
                    !snap.browserAvailable -> SignInBlock(
                        Icon.WARNING, title, body,
                        otherWays, if (snap.fileCovers && !snap.fileUnreadable) VButton(CardAction.TRY_ACCOUNT, QuickShareText.TRY_WITH_ACCOUNT) else null,
                    )
                    snap.known -> SignInBlock(
                        Icon.LOCK, title, body + "\n" + QuickShareText.signedInTo(site),
                        VButton(CardAction.TRY_ACCOUNT, QuickShareText.TRY_WITH_ACCOUNT),
                        VButton(CardAction.SIGN_IN, QuickShareText.ANOTHER_ACCOUNT),
                    )
                    else -> SignInBlock(
                        Icon.LOCK, title, body,
                        VButton(CardAction.SIGN_IN, QuickShareText.signInTo(site), caption = QuickShareText.SIGN_IN_CAPTION),
                        VButton(CardAction.TRY_ACCOUNT, QuickShareText.TRY_WITH_ACCOUNT),
                    )
                }
            }
            VideoSites.SIGN_IN_REFUSED -> SignInBlock(
                Icon.LOCK, QuickShareText.errorTitle(code, post = post), QuickShareText.errorBody(code, site, post = post),
                close, if (site != null && errBrowserOk) VButton(CardAction.SIGN_IN, QuickShareText.ANOTHER_ACCOUNT) else null,
            )
            // Signing in again won't help: Try again reads once more with the same account.
            VideoSites.BLOCKED_WITH_SIGN_IN -> SignInBlock(
                Icon.CLOCK, QuickShareText.errorTitle(code, post = post), QuickShareText.errorBody(code, site, post = post),
                close, VButton(CardAction.TRY_ACCOUNT, QuickShareText.TRY_AGAIN),
            )
            VideoSites.RATE_LIMITED -> SignInBlock(
                Icon.CLOCK, QuickShareText.errorTitle(code, post = post), QuickShareText.errorBody(code, site, post = post), close,
            )
            SIGN_PRIVATE -> SignInBlock(
                Icon.LOCK, QuickShareText.errorTitle(code, post = post), QuickShareText.errorBody(code, site, post = post),
                VButton(CardAction.PRIVATE_SETTINGS, QuickShareText.OPEN_SETTINGS),
            )
            SIGN_BROWSER_UNSUPPORTED -> SignInBlock(
                Icon.WARNING, QuickShareText.errorTitle(code, post = post), QuickShareText.errorBody(code, site, post = post), otherWays,
            )
            SIGN_FILE_UNREADABLE -> SignInBlock(
                Icon.LOCK, QuickShareText.errorTitle(code, post = post), QuickShareText.errorBody(code, site, post = post),
                VButton(CardAction.OTHER_WAYS, QuickShareText.OPEN_COOKIES_FILE),
            )
            SIGN_UNAVAILABLE -> SignInBlock(
                Icon.LOCK, QuickShareText.errorTitle(code, post = post), QuickShareText.errorBody(code, site, post = post),
                VButton(CardAction.TRY_AGAIN, QuickShareText.TRY_AGAIN),
            )
            else -> null
        }
    }

    private fun segment(): List<VChip> = kinds().map { k ->
        val beforeRead = media && phase != Phase.VIDEO
        VChip(when (k) { Kind.ALL -> QuickShareText.ALL; Kind.VIDEO -> if (beforeRead) QuickShareText.MEDIA else QuickShareText.VIDEO; Kind.AUDIO -> QuickShareText.AUDIO; Kind.PHOTO -> QuickShareText.PHOTO }, k == kind())
    }

    /** A title for a read with none: the first row's file name, or the first photo's. */
    private fun titleFallback(info: VideoSiteInfo.Info): String =
        (info.options.firstOrNull()?.let { VideoSiteInfo.fileName(info, it) } ?: info.photos.firstOrNull()?.let { VideoSiteInfo.photoFileName(info, it) } ?: "")
            .substringBeforeLast('.')

    /** A chooser for a set, or the dimensions of the single photo. */
    private fun photoCard(site: String, folder: String?): VideoCardState {
        val v = video!!
        val info = v.info
        val photos = info.photos
        val tiles = postTiles(info, all)
        val line = if (tiles.size == 1) QuickShareText.youllGetPhoto(photos[0].width, photos[0].height) else null
        val lines = when {
            all -> listOf(QuickShareText.allOneByOne(allQuality(quality)))
            photos.size > 1 -> listOf(QuickShareText.PHOTOS_ONE_BY_ONE)
            else -> emptyList()
        }
        return VideoCardState(
            site, if (all) Icon.VIDEO else Icon.IMAGE, null, info.title.ifEmpty { null } ?: sharedTitle ?: titleFallback(info),
            null, false, null, line, lines, emptyList(),
            if (addFailed) QuickShareText.COULD_NOT_ADD else null, folder,
            listOf(VButton(CardAction.MORE_OPTIONS, QuickShareText.MORE_OPTIONS, enabled = !leaving)), downloadButton(), null,
            if (hasSwitch()) segment() else emptyList(),
            question = nextTimeQuestion(v),
            post = if (tiles.size > 1) PostChoices(tiles, selection, place, !leaving, postPreviews) else null,
        )
    }

    /** The account switch, after a read that used your account for a site that isn't on the list (and that you never said No for). */
    private fun nextTimeQuestion(v: Result.Video): Question? = v.askSite?.let { askedSite ->
        Question(
            QuickShareText.useMyAccount(askedSite),
            if (askedSite == SignInSites.YOUTUBE) {
                text(R.string.maglev_share_account_youtube_note, QuickShareText.ACCOUNT_NOTE, QuickShareText.YT_RISK)
            } else QuickShareText.ACCOUNT_NOTE,
            on = accountOn, enabled = !leaving,
        )
    }

    private fun downloadButton(): VButton {
        val label = if (asks && !(phase == Phase.VIDEO && picked != null)) QuickShareText.PICK_QUALITY else QuickShareText.DOWNLOAD
        return VButton(CardAction.DOWNLOAD, addLabel(CardAction.DOWNLOAD, label), enabled = downloadEnabled())
    }

    private fun stepButton(s: ErrorStep): VButton = when (s) {
        ErrorStep.BROWSER -> VButton(CardAction.OPEN_BROWSER, QuickShareText.OPEN_IN_BROWSER)
        ErrorStep.RETRY -> VButton(CardAction.TRY_AGAIN, QuickShareText.TRY_AGAIN)
        ErrorStep.CLOSE -> VButton(CardAction.CLOSE, QuickShareText.CLOSE)
        ErrorStep.UPDATE -> VButton(CardAction.UPDATE, QuickShareText.UPDATE_NOW)
        ErrorStep.OPEN -> VButton(CardAction.OPEN_OPTIONS, QuickShareText.OPEN)
    }

    /** A listed site's own name; any other site is named from what the read found ("Snapchat"), else its host. */
    private fun siteName(): String {
        val list = VideoHosts.all(app)
        VideoHosts.siteOf(list, url)?.name?.let { return it }
        val t = video?.trimmed
        return VideoHosts.displayName(url, t?.optString("webpage_url"), t?.optString("extractor_key"))
    }

    private fun chipLabel(o: VideoSiteInfo.Option): String = VideoSiteInfo.line(o)

    // endregion

    companion object {
        private const val TAG = "MaglevVideoCard"
        const val STILL_MS = 8_000L
        const val SLOW_MS = 60_000L
        const val HARD_MS = 3 * 60_000L
        /** How long a read of an unlisted page, guessed from the server check, may take before the card gives up. */
        const val PAGE_MS = 20_000L
        /**
         * The most bytes one picture may have, 4.3 MB: the bare pixels of 1200 by 1200, the size the carousel asks X for.
         * A JPEG of that size has about a tenth of it, but a PNG stays a PNG on X and Reddit, and a photo in one can pass 2 MB.
         */
        private const val MAX_PICTURE = 1200 * 1200 * 3
        /** The page in the middle and both neighbours at their largest, 13 MB. A phone that gives an app under 104 MB keeps less. */
        private const val PREVIEW_BYTES = 3 * MAX_PICTURE
        /** The card's one big picture of a video or a single photo. */
        private val CARD_PICTURE = PreviewBox(768, 768, false)
        private const val PLAYLIST = "PLAYLIST"
        private const val SIGN_AUTO = VideoSites.SIGN_IN_AUTO
        private const val SIGN_ON = VideoSites.SIGN_IN_ON
        private const val SIGN_MISSING = "SIGN_IN_MISSING"
        private const val SIGN_PRIVATE = "SIGN_IN_PRIVATE"
        private const val SIGN_BROWSER_UNSUPPORTED = "SIGN_IN_BROWSER_UNSUPPORTED"
        private const val SIGN_FILE_UNREADABLE = "SIGN_IN_FILE_UNREADABLE"
        private const val SIGN_UNAVAILABLE = "SIGN_IN_UNAVAILABLE"
        /** Specific read and reader failures that keep their recovery guidance on a quiet page read. */
        private val PAGE_KEEPS = setOf(
            "SITE_NEEDS_LOGIN", "SITE_MAY_NEED_LOGIN", "SITE_PHOTOS_REFUSED", "SITE_PROTECTED", "VIDEO_SITES_OUTDATED", "SITE_STREAM_ONLY", "STREAM_LIVE", "SITE_UPCOMING",
            "NETWORK", "LAN_ADDRESS", VideoSites.READ_TIMEOUT, VideoSites.CANCELLED, VideoSites.BLOCKS_READER,
            VideoSites.READER_FAILED, VideoSites.RESTORE_PENDING,
            VideoSites.SIGN_IN_REFUSED, VideoSites.BLOCKED_WITH_SIGN_IN, VideoSites.RATE_LIMITED, SIGN_MISSING, SIGN_PRIVATE,
            SIGN_BROWSER_UNSUPPORTED, SIGN_FILE_UNREADABLE, SIGN_UNAVAILABLE,
        )

        /**
         * The account mode of the card's read, by the rule of `privateReadMode` in utils/signIn.ts: with private browsing open
         * ([held]) your account stays out, unless you tapped Try again with my account.
         */
        internal fun modeFor(mode: String, held: Boolean): String = if (held && mode != SIGN_ON) VideoSites.SIGN_IN_OFF else mode

        /** Other quiet failures use the page card with Browser. */
        internal fun codeShown(code: String, viaPage: Boolean): String =
            if (viaPage && code !in PAGE_KEEPS) VideoSites.NOT_SUPPORTED else code

        /** The quiet read learned nothing about the page: no video, or it never got through. A sign-in, a lock or a block does say something. */
        internal fun saysNothing(code: String): Boolean = code !in PAGE_KEEPS || code == "NETWORK" || code == "LAN_ADDRESS" || code == VideoSites.READ_TIMEOUT

        private val ACTION_PHASES = setOf(Phase.PAGE_LINK, Phase.READING, Phase.SLOW, Phase.VIDEO)

        /** Lets a read handed to the add screen go after 3 minutes if the screen never joined it. Outlives the card. */
        private val OPTIONS_TIMER = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "maglev-options-timer").apply { isDaemon = true } }

        /**
         * The format a tap on the switch asks for, kept over what the read finds. "Media", the left half before a post
         * or unknown page is read, asks for none: nobody knows yet that there is a video, and "video" would block a photo.
         */
        internal fun pickedByTap(tapped: Kind, read: Boolean, media: Boolean): Kind? =
            tapped.takeIf { it == Kind.AUDIO || (it == Kind.VIDEO && (read || !media)) }

        internal fun kindAfterRead(explicit: Kind?, current: Kind, available: List<Kind>): Kind = when {
            explicit != null -> explicit
            Kind.ALL in available -> Kind.ALL
            Kind.VIDEO !in available && Kind.AUDIO !in available && Kind.PHOTO in available -> Kind.PHOTO
            Kind.VIDEO !in available -> Kind.AUDIO
            Kind.AUDIO !in available -> Kind.VIDEO
            current == Kind.AUDIO -> Kind.AUDIO
            else -> Kind.VIDEO
        }

        /** `4:12`, `1:02:03`. */
        fun duration(sec: Double): String {
            val s = sec.toLong()
            val h = s / 3600
            val m = (s % 3600) / 60
            val r = s % 60
            return if (h > 0) String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, r) else String.format(java.util.Locale.US, "%d:%02d", m, r)
        }

        /**
         * The page link a photo is saved with: the post with its place (`img_index`) when the post has more than one photo
         * or the photo isn't the first item, else the post alone. Mirrors `photoPage` in utils/videoSites.ts.
         */
        fun photoPage(url: String, position: Int, count: Int): String =
            if (count > 1 || position > 1) VideoHosts.photoLink(url, position) else VideoHosts.postLink(url)

        private fun postTiles(info: VideoSiteInfo.Info, withVideos: Boolean): List<PostTile> {
            val photos = info.photos.map { PostTile(it.position, true, photoPreview(it.url, it.preview), it.identity, photoPreview(it.url, it.whole)) }
            val videos = if (withVideos) info.videoItems.map { PostTile(it.position, false, it.thumbnail, it.mediaId) } else emptyList()
            return (photos + videos).sortedBy { it.position }
        }

        /** A background job keeps every identifiable item and reports omissions separately. A card passes a snapshot taken on Download. */
        fun itemsSpec(
            info: VideoSiteInfo.Info, link: String, withVideos: Boolean, videoSetting: String,
            picked: List<PostTile> = postTiles(info, withVideos),
        ): Map<String, Any?> {
            val count = info.photos.size + if (withVideos) info.videoItems.size else 0
            val base = VideoSiteInfo.cleanTitle(info.title).ifEmpty { VideoSiteInfo.PHOTO_NAME }
            val entries = postEntries(picked, count, base, withVideos) { position, total -> photoPage(link, position, total) }
            return mapOf(
                "title" to info.title.ifEmpty { QuickShareText.PHOTO }, "pageUrl" to VideoHosts.postLink(link),
                "quality" to (if (withVideos) allQuality(videoSetting) else "photo"),
                "signIn" to VideoSites.SIGN_IN_AUTO, "entries" to entries,
            )
        }

        /** The queue quality All saves a post's videos at: the Video quality setting, "best" (up to 1080p) for a taller one or Ask each time. */
        fun allQuality(setting: String): String = if (setting in setOf("1080p", "720p", "480p", "360p")) setting else "best"

        /** The playlist id of a single video that's part of one (`watch?v=…&list=…`), never an automatic mix (`RD…`). */
        fun playlistOf(url: String): String? {
            val h = VideoHosts.hostOf(url) ?: return null
            if (h != "youtube.com" && !h.endsWith(".youtube.com")) return null
            if (VideoHosts.youTubeId(url) == null) return null
            val list = Regex("[?&]list=([^&#]+)").find(url)?.groupValues?.get(1) ?: return null
            return list.takeIf { it.isNotEmpty() && !it.startsWith("RD", ignoreCase = true) }
        }
    }
}
