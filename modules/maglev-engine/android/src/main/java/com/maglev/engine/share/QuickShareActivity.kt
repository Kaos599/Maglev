package com.maglev.engine.share

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Toast
import androidx.core.view.WindowCompat
import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.R
import com.maglev.engine.debrid.DebridService
import com.maglev.engine.permissions.PermissionHelper
import com.maglev.engine.storage.AllFilesAccess
import com.maglev.engine.quantity
import com.maglev.engine.storage.StorageManager
import com.maglev.engine.text
import com.maglev.engine.videosites.VideoHosts
import com.maglev.engine.videosites.VideoJobs
import com.maglev.engine.videosites.VideoNotices
import com.maglev.engine.videosites.VideoSiteInfo
import com.maglev.engine.videosites.ReaderSites
import java.util.concurrent.ExecutorService
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * The quick share card. A translucent activity that floats over the app the user
 * shared from. It receives magnet, .torrent, text and http(s) file links, shows what they are, and adds them to the
 * engine without opening Maglev's own window. "Open in Maglev" leaves the link in [ShareHandoff] and starts MainActivity
 * plainly. The same activity is the way in for Maglev's own notification and tile taps ([ShareHandoff.routeIntent]), so
 * that no page link is ever the start intent of the task.
 */
class QuickShareActivity : Activity() {
    private val ui = Handler(Looper.getMainLooper())
    // As many threads as it takes: inspect() can wait 10 s, and Download must not queue behind it.
    private val worker: ExecutorService = object : ThreadPoolExecutor(0, Int.MAX_VALUE, 60L, TimeUnit.SECONDS, SynchronousQueue()) {
        override fun execute(command: Runnable) = super.execute(Runnable {
            AllFilesAccess.catchingFileFailure({ ui.post { workFailed() } }) { command.run() }
        })
    }

    private lateinit var original: Intent
    private lateinit var cls: ShareClass
    private var card: QuickShareCard? = null
    /** The Quick card for a video link, when this share is one. Main thread only. */
    private var video: QuickVideoFlow? = null
    /** The bar of a share that started at once (Download right away), and the job it confirmed. Main thread only. */
    private var bar: QuickShareBar? = null
    private var barJob: String? = null
    private val closeBar = Runnable { finish() }

    /** A `.torrent` copied to a path the core can read (content:// shares), or the path of a file:// share. */
    @Volatile private var localTorrent: String? = null
    @Volatile private var info = QuickShareAdd.Info(null, null, null, null)
    @Volatile private var existing: QuickShareAdd.Existing? = null
    @Volatile private var lowSpace: QuickShareAdd.LowSpace? = null
    @Volatile private var loaded = false
    @Volatile private var engineFailed = false
    @Volatile private var adding = false
    /** The add in flight (or just done) was Add to queue, so its toast says so. */
    @Volatile private var addedQueued = false
    @Volatile private var addError = false
    private var checkLink = false
    @Volatile private var displayName: String? = null
    private var shape: String = ""
    /** True while the card asks the server what a link is ([askServer]). Main thread only. */
    private var checking = false
    /** Why the card could not place the link, once asking is over without a file or page answer. Null otherwise. Main thread only. */
    private var unsure: Unsure? = null
    /** A cloud share link the engine read and found no file behind (a folder, a private or deleted file). Main thread only. */
    private var shareProblem: QuickShareAdd.Answer.Share? = null
    /** Counts the asks, so "Try again" can tell a late answer of an earlier ask from the current one. Main thread only. */
    private var askId = 0
    /** True until the server answered the ask. It outlasts [checking] when the page is read beside a slow answer. Main thread only. */
    private var asking = false
    /** What the server said to the ask, null until it answers. Main thread only. */
    private var said: QuickShareAdd.Answer? = null
    /** A page read that ended without a video before the server answered, and how. It waits, because a file may still come. Main thread only. */
    private var ended: Pair<QuickVideoFlow, QuickShareAdd.PageRead>? = null
    /** When the ask of a site the reader knows is over at the latest ([SystemClock.elapsedRealtime]). Main thread only. */
    private var askEnds = 0L
    /**
     * After [ASK_MS] with no answer, the card stops waiting and says it couldn't check the link (not that it is a page). For
     * a site the reader knows it reads the page beside the check instead, and goes on listening for the answer.
     */
    private val giveUp = Runnable {
        if (checking) {
            val url = cls.source
            if (url != null && ended != null) {
                onServerAnswer(askId, url, QuickShareAdd.Answer.Unclear(QuickShareAdd.Answer.Failed))
                return@Runnable
            }
            checking = false
            if (url != null && ReaderSites.mayBePage(applicationContext, url)) {
                Log.i(TAG, "no answer in time from a site the reader knows, reading the page")
                startVideo(url, viaPage = true, fromPage = false)
                return@Runnable
            }
            asking = false
            unsure = Unsure.FAILED
            Log.i(TAG, "no answer in time, showing the couldn't check card")
            render()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        EngineHost.attach(applicationContext)
        original = intent ?: Intent()
        // Maglev's own notification and tile taps: no card, straight to the app through the one-shot store. The card is
        // exported, so only an allowlisted route is accepted; a rejected one just closes. Reading an extra unpacks the
        // whole extras bundle, and a caller can put a class we do not have in it, which throws. An uncaught throw here
        // would take the engine's process down with the card, so the read is guarded like every other one in this file.
        val route = try { original.getStringExtra(ShareHandoff.EXTRA_OPEN_ROUTE) } catch (e: Exception) { null }
        if (route != null) {
            if (ShareHandoff.allowedRoute(route)) launchApp(route) else rejectRoute()
            return
        }
        // Maglev's own route intents carry maglev:// data and no action. One whose route we could not read is rejected.
        // Only a maglev:// route may close the card without showing anything: whatever another app sends ends on a card,
        // an add or the app, at worst the "No link" card with Copy details, so a hand-off we misread still gets reported.
        if (original.action == null && original.data?.scheme.equals("maglev", ignoreCase = true)) {
            rejectRoute()
            return
        }
        // One card at a time: an older card (another task's instance) kills its read and closes.
        CurrentCard.claim(this)
        // Some browsers (Soul Browser, issue #309) send a download to the card by name with no action: the link as data and
        // a mime type. That is the VIEW it means, so treat it as one: the link is read from data, a file name extra applies,
        // and a BROWSABLE one still counts as coming from a web page. Copy details keeps the shape as it was sent.
        val shapeAsSent = if (original.action == null) handOffShape(original) else null
        if (original.action == null && original.data != null) original.action = Intent.ACTION_VIEW
        if (original.action == Intent.ACTION_SEND_MULTIPLE) {
            // Several torrent files: MainActivity queues them (utils/shareQueue.ts).
            openMaglev(null)
            return
        }
        readHandOff(shapeAsSent)
    }

    /**
     * Reads what was handed over, off the main thread: another app can send any amount of text, and all of it is searched
     * for links. Text with two or more different links, or a shared `text/plain` file with any, is not one card's work: it
     * is written to a file the app reads once, and the app opens its review list with it. Anything else gets the card.
     */
    private fun readHandOff(shapeAsSent: String?) {
        val i = original
        val app = applicationContext
        val key = when (i.action) {
            Intent.ACTION_SEND -> Intent.EXTRA_TEXT
            Intent.ACTION_PROCESS_TEXT -> Intent.EXTRA_PROCESS_TEXT
            else -> null
        }
        val text = try { key?.let { i.getCharSequenceExtra(it)?.toString() } } catch (e: Exception) { null }
        val stream = textStream(i)
        setContentView(View(this))
        worker.execute {
            val list = when {
                // The cap is in bytes, as for a shared file, and a cut ends at a space so no link is left half there.
                LinkShare.wantsReview(text) -> LinkShare.readCapped(text!!.byteInputStream()).takeIf { LinkShare.wantsReview(it) }
                // A file's one link would be lost to the card (it classifies the intent, not the text just read), so a file
                // with any link goes to the review list.
                stream != null -> try {
                    contentResolver.openInputStream(stream)?.use { LinkShare.readCapped(it) }?.takeIf { LinkFinder.countLinks(it) >= 1 }
                } catch (e: Exception) { null }
                else -> null
            }
            val id = list?.let { LinkShare.put(app, it) }
            val found = if (id == null) classifyHandOff() else null
            ui.post {
                if (isDestroyed || isFinishing) return@post
                if (found == null) launchApp("maglev://add-links?file=" + Uri.encode(id)) else showCard(shapeAsSent, found) // i18n-ok: internal route
            }
        }
    }

    /** What a hand-off is. [aliasLink] is the link of one that came through the browser alias ([viaAlias]). */
    private class HandOff(val cls: ShareClass, val viaAlias: Boolean, val aliasLink: String?)

    private fun classifyHandOff(): HandOff {
        // Opened through the browser alias (Open with on a plain web link). The component name is read from the activity and
        // from the intent, because a second link that reaches a card already on screen (onNewIntent, then recreate) may be
        // delivered to an instance that was started by the activity's own name. A caller can also name the alias on an
        // explicit intent, so this never earns trust: it only makes the card stricter, like a BROWSABLE VIEW.
        val viaAlias = original.action == Intent.ACTION_VIEW &&
            (componentName.className == OPEN_WEB_LINK || original.component?.className == OPEN_WEB_LINK)
        // The link of an alias hand-off is its data, and only that: an alias link is an address, not text to search. Some
        // apps leave raw spaces in it ("...; filename=App.apk"), and those are part of the address too.
        val aliasLink = if (viaAlias) original.dataString?.let { if (WEB_LINK.matches(it)) it else LinkText.fromApp(it) } else null
        val (texts, mime) = candidates(original)
        var found = if (aliasLink != null) ShareClassify.classifyWebLink(aliasLink, original.type, handOffName(original))
        else ShareClassify.classifyFirst(texts, mime)
        if (aliasLink == null && original.action == Intent.ACTION_VIEW) found = ShareClassify.withHandOffName(found, handOffName(original))
        return HandOff(found, viaAlias, aliasLink)
    }

    /** Shows the card for the hand-off, or adds it, or opens the app. */
    private fun showCard(shapeAsSent: String?, found: HandOff) {
        cls = found.cls
        val viaAlias = found.viaAlias
        val aliasLink = found.aliasLink
        if (cls.kind == ShareKind.NONE) {
            shape = shapeAsSent ?: handOffShape(original)
            Log.i(TAG, "No link in a hand-off:\n$shape")
        }
        // A web page can start a BROWSABLE VIEW, and so can any app through the alias, so those always show the card and
        // never earn the trusted mark below. An Open with from a chat app usually carries no BROWSABLE, so the alias counts too.
        val fromBrowser = viaAlias || (original.action == Intent.ACTION_VIEW && original.hasCategory(Intent.CATEGORY_BROWSABLE))
        // Without Android's access to all files Maglev asks for it first. The link waits in the store and opens in the app
        // once the access is there. One from a web page keeps its rules: it is filled in, and nothing is read before a tap.
        if (cls.kind != ShareKind.NONE && PermissionHelper.allFilesOff(applicationContext)) {
            when {
                aliasLink != null && cls.kind == ShareKind.WEB_PAGE -> launchApp("maglev://browser?url=" + Uri.encode(aliasLink)) // i18n-ok: internal route
                fromBrowser && (cls.kind == ShareKind.WEB_PAGE || cls.kind == ShareKind.FILE_LINK) ->
                    launchApp("maglev://add-download?url=" + Uri.encode(cls.source ?: "")) // i18n-ok: internal route
                else -> openMaglev(null)
            }
            return
        }
        // Video sites: one video's page on a known site (constants/videoHosts.json, shared with the app) gets the Quick
        // card at once, reading in the background. A channel or a feed on the same site doesn't match its path rule and
        // takes the server check below. A link from a web page is not read until you tap.
        if (cls.kind == ShareKind.WEB_PAGE && VideoHosts.videoPage(applicationContext, cls.source) != null) {
            val link = cls.source ?: ""
            // Download right away: one video starts with the saved defaults and a small bar, no card. A link from a web
            // page never starts a download without a tap, and a playlist, album or set always needs Choose videos.
            if (!fromBrowser && !VideoHosts.isPlaylist(applicationContext, link) && QuickSharePrefs.shareDownloads(applicationContext)) {
                shareDirect(link)
                return
            }
            startVideo(link, viaPage = false, fromPage = fromBrowser, viaAlias = aliasLink != null)
            return
        }
        // Any other link that came through the alias is a page: it opens in Maglev's browser with the rules of a tapped link
        // (the same route as Find videos), with no card and no request from here. A link that is really a file is caught by
        // the browser's own download handling.
        // A cloud share link (Drive, MediaFire, OneDrive) is the exception: the browser would only show the host's page, so
        // it takes the server check below, which asks the same host the browser would have opened.
        val aliasShare = aliasLink != null && QuickShareAdd.isCloudShareLink(aliasLink)
        if (aliasLink != null && cls.kind == ShareKind.WEB_PAGE && !aliasShare) {
            launchApp("maglev://browser?url=" + Uri.encode(aliasLink)) // i18n-ok: internal route
            return
        }
        // With a debrid service connected, a magnet is not read from peers before the user chose where it downloads: it goes
        // straight to the default service, or opens Add torrent where the choice is made. The card reads nothing.
        if (cls.kind == ShareKind.MAGNET) {
            val restricted = cls.source?.trim()?.substringAfter('?', "")?.split('&')?.any {
                it == "x.maglev.private=1" || it == "x.maglev.private=unknown" // i18n-ok: privacy query flags
            } == true
            if (restricted) {
                openMaglev(null)
                return
            }
            when (val route = ShareDebrid.routeFor(applicationContext, QuickSharePrefs.addWithoutAsking(applicationContext) && !fromBrowser)) {
                ShareDebrid.Route.Maglev -> {}
                ShareDebrid.Route.OpenAdd -> { openMaglev(null); return }
                is ShareDebrid.Route.Send -> { setContentView(View(this)); sendToService(route.service); return }
            }
        }
        val addable = cls.kind == ShareKind.MAGNET || cls.kind == ShareKind.TORRENT_FILE || cls.kind == ShareKind.FILE_LINK
        if (addable && !fromBrowser && QuickSharePrefs.addWithoutAsking(applicationContext)) {
            setContentView(View(this))
            addWithoutCard()
            return
        }
        // A link whose name doesn't say what it is (10Mb.dat, /get?id=5) may still be a file: ask its server before
        // calling it a page. A BROWSABLE VIEW can come from a web page, which must not make Maglev send requests, so a share
        // link there waits on the page card too (Find videos opens it on a tap). Open with on a share link asks (above),
        // unless the alias was reached by a BROWSABLE VIEW, which a web page can send.
        checking = cls.kind == ShareKind.WEB_PAGE &&
            (!fromBrowser || (aliasShare && !original.hasCategory(Intent.CATEGORY_BROWSABLE)))
        attachCard()
        render()
        if (addable) inspect() else if (checking) askServer()
    }

    private fun attachCard() {
        val c = QuickShareCard(this, QuickShareCard.palette(this, QuickSharePrefs.appearanceMode(applicationContext)), ::onAction, ::finish)
        card = c
        setContentView(c.view)
    }

    /** A shared text file: `text/plain` with a content:// stream. Never a file:// path, which another app could aim at Maglev's own files. */
    @Suppress("DEPRECATION")
    private fun textStream(i: Intent): Uri? {
        if (i.action != Intent.ACTION_SEND || i.type?.lowercase()?.startsWith("text/plain") != true) return null
        val uri = try {
            if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        } catch (e: Exception) { null }
        return uri?.takeIf { it.scheme.equals("content", ignoreCase = true) }
    }

    /**
     * A second share while this card is on top (`singleTop`): the new link replaces the card. The card is built again
     * for it, and this card's read is killed on the way ([onDestroy]); the configuration stays as it is.
     */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        recoveryInvalidated = true
        setIntent(intent)
        recreate()
    }

    /** A newer card took over ([CurrentCard]): this one's read is killed and it closes. */
    fun replaced() {
        recoveryInvalidated = true
        video?.kill()
        finish()
    }

    /** A tap outside the bar reaches the app behind (the window doesn't hold it) and closes the bar. It never undoes. */
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (bar != null && event.action == MotionEvent.ACTION_OUTSIDE) {
            finish()
            return true
        }
        return super.onTouchEvent(event)
    }

    override fun onDestroy() {
        recoveryInvalidated = true
        ui.removeCallbacks(closeBar)
        // The card's read dies with it: closing, Back, a tap outside and a second share all end here.
        video?.kill()
        CurrentCard.release(this)
        // Stop waiting for the server. The request itself can't be interrupted, so it ends on its own timeout and its
        // answer is dropped: a closed card never changes and never starts a download.
        checking = false
        asking = false
        ui.removeCallbacks(giveUp)
        worker.shutdown()
        super.onDestroy()
    }

    // region intent

    /**
     * Every place a hand-off can carry the link, in order (issue #162). Text extras are read as CharSequence: a browser
     * that sends styled text (a SpannableString) gets null from getStringExtra, and the link was lost. A shared file
     * no longer hides the URL text next to it: [ShareClassify.classifyFirst] keeps the first candidate with a link.
     */
    @Suppress("DEPRECATION")
    private fun candidates(i: Intent): Pair<List<String?>, String?> {
        val out = ArrayList<String?>()
        fun text(key: String) = try { i.getCharSequenceExtra(key)?.toString() } catch (e: Exception) { null }
        fun uri(key: String) = try {
            if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(key, Uri::class.java)?.toString() else i.getParcelableExtra<Uri>(key)?.toString()
        } catch (e: Exception) { null }
        fun plain(key: String) = try { i.extras?.get(key)?.toString() } catch (e: Exception) { null }
        when (i.action) {
            Intent.ACTION_SEND -> { out += uri(Intent.EXTRA_STREAM); out += text(Intent.EXTRA_TEXT) }
            // All of a VIEW's data is the link, raw spaces included.
            Intent.ACTION_VIEW -> out += i.dataString?.let { LinkText.fromApp(it) ?: it }
            // Text-selection menu: the selected text, read only. We never return replacement text, so the selection stays as it was.
            Intent.ACTION_PROCESS_TEXT -> return listOf(text(Intent.EXTRA_PROCESS_TEXT)) to null
            else -> return emptyList<String?>() to null
        }
        val clip = i.clipData
        if (clip != null) for (n in 0 until clip.itemCount) {
            val item = clip.getItemAt(n)
            out += item.uri?.toString()
            out += item.text?.toString()
        }
        out += text(Intent.EXTRA_TEXT)
        out += text(Intent.EXTRA_SUBJECT)
        out += uri(Intent.EXTRA_ORIGINATING_URI)
        for (k in LINK_EXTRAS) out += plain(k)
        return out to i.type
    }

    /** The hand-off's shape for "Copy details" and the log: names and value types only (ShareClassify.describeHandOff). */
    @Suppress("DEPRECATION")
    private fun handOffShape(i: Intent): String {
        val extras = try {
            i.extras?.keySet()?.sorted()?.map { k -> k to (i.extras?.get(k)?.javaClass?.simpleName ?: "null") } ?: emptyList()
        } catch (e: Exception) { emptyList() }
        val clip = i.clipData
        val items = if (clip == null) emptyList() else (0 until clip.itemCount).map { n ->
            val item = clip.getItemAt(n)
            listOfNotNull(item.uri?.scheme?.let { s -> "uri $s" }, item.text?.let { t -> "text ${t.javaClass.simpleName}" }, item.intent?.let { "intent" }) // i18n-ok: clip item types in the diagnostic report and log
                .joinToString(" + ").ifEmpty { "empty" }
        }
        return ShareClassify.describeHandOff(i.action, i.type, i.data?.scheme, extras, items)
    }

    /** The file name a browser sends with a download hand-off: ADM's extra first, then the generic one. */
    private fun handOffName(i: Intent): String? = try {
        i.getStringExtra("com.android.extra.filename") ?: i.getStringExtra("filename")
    } catch (e: Exception) {
        null // a caller can put any type under these keys
    }

    /** MainActivity with the original intent, or with [uri] when given. Then this card goes away. */
    private fun openMaglev(uri: Uri?) {
        val link = if (::cls.isInitialized) cls.source else null
        val isLocalUri = link != null && (link.startsWith("content://", true) || link.startsWith("file://", true))
        when {
            uri != null -> launchApp(uri.toString())
            // MainActivity does not read PROCESS_TEXT: hand it the link that was found in the selection.
            original.action == Intent.ACTION_PROCESS_TEXT && link != null -> launchApp(link)
            // Several torrent files, or one local file: copy each while this card still holds the read grant.
            original.action == Intent.ACTION_SEND_MULTIPLE -> keepLocalTorrents(streamUris(original), true)
            link != null && isLocalUri -> keepLocalTorrents(listOf(link), false)
            // Hand over the extracted link directly (e.g. from SpannableString, clipData, EXTRA_SUBJECT, LINK_EXTRAS,
            // or EXTRA_TEXT alongside a preview image EXTRA_STREAM) so MainActivity does not re-parse and lose it.
            link != null -> launchApp(link)
            else -> launchApp(null)
        }
    }

    private fun rejectRoute() {
        Log.w(TAG, "route rejected")
        finish()
    }

    /** The link waits in the one-shot store and the app starts with no data. Null starts the app with nothing waiting. */
    private fun launchApp(link: String?, trustedUrl: String? = null, grantRead: Boolean = false) {
        val launcher = packageManager.getLaunchIntentForPackage(packageName)
        val main = launcher?.component
        if (launcher == null || main == null) { finish(); return }
        // A link carried as the start intent would come back whenever Android rebuilt the task. Kept in the store, it is
        // read once and gone, so a later start from the launcher icon is never mistaken for this share.
        // An update must install without the access to all files too, so its page is the one that never waits in the store.
        if (link == UPDATES && PermissionHelper.allFilesOff(applicationContext)) {
            try {
                startActivity(Intent(launcher).setComponent(main).setAction(Intent.ACTION_VIEW).setData(Uri.parse(UPDATES + "?at=" + System.currentTimeMillis())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) // i18n-ok: internal route
            } catch (e: Exception) {
                // The notice stays, and Maglev's own page asks for the access.
            }
            finish()
            return
        }
        if (link != null && !ShareHandoff.put(applicationContext, link, trustedUrl)) {
            showHandoffFailure { launchApp(link, trustedUrl, grantRead) }
            return
        }
        val i = Intent(launcher)
        i.component = main
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        // A content address this card could read is passed on with its grant, so Maglev's main screen can read it too
        // (the grant the sender gave dies with this card, but a grant on the start intent lives as long as the screen).
        if (grantRead && link != null && link.startsWith("content://", ignoreCase = true)) {
            i.clipData = ClipData.newRawUri("", Uri.parse(link))
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivity(i)
        } catch (e: Exception) {
            // Nothing to show: the card still closes.
        }
        finish()
    }

    /**
     * Copies each local .torrent into the cache (off the main thread) and hands over the copies, because the read grant
     * of the original dies with this card. Several files travel as one packed maglev://share link. A file that cannot be
     * kept is skipped and a toast says how many were kept; if none can, the card says so and nothing opens.
     */
    private fun keepLocalTorrents(sources: List<String>, packed: Boolean) {
        val app = applicationContext
        worker.execute {
            val kept = sources.take(ShareHandoff.MAX_FILES).mapNotNull { ShareHandoff.keepLocalTorrent(app, it, original.type) }
            val unreadable = kept.isEmpty() && !packed && sources.size == 1 && !QuickShareAdd.canOpen(app, sources[0])
            ui.post {
                if (recoveryInvalidated || isFinishing || isDestroyed) return@post
                when {
                    unreadable -> {
                        tryRepick(false)
                    }
                    // One file that could not be copied (the sender's grant, or a path Maglev may not read): Add torrent opens on it
                    // and says so with a way to pick the file again, instead of the card closing on a toast.
                    kept.isEmpty() && !packed && sources.size == 1 -> launchApp(sources[0], grantRead = true)
                    kept.isEmpty() -> { toast(QuickShareText.COULD_NOT_ADD); finish() }
                    !packed && kept.size == 1 -> launchApp(kept[0])
                    else -> {
                        if (kept.size < sources.size) toast(QuickShareText.someKept(kept.size, sources.size))
                        launchApp("maglev://share?" + kept.joinToString("&") { "u=" + Uri.encode(it) }) // i18n-ok: internal route
                    }
                }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun streamUris(i: Intent): List<String> {
        val out = ArrayList<String>()
        try {
            val list: List<Uri>? = if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            list?.forEach { out += it.toString() }
        } catch (e: Exception) {
            // A sender can put any type under the key: fall through to the clip.
        }
        val clip = i.clipData
        if (out.isEmpty() && clip != null) for (n in 0 until clip.itemCount) clip.getItemAt(n).uri?.let { out += it.toString() }
        return out
    }

    // endregion

    // region state

    private fun host(url: String?): String? = url?.let {
        val h = Regex("^https?://([^/?#]+)", RegexOption.IGNORE_CASE).find(it)?.groupValues?.get(1)?.substringAfterLast('@') // i18n-ok: URL authority pattern
            ?: return@let null
        when {
            h.startsWith('[') -> h.indexOf(']').takeIf { i -> i > 0 }?.let { i -> h.substring(0, i + 1) } ?: h
            else -> h.substringBefore(':')
        }.takeIf { it.isNotEmpty() }
    }

    /**
     * The folder music is sorted into, or null while unknown or when Sort by type is off. The core call is not free and
     * blocks, so it runs on a worker and the card draws again when it answers. It is asked only once the core has
     * loaded: on a cold start the core isn't up yet, and an early null must not stick as "Sort by type is off".
     */
    private var musicFolder: String? = null
    private var musicFolderAsked = false

    private fun musicFolderName(): String? {
        if (!musicFolderAsked && NativeCore.loaded) {
            musicFolderAsked = true
            worker.execute {
                val name = EngineHost.typeFolderName("music")
                ui.post {
                    if (isDestroyed || name == null) return@post
                    musicFolder = name
                    render()
                }
            }
        }
        return musicFolder
    }

    private fun folderName(audio: Boolean = false): String {
        val t = StorageManager.activeTarget(applicationContext)
        val tree = t.treeUri
        val root = if (tree != null && t.mode != "default") {
            val last = Uri.parse(tree).lastPathSegment ?: ""
            last.substringAfter(':').ifEmpty { last }.ifEmpty { t.path }
        } else {
            t.path.trimEnd('/').split('/').filter { it.isNotEmpty() }.takeLast(2).joinToString("/")
        }
        // A song is sorted into its own folder under the root (a picked folder too), so the line names that, not the root.
        val music = if (audio) musicFolderName() else null
        return if (music != null) "$root/$music" else root
    }

    private fun render() {
        if (handoffRetry != null) {
            card?.render(stateNow())
            return
        }
        val v = video
        if (v != null) {
            card?.setPicture(v.picture)
            card?.renderVideo(v.state())
        } else {
            card?.render(stateNow())
        }
    }

    /**
     * Starts the Quick card for [url]: a known video host ([viaPage] false), or a page or 403 the server check answered
     * (the quiet read, of the shared link itself: the probe gives no final URL for those).
     */
    private fun startVideo(url: String, viaPage: Boolean, fromPage: Boolean, viaAlias: Boolean = false) {
        val app = applicationContext
        val host = object : QuickVideoFlow.Host {
            override fun render() = this@QuickShareActivity.render()
            override fun finishCard() = finish()
            override fun launch(link: String, trustedUrl: String?) = launchApp(link, trustedUrl)
            override fun toast(text: String) = this@QuickShareActivity.toast(text)
            override fun folderName(audio: Boolean): String = this@QuickShareActivity.folderName(audio)
            override fun gone(): Boolean = isDestroyed || isFinishing
            override fun readOver(says: Boolean): Boolean =
                pageReadOver(url, if (says) QuickShareAdd.PageRead.REFUSED else QuickShareAdd.PageRead.EMPTY)
            override fun knownFile(): QuickShareAdd.Info? = ((said as? QuickShareAdd.Answer.Unclear)?.instead as? QuickShareAdd.Answer.File)?.info
            override fun asking(): Boolean = this@QuickShareActivity.asking
        }
        val flow = QuickVideoFlow(app, ui, worker, host)
        video = flow
        if (card == null) {
            val c = QuickShareCard(this, QuickShareCard.palette(this, QuickSharePrefs.appearanceMode(app)), ::onAction, ::finish, flow::pickQuality, flow::pickType)
            card = c
            setContentView(c.view)
        } else {
            card?.onChip = flow::pickQuality
            card?.onSegment = flow::pickType
        }
        flow.share(url, sharedTitle(original), viaPage, fromPage, viaAlias)
    }

    /**
     * `YouShareDirect`: a share with Download right away on. Anything that needs a choice still gets the card: Ask each
     * time for video (with a line saying how to skip it), or notifications off (a failure after the bar would have
     * nowhere to show). Otherwise the job is written first and the bar shows only once it is on disk; a job that couldn't
     * be written opens the card with "Couldn't add that. Try again.", so the share is never lost quietly.
     */
    private fun shareDirect(url: String) {
        val app = applicationContext
        // A music site's song saves as audio, as its card opens on Audio.
        val audio = QuickSharePrefs.videoType(app) == "audio" || VideoHosts.isMusic(app, url)
        val quality = QuickSharePrefs.videoQuality(app)
        // Ask each time is a promise to ask, for pictures only: with Save as on Audio there is nothing to ask.
        if (!audio && quality == "ask") {
            startVideo(url, viaPage = false, fromPage = false)
            render()
            return
        }
        if (!VideoNotices.canPost(app)) {
            startVideo(url, viaPage = false, fromPage = false)
            video?.shareNote = QuickShareText.NEEDS_NOTIFICATIONS
            render()
            return
        }
        val site = VideoHosts.siteOf(VideoHosts.all(app), url)?.name ?: VideoHosts.hostOf(url)?.removePrefix("www.") ?: url
        val kind = VideoHosts.kind(app, url)
        val what = when {
            audio -> QuickShareText.audioBeforeRead(QuickSharePrefs.audio(app).format)
            kind == VideoHosts.Kind.POST || kind == VideoHosts.Kind.PAGE -> QuickShareText.videosAndPhotos(quality)
            else -> QuickShareText.upTo(quality)
        }
        val title = sharedTitle(original)?.trim()?.takeIf { it.isNotEmpty() && !it.startsWith("http", ignoreCase = true) }
        worker.execute {
            val out = VideoJobs.createDirect(app, url, title, if (audio) "audio" else quality)
            ui.post {
                if (isDestroyed || isFinishing) return@post
                when (out) {
                    is VideoJobs.Direct.Added -> showBar(
                        QuickShareText.ADDING_TO_MAGLEV,
                        if (out.serviceStarted) QuickShareText.barLine(site, what) else QuickShareText.BAR_STARTS_LATER,
                        out.id,
                    )
                    VideoJobs.Direct.Already -> showBar(QuickShareText.BAR_ALREADY, site, null)
                    VideoJobs.Direct.Failed -> {
                        startVideo(url, viaPage = false, fromPage = false)
                        video?.writeFailed()
                    }
                }
            }
        }
    }

    /**
     * Shrinks this activity to the bar: a window only as tall as the bar, at the bottom, that lets every tap outside it
     * through to the app behind (and closes on that tap). [job] is the job Undo takes back; null shows Open only.
     */
    private fun showBar(title: String, line: String?, job: String?) {
        val w = window
        w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        w.setGravity(Gravity.BOTTOM)
        w.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        w.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH)
        val b = QuickShareBar(this, QuickShareCard.palette(this, QuickSharePrefs.appearanceMode(applicationContext)))
        bar = b
        barJob = job
        val open = QuickShareBar.Action(QuickShareText.OPEN) { launchApp("maglev://from/notification") }
        val actions = if (job != null) listOf(QuickShareBar.Action(QuickShareText.UNDO) { undo() }, open) else listOf(open)
        b.show(title, line, actions)
        setContentView(b.view)
        ui.postDelayed(closeBar, QuickShareBar.showMs(this))
    }

    /** A post queue may still be removing transfers after the worker accepts Undo. */
    private fun undo() {
        val id = barJob ?: return
        barJob = null
        ui.removeCallbacks(closeBar)
        bar?.show(QuickShareText.BAR_UNDO_PENDING, null, emptyList())
        ui.postDelayed(closeBar, QuickShareBar.showMs(this))
        val app = applicationContext
        worker.execute {
            val result = try {
                VideoJobs.cancel(app, id)
            } catch (t: Exception) {
                Log.w(TAG, "share Undo failed: ${t.javaClass.simpleName}")
                mapOf("ok" to false)
            }
            ui.post {
                if (isFinishing || isDestroyed) return@post
                ui.removeCallbacks(closeBar)
                if (result["ok"] == true) {
                    val title = if (result["pending"] == true) QuickShareText.BAR_UNDO_PENDING else QuickShareText.BAR_CANCELLED
                    bar?.show(title, null, emptyList())
                    ui.postDelayed(closeBar, QuickShareBar.CANCELLED_MS)
                } else {
                    val rowRemoved = (result["details"] as? Map<*, *>)?.get("row_removed") == true
                    val retry = !rowRemoved && result["code"] !in setOf("STALE_TRANSFER", "NOT_FOUND", "INVALID_STATE")
                    if (retry) barJob = id
                    val open = QuickShareBar.Action(QuickShareText.OPEN) { launchApp("maglev://from/notification") }
                    val actions = if (retry) listOf(QuickShareBar.Action(QuickShareText.UNDO) { undo() }, open) else listOf(open)
                    bar?.show(QuickShareText.BAR_UNDO_FAILED, result["message"] as? String, actions)
                    ui.postDelayed(closeBar, QuickShareBar.showMs(this))
                }
            }
        }
    }

    /** The title the sending app put with the link (the YouTube app does), shown until the read brings the real one. */
    private fun sharedTitle(i: Intent): String? = try {
        (i.getCharSequenceExtra(Intent.EXTRA_TITLE) ?: i.getCharSequenceExtra(Intent.EXTRA_SUBJECT))?.toString()
    } catch (e: Exception) {
        null
    }

    private fun stateNow(): CardState {
        val open = CardButton(CardAction.OPEN_IN_MAGLEV, QuickShareText.OPEN_IN_MAGLEV)
        val close = CardButton(CardAction.CLOSE, QuickShareText.CLOSE)
        if (handoffRetry != null) return CardState(
            Glyph.WARNING, text(R.string.maglev_share_card_open_failed), null, null, text(R.string.maglev_share_card_open_retry),
            CardButton(CardAction.TRY_AGAIN, QuickShareText.TRY_AGAIN),
        )
        return when (cls.kind) {
            ShareKind.NONE -> CardState(
                Glyph.WARNING, QuickShareText.NO_LINK, null, null, null, close,
                CardButton(CardAction.COPY_DETAILS, QuickShareText.COPY_DETAILS),
            )
            ShareKind.WEB_PAGE -> {
                val u = unsure
                when {
                    checking -> CardState(Glyph.PAGE, QuickShareText.CHECKING, host(cls.source), null, null, close, busy = true)
                    // A Drive folder, a private OneDrive file: the engine's words and the button Add a link gives them, never
                    // "Couldn't check" or Find videos. Paste another link opens Add a link; a quota or a changed page can retry.
                    // The engine's sentence is too long for the one-line title: a short title, and the whole sentence in the
                    // warning slot, which wraps.
                    shareProblem != null -> CardState(
                        Glyph.WARNING, QuickShareText.shareTitle(shareProblem!!.code), host(cls.source), null, shareProblem!!.message,
                        if (shareProblem!!.final) CardButton(CardAction.PASTE_ANOTHER, QuickShareText.PASTE_ANOTHER)
                        else CardButton(CardAction.TRY_AGAIN, QuickShareText.TRY_AGAIN),
                    )
                    // Find videos opens the link in Maglev's browser, which also handles a link that turns out to be a file.
                    u != null -> CardState(
                        Glyph.WARNING, if (u == Unsure.BUSY) QuickShareText.SERVER_BUSY else QuickShareText.COULD_NOT_CHECK,
                        host(cls.source), null, null,
                        CardButton(CardAction.TRY_AGAIN, QuickShareText.TRY_AGAIN),
                        CardButton(CardAction.FIND_VIDEOS, QuickShareText.FIND_VIDEOS),
                    )
                    else -> CardState(
                        Glyph.PAGE, QuickShareText.WEB_PAGE, host(cls.source), null, null,
                        CardButton(CardAction.FIND_VIDEOS, QuickShareText.FIND_VIDEOS),
                    )
                }
            }
            else -> {
                val glyph = if (cls.kind == ShareKind.FILE_LINK) Glyph.FILE else Glyph.MAGNET
                val title = info.name ?: displayName ?: cls.name ?: when (cls.kind) {
                    ShareKind.MAGNET -> QuickShareText.MAGNET_NAME
                    ShareKind.TORRENT_FILE -> QuickShareText.TORRENT_NAME
                    else -> QuickShareAdd.displayUrl(cls.source ?: "").ifEmpty { QuickShareText.SIZE_UNKNOWN }
                }
                val source = when (cls.kind) {
                    ShareKind.MAGNET -> QuickShareText.MAGNET_NAME
                    ShareKind.TORRENT_FILE -> host(cls.source) ?: QuickShareText.TORRENT_NAME
                    else -> host(cls.source) ?: ""
                }
                val sizeText = when {
                    info.sizeBytes != null -> VideoSiteInfo.bytes(info.sizeBytes!!).let { size ->
                        val count = info.fileCount
                        if (count != null && count > 1) {
                            text(R.string.maglev_share_card_size_and_files, size, quantity(R.plurals.maglev_share_card_files, count, count))
                        } else size
                    }
                    !loaded -> QuickShareText.GETTING_DETAILS
                    else -> QuickShareText.SIZE_UNKNOWN
                }
                val detail = when {
                    sizeText.isEmpty() -> source
                    source.isEmpty() -> sizeText
                    else -> text(R.string.maglev_share_card_size_and_source, sizeText, source)
                }
                val e = existing
                val low = lowSpace
                when {
                    engineFailed -> CardState(Glyph.WARNING, title, detail, null, QuickShareText.ENGINE_FAILED, open)
                    info.localTorrentAddress -> CardState(
                        Glyph.WARNING, QuickShareText.TORRENT_NAME, source, null, QuickShareText.LOCAL_TORRENT,
                        CardButton(CardAction.PASTE_ANOTHER, QuickShareText.PASTE_ANOTHER),
                    )
                    cls.kind == ShareKind.FILE_LINK && !loaded -> CardState(glyph, title, QuickShareText.GETTING_DETAILS, null, null, close)
                    // Before the name and folder check: a refused link has neither, and only a fresh link helps.
                    info.expired && e == null -> CardState(
                        Glyph.WARNING, QuickShareText.LINK_EXPIRED, source, null, QuickShareText.LINK_EXPIRED_BODY,
                        CardButton(CardAction.PASTE_ANOTHER, QuickShareText.PASTE_ANOTHER),
                    )
                    cls.kind == ShareKind.FILE_LINK && (checkLink || info.plan == null) ->
                        CardState(glyph, title, text(R.string.maglev_share_card_review_file), null, null, open)
                    cls.kind == ShareKind.FILE_LINK && e != null -> CardState(
                        glyph, title, text(R.string.maglev_share_card_matching_transfer), null, null,
                        CardButton(CardAction.OPEN_IN_MAGLEV, text(R.string.maglev_share_card_review_choices)),
                    )
                    info.queueOnly -> CardState(
                        glyph, title, detail, folderName(), if (addError) QuickShareText.COULD_NOT_ADD else text(R.string.maglev_share_card_link_checked_on_start),
                        addButton(CardAction.ADD_TO_QUEUE, QuickShareText.ADD_TO_QUEUE, queued = true),
                    )
                    e != null -> CardState(glyph, title, text(R.string.maglev_share_card_already_in_progress, e.percent), null, null, open)
                    info.canRepair -> CardState(
                        glyph, title, QuickShareText.REPAIR_NOTE, null, if (addError) QuickShareText.COULD_NOT_ADD else null,
                        addButton(CardAction.RESTORE, QuickShareText.REPAIR, queued = false),
                    )
                    // Add to queue downloads nothing, so a full phone still allows it.
                    low != null -> {
                        val anyway = addButton(CardAction.DOWNLOAD_ANYWAY, QuickShareText.DOWNLOAD_ANYWAY, queued = false)
                        val free = CardButton(CardAction.FREE_UP_SPACE, QuickShareText.FREE_UP_SPACE)
                        CardState(
                            Glyph.WARNING, title, detail, folderName(),
                            if (low.tooBigForCard) QuickShareText.TOO_BIG_FOR_CARD else QuickShareText.notEnoughSpace(VideoSiteInfo.bytes(low.shortfallBytes), low.othersPending),
                            // Freeing space is the safe answer, so it gets the main place. It can't help a file the card's format refuses.
                            primary = if (low.tooBigForCard) anyway else free,
                            secondary = if (low.tooBigForCard) free else anyway,
                            queue = addButton(CardAction.ADD_TO_QUEUE, QuickShareText.ADD_TO_QUEUE, queued = true),
                        )
                    }
                    else -> CardState(
                        glyph, title, detail, folderName(), if (addError) QuickShareText.COULD_NOT_ADD else null,
                        addButton(CardAction.DOWNLOAD, QuickShareText.DOWNLOAD, queued = false),
                        open,
                        queue = addButton(CardAction.ADD_TO_QUEUE, QuickShareText.ADD_TO_QUEUE, queued = true),
                    )
                }
            }
        }
    }

    /** Download or Add to queue ([queued]). While an add runs both are off, and the one that was tapped says "Adding…". */
    private fun addButton(action: CardAction, label: String, queued: Boolean) =
        CardButton(action, if (adding && addedQueued == queued) QuickShareText.ADDING else label,
            !adding && (cls.kind != ShareKind.TORRENT_FILE || info.allowsTorrentAction(loaded, action == CardAction.RESTORE, queued)))

    // endregion

    // region work

    /** Reads what the source is: starts the engine, asks the core, checks for a duplicate and for space. Updates the card when done. */
    private fun inspect() {
        val app = applicationContext
        worker.execute {
            if (cls.kind == ShareKind.TORRENT_FILE && cls.source?.let { it.startsWith("content://", true) || it.startsWith("file://", true) } == true) {
                localTorrent = QuickShareAdd.localize(app, cls.source!!)
                if (cls.name == null && cls.source!!.startsWith("content://", true)) displayName = QuickShareAdd.displayName(app, cls.source!!)
                ui.post { render() }
            }
            if (!QuickShareAdd.startEngine(app)) {
                engineFailed = true
                loaded = true
                ui.post { render() }
                return@execute
            }
            settle(cls, QuickShareAdd.inspect(cls, localTorrent))
            ui.post { render() }
        }
    }

    /** What the card knows once the source is read, plus the duplicate and space checks. Worker thread. */
    private fun settle(c: ShareClass, got: QuickShareAdd.Info) {
        val (checked, match) = if (c.kind == ShareKind.FILE_LINK) QuickShareAdd.checkedFile(c, got)
            else got to QuickShareAdd.findExisting(c, got)
        info = checked
        existing = match
        lowSpace = if (existing == null && !checked.canRepair) checked.sizeBytes?.let { QuickShareAdd.lowSpace(it, checked.largestFile) } else null
        loaded = true
    }

    /**
     * Asks the server what the link is, with the request Add a link makes, and waits at most [ASK_MS] for engine start
     * and answer together. A file answer turns the card into the file card, with the name and size the server gave. Only
     * a page answer (HTML) gives the page card. A busy server, any other failure or no answer in time gives the
     * "couldn't check" card, which can ask again ([retryAsk]). The check of a site the reader knows goes on beside the page
     * read, for [KNOWN_ASK_MS] in all: a file it still names comes before anything but a video. Download is offered, not
     * started, unless "Add without asking" is on: then a file answer adds the link at once, like a link whose name already
     * says it is a file.
     */
    private fun askServer() {
        val url = cls.source
        if (url == null) { checking = false; asking = false; unsure = Unsure.FAILED; render(); return }
        val app = applicationContext
        val id = ++askId
        asking = true
        said = null
        ended = null
        val began = SystemClock.elapsedRealtime()
        askEnds = began + KNOWN_ASK_MS
        ui.removeCallbacks(giveUp)
        ui.postDelayed(giveUp, ASK_MS)
        worker.execute {
            val may = ReaderSites.mayBePage(app, url)
            val deadline = began + if (may) KNOWN_ASK_MS else ASK_MS
            val answer = if (QuickShareAdd.startEngine(app)) {
                QuickShareAdd.askServer(url, deadline - SystemClock.elapsedRealtime(), may)
            } else {
                QuickShareAdd.noAnswer(may)
            }
            ui.post { onServerAnswer(id, url, answer) }
        }
    }

    /** "Try again": a new ask with a fresh [ASK_MS]. The earlier ask's answer, if it still comes, is ignored by its id. */
    private fun retryAsk() {
        if (checking || (unsure == null && shareProblem == null)) return
        unsure = null
        shareProblem = null
        checking = true
        render()
        askServer()
    }

    /**
     * Main thread. Ignored once the card closed, stopped waiting, or asked again. An answer that comes while the page is read,
     * or after that read ended without a video, is weighed against it ([QuickShareAdd.shownOf]). A video found first, and a
     * Download already tapped, stay as they are.
     */
    private fun onServerAnswer(id: Int, url: String, answer: QuickShareAdd.Answer) {
        if (id != askId || !asking || isDestroyed) return
        asking = false
        checking = false
        said = answer
        ui.removeCallbacks(giveUp)
        val flow = video
        val over = ended
        ended = null
        when {
            over != null -> if (QuickShareAdd.shownOf(answer, over.second) == QuickShareAdd.Shown.SERVER) {
                place(url, afterRead(answer))
            } else {
                video = over.first
                render()
            }
            flow == null -> place(url, answer)
            flow.guessing && QuickShareAdd.shownOf(answer, QuickShareAdd.PageRead.RUNNING) == QuickShareAdd.Shown.SERVER -> {
                Log.i(TAG, "the server answered while the page was read, and that is what counts")
                flow.kill()
                video = null
                place(url, answer)
            }
        }
    }

    /** What stands of [answer] once the page was read. */
    private fun afterRead(answer: QuickShareAdd.Answer): QuickShareAdd.Answer = (answer as? QuickShareAdd.Answer.Unclear)?.instead ?: answer

    /** The quiet read of [url] ended without a video. True when the card shows what the server said instead, or waits for it. */
    private fun pageReadOver(url: String, read: QuickShareAdd.PageRead): Boolean {
        val flow = video
        // Nothing asked the server about this link, so there is only the read.
        if (flow == null || (said == null && !asking)) return false
        return when (QuickShareAdd.shownOf(said, read)) {
            QuickShareAdd.Shown.READ -> false
            QuickShareAdd.Shown.SERVER -> {
                video = null
                said?.let { place(url, afterRead(it)) }
                true
            }
            QuickShareAdd.Shown.WAIT -> {
                ended = flow to read
                video = null
                checking = true
                // The engine ends the ask itself; this is for one that never got that far.
                ui.postDelayed(giveUp, (askEnds - SystemClock.elapsedRealtime()).coerceAtLeast(0L) + 1_000L)
                render()
                true
            }
        }
    }

    /** Puts what the server said on the card. Main thread. */
    private fun place(url: String, answer: QuickShareAdd.Answer) {
        when (answer) {
            is QuickShareAdd.Answer.File -> {
                Log.i(TAG, "the server says the link is a file")
                val c = ShareClass(ShareKind.FILE_LINK, url, answer.info.name, null)
                cls = c
                info = answer.info
                // Add without asking promises that file links start at once. A name like 10Mb.dat only turns out to be a
                // file here, so the setting has to apply to this answer too. Only a share gets here (a link a web page
                // opened never asks the server), and the add carries no cookies, like any add without a card.
                if (QuickSharePrefs.addWithoutAsking(applicationContext)) {
                    adding = true
                    render()
                    addWithoutCard()
                    return
                }
                worker.execute {
                    settle(c, answer.info)
                    ui.post { if (!isDestroyed) render() }
                }
            }
            is QuickShareAdd.Answer.Unclear -> {
                Log.i(TAG, "a site the reader knows gave no clear answer, reading the page")
                startVideo(url, viaPage = true, fromPage = false)
                return
            }
            is QuickShareAdd.Answer.Share -> { Log.i(TAG, "the share link has no file: ${answer.code}"); shareProblem = answer }
            // A page's address carries no signature and end date, so this was a file: the file card says the link ran out.
            QuickShareAdd.Answer.Expired -> {
                Log.i(TAG, "the server refused a link that has expired")
                cls = ShareClass(ShareKind.FILE_LINK, url, null, null)
                info = QuickShareAdd.Info(null, null, null, null, expired = true)
                loaded = true
            }
            // A page, or a 403 on a link with no file extension, gets a quiet read of the shared link. A cloud share link
            // is a file link the read for video can't help (and the engine reads it to a SHARE_* code), so an odd answer
            // there is "couldn't check" instead.
            QuickShareAdd.Answer.Page, QuickShareAdd.Answer.Forbidden -> {
                if (QuickShareAdd.isCloudShareLink(url)) {
                    Log.i(TAG, "a share link answered with a page or a 403")
                    unsure = Unsure.FAILED
                } else {
                    Log.i(TAG, if (answer == QuickShareAdd.Answer.Page) "the server says the link is a page" else "the server refused the check (403)")
                    startVideo(url, viaPage = true, fromPage = false)
                    return
                }
            }
            QuickShareAdd.Answer.Busy -> { Log.i(TAG, "the server is busy"); unsure = Unsure.BUSY }
            QuickShareAdd.Answer.Failed -> { Log.i(TAG, "the server could not be asked"); unsure = Unsure.FAILED }
        }
        render()
    }

    private fun onAction(a: CardAction) {
        if (handoffRetry != null) {
            if (a == CardAction.TRY_AGAIN) handoffRetry?.invoke()
            else if (a == CardAction.CLOSE) finish()
            return
        }
        val v = video
        if (v != null) {
            when (a) {
                CardAction.CLOSE -> finish()
                CardAction.DOWNLOAD -> v.download()
                CardAction.ADD_TO_QUEUE -> v.download(queued = true)
                CardAction.DOWNLOAD_ANYWAY -> v.download(anyway = true)
                CardAction.MORE_OPTIONS -> v.moreOptions()
                CardAction.TRY_AGAIN, CardAction.READ_VIDEO -> v.tryAgain()
                CardAction.OPEN_BROWSER, CardAction.FIND_VIDEOS -> v.openBrowser()
                CardAction.CHOOSE_VIDEOS -> v.chooseVideos()
                CardAction.GET_PLAYLIST -> v.getPlaylist()
                CardAction.UPDATE -> v.update()
                CardAction.SIGN_IN -> v.signIn()
                CardAction.TRY_ACCOUNT -> v.tryWithAccount()
                CardAction.OPEN_OPTIONS -> v.openOptions()
                CardAction.OTHER_WAYS -> v.otherWays()
                CardAction.PRIVATE_SETTINGS -> v.privateSettings()
                CardAction.ASK_YES -> v.answerNextTime(true)
                CardAction.ASK_NO -> v.answerNextTime(false)
                CardAction.CHANGE_SETTINGS -> v.changeSettings()
                CardAction.FREE_UP_SPACE -> openMaglev(Uri.parse("maglev://free-space"))
                CardAction.OPEN_IN_MAGLEV, CardAction.COPY_DETAILS, CardAction.PASTE_ANOTHER, CardAction.RESTORE -> Unit
            }
            return
        }
        when (a) {
            CardAction.CLOSE -> finish()
            CardAction.OPEN_IN_MAGLEV -> openMaglev(null)
            CardAction.FREE_UP_SPACE -> openMaglev(Uri.parse("maglev://free-space"))
            CardAction.TRY_AGAIN -> retryAsk()
            CardAction.PASTE_ANOTHER -> openMaglev(Uri.parse(
                if (info.localTorrentAddress) "maglev://add-torrent" else "maglev://add-download",
            ))
            CardAction.FIND_VIDEOS -> openMaglev(Uri.parse("maglev://browser?url=" + Uri.encode(cls.source ?: ""))) // i18n-ok: internal route
            CardAction.DOWNLOAD, CardAction.DOWNLOAD_ANYWAY -> download()
            CardAction.ADD_TO_QUEUE -> download(queued = true)
            CardAction.RESTORE -> download(restore = true)
            CardAction.COPY_DETAILS -> copyDetails()
            CardAction.MORE_OPTIONS, CardAction.OPEN_BROWSER, CardAction.CHOOSE_VIDEOS, CardAction.GET_PLAYLIST,
            CardAction.READ_VIDEO, CardAction.UPDATE, CardAction.SIGN_IN, CardAction.TRY_ACCOUNT, CardAction.OPEN_OPTIONS,
            CardAction.OTHER_WAYS, CardAction.PRIVATE_SETTINGS, CardAction.ASK_YES, CardAction.ASK_NO, CardAction.CHANGE_SETTINGS -> Unit
        }
    }

    /** Copies the hand-off's shape (no values) so a bug report can say how the other app sent it (issue #162). */
    private fun copyDetails() {
        try {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText(text(R.string.maglev_share_card_details_clipboard_label), shape))
            Toast.makeText(this, QuickShareText.DETAILS_COPIED, Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            // Nothing else to do: the card stays.
        }
    }

    /** Add to queue ([queued]) adds the same source paused: nothing downloads until it is started on Transfers. */
    private fun download(queued: Boolean = false, restore: Boolean = false) {
        if (adding) return
        if (cls.kind == ShareKind.TORRENT_FILE && !info.allowsTorrentAction(loaded, restore, queued)) return
        val repairHash = if (restore) info.infoHash ?: return else null
        val restorePauseEpoch = if (repairHash != null) EngineHost.pauseAllsSoFar() else null
        adding = true
        addedQueued = queued
        addError = false
        render()
        val app = applicationContext
        worker.execute {
            // A magnet still being read must stop first, or the add would wait for it.
            cls.infoHash?.let { if (!loaded) EngineHost.cancelResolve(it) }
            if (cls.kind == ShareKind.TORRENT_FILE && localTorrent == null && cls.source?.startsWith("content://", true) == true) {
                localTorrent = QuickShareAdd.localize(app, cls.source!!)
            }
            // Only the user's own tap on Download attaches the browser's sign-in; a share alone never does.
            val out = QuickShareAdd.add(
                app, cls, localTorrent, signedIn = true, paused = queued, knownInfo = info,
                repairHash = repairHash, restorePauseEpoch = restorePauseEpoch,
            )
            ui.post { finishAdd(out) }
        }
    }

    /** Try the automatic add first. A blocked file still needs a tap to queue it. */
    private fun addWithoutCard() {
        val app = applicationContext
        worker.execute {
            if (cls.kind == ShareKind.TORRENT_FILE && cls.source?.let { it.startsWith("content://", true) || it.startsWith("file://", true) } == true) {
                localTorrent = QuickShareAdd.localize(app, cls.source!!)
            }
            val out = QuickShareAdd.add(app, cls, localTorrent, knownInfo = info)
            // Reuse the offline name. Repeating inspection could contact the server if the hold just cleared.
            val blocked = out.blockedFile
            if (blocked != null) settle(cls, blocked)
            ui.post {
                if (blocked == null) {
                    finishAdd(out)
                } else {
                    if (isDestroyed || isFinishing) return@post
                    adding = false
                    if (card == null) attachCard()
                    render()
                }
            }
        }
    }

    /** No card: send the magnet to the service now, say so with a Toast, close. A failure opens Add torrent instead. */
    private fun sendToService(service: DebridService) {
        // A share that closes must say something: with no link to send, the toast says it couldn't be added.
        val source = cls.source ?: run { toast(QuickShareText.COULD_NOT_ADD); finish(); return }
        val app = applicationContext
        worker.execute {
            val out = ShareDebrid.send(app, source, service)
            ui.post {
                when {
                    out.ok -> { toast(ShareDebrid.sendingText(service)); finish() }
                    out.duplicate -> { toast(QuickShareText.ALREADY_IN); finish() }
                    // The service said no (signed out, plan, network): Add torrent explains it and offers Download directly.
                    else -> openMaglev(null)
                }
            }
        }
    }

    private var recoveryInvalidated = false
    private var handoffRetry: (() -> Unit)? = null

    private fun showHandoffFailure(retry: () -> Unit) {
        handoffRetry = retry
        if (card == null) {
            val c = QuickShareCard(this, QuickShareCard.palette(this, QuickSharePrefs.appearanceMode(applicationContext)), ::onAction, ::finish)
            card = c
            setContentView(c.view)
        }
        render()
    }

    private fun tryRepick(queued: Boolean) {
        if (recoveryInvalidated || isFinishing || isDestroyed) return
        if (ShareHandoff.putTorrentRepick(applicationContext, queued)) launchApp(null)
        else showHandoffFailure { tryRepick(queued) }
    }

    private fun finishAdd(out: QuickShareAdd.Outcome) {
        if (recoveryInvalidated || isFinishing || isDestroyed) return
        adding = false
        when {
            out.code == "LAN_ADDRESS" && cls.kind == ShareKind.TORRENT_FILE -> {
                if (card == null) attachCard()
                info = info.copy(localTorrentAddress = true)
                render()
            }
            out.code == "FILE_UNREADABLE" -> {
                tryRepick(addedQueued)
            }
            out.repaired -> { toast(QuickShareText.REPAIRED); finish() }
            out.ok -> {
                toast(if (addedQueued) QuickShareText.ADDED_TO_QUEUE else if (out.serviceBlocked) QuickShareText.ADDED_SERVICE_LATER else QuickShareText.ADDED)
                finish()
            }
            out.code == "CHECK_LINK" || (out.duplicate && cls.kind == ShareKind.FILE_LINK) -> {
                if (isDestroyed || isFinishing) return
                if (card == null) attachCard()
                loaded = true
                existing = if (out.duplicate) QuickShareAdd.Existing(0) else null
                checkLink = !out.duplicate
                if (out.expired) info = QuickShareAdd.Info(null, null, null, null, expired = true)
                render()
            }
            out.duplicate -> {
                if (card == null) { toast(QuickShareText.ALREADY_IN); finish(); return }
                // The card may have closed while the add ran; the worker is shut down then, and execute would throw.
                if (isDestroyed) return
                existing = QuickShareAdd.Existing(0)
                render()
                worker.execute {
                    val e = QuickShareAdd.findExisting(cls, info)
                    if (e != null) { existing = e; ui.post { render() } }
                }
            }
            out.code == "ENGINE_UNAVAILABLE" -> {
                if (card == null) { toast(QuickShareText.ENGINE_FAILED); finish(); return }
                engineFailed = true
                render()
            }
            else -> {
                if (card == null) { toast(QuickShareText.COULD_NOT_ADD); finish(); return }
                addError = true
                render()
            }
        }
    }

    /** A file call failed under the card's work. The card would wait for an answer that never comes, so it says so and closes. */
    private fun workFailed() {
        // The bar shows only what is already saved.
        if (recoveryInvalidated || isFinishing || isDestroyed || bar != null) return
        toast(QuickShareText.COULD_NOT_ADD)
        finish()
    }

    private fun toast(text: String) {
        Toast.makeText(applicationContext, text, Toast.LENGTH_SHORT).show()
    }

    // endregion

    /** The one card on screen, process-wide. A share from another app can make a new instance in another task. Main thread. */
    private object CurrentCard {
        private var ref: java.lang.ref.WeakReference<QuickShareActivity>? = null

        fun claim(a: QuickShareActivity) {
            val old = ref?.get()
            ref = java.lang.ref.WeakReference(a)
            if (old != null && old !== a && !old.isFinishing) old.replaced()
        }

        fun release(a: QuickShareActivity) {
            if (ref?.get() === a) ref = null
        }
    }

    /** Why a link could not be placed: the server said it is busy (429, 503), or it could not be asked or did not answer. */
    private enum class Unsure { BUSY, FAILED }

    private companion object {
        const val TAG = "MaglevShare"
        const val UPDATES = "maglev://settings/updates"

        /** The manifest alias that makes Maglev a browser (plugins/withShareIntents.js), fully qualified like the app icon aliases. */
        const val OPEN_WEB_LINK = "com.maglev.OpenWebLink"

        /** An http(s) address and nothing else, the only data the alias filter lets in. */
        val WEB_LINK = Regex("^https?://\\S+$", RegexOption.IGNORE_CASE) // i18n-ok: URL validation pattern

        /** How long the card asks a server what a link is before it gives up and says it could not check. */
        const val ASK_MS = 5_000L
        /** The whole time of that wait on a site the reader knows. The page is read beside it after [ASK_MS], as on Add a link. */
        const val KNOWN_ASK_MS = 15_000L

        /** Extras download managers (1DM, ADM) and some browsers use for the link (issue #162). Read only as text. */
        val LINK_EXTRAS = listOf("url", "link", "uri", "android.intent.extra.URL", "com.android.browser.application_id_url")
    }
}
