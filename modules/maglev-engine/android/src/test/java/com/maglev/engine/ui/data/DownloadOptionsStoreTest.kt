package com.maglev.engine.ui.data

import com.maglev.engine.ui.screens.download.options.AddAnswer
import com.maglev.engine.ui.screens.download.options.Admission
import com.maglev.engine.ui.screens.download.options.DownloadInfo
import com.maglev.engine.ui.screens.download.options.DownloadLinkParams
import com.maglev.engine.ui.screens.download.options.DownloadMode
import com.maglev.engine.ui.screens.download.options.DownloadOption
import com.maglev.engine.ui.screens.download.options.DownloadPhase
import com.maglev.engine.ui.screens.download.options.DownloadQueueRequest
import com.maglev.engine.ui.screens.download.options.ReadAnswer
import com.maglev.engine.ui.screens.download.options.SaveChoice
import com.maglev.engine.ui.screens.download.options.SignInMode
import com.maglev.engine.ui.screens.download.options.SignInUse
import com.maglev.engine.videosites.VideoSiteInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The store's order of calls: one read at a time, the add after a fresh answer, and the item queue. */
class DownloadOptionsStoreTest {
    private fun part(url: String = "https://cdn.example/v") = VideoSiteInfo.Part(url, emptyMap(), null)

    private fun option(height: Int?, audioOnly: Boolean = false): DownloadOption {
        val row = VideoSiteInfo.Option("f-$height", height, audioOnly, false, "mp4", 100_000_000, part(), null, true, null)
        return DownloadOption(row, VideoSiteInfo.line(row))
    }

    private fun info(photos: Int = 0, videoItems: Int = 0): DownloadInfo {
        val base =
            VideoSiteInfo.Info(
                title = "A video",
                id = "abc123",
                site = "YouTube",
                thumbnail = null,
                durationSec = 212.0,
                options = listOf(option(1080).row, option(null, audioOnly = true).row),
                photos = (1..photos).map { VideoSiteInfo.Photo("https://x/p$it.jpg", 1080, 1920, "jpg", it, "https://x/p$it-s.jpg") },
                videoItems = (1..videoItems).map { VideoSiteInfo.PostVideo(it, null, 12.0) },
            )
        return DownloadInfo(base, listOf(option(1080), option(null, audioOnly = true)), siteName = "YouTube")
    }

    private class FakeHost : DownloadOptionsHost {
        val reads = ArrayList<DownloadReadRequest>()
        val adds = ArrayList<DownloadAddRequest>()
        val queues = ArrayList<DownloadQueueRequest>()
        val notices = ArrayList<String>()
        val cancelled = ArrayList<String>()
        var nextRead: ReadAnswer = ReadAnswer(ok = false, code = "SITE_FAILED")
        var nextAdd: AddAnswer = AddAnswer(ok = true, id = "d1")
        var nextQueue: AddAnswer = AddAnswer(ok = true, id = "q1")
        var trusted = true
        var signedIn = true
        var restarted = true
        var closed = 0
        var meteredNow = false
        var lastSubtitles: List<String>? = null
        var lastAccount: SignInMode? = null

        override suspend fun read(request: DownloadReadRequest): ReadAnswer {
            reads += request
            return nextRead
        }

        override fun cancelRead(readId: String) {
            cancelled += readId
        }

        override suspend fun add(request: DownloadAddRequest): AddAnswer {
            adds += request
            return nextAdd
        }

        override suspend fun queue(request: DownloadQueueRequest): AddAnswer {
            queues += request
            return nextQueue
        }

        override fun saveTargetFolder(target: com.maglev.engine.ui.screens.download.options.SaveTarget): String? = null

        override suspend fun freeSpace(folder: String?): com.maglev.engine.ui.screens.download.options.FreeSpace? = null

        override suspend fun admit(sizeBytes: Long?, folder: String?): Admission = Admission()

        override fun openSignIn(site: String, pageUrl: String) {}

        override fun openBrowser(url: String) {}

        override fun openPlaylist(url: String) {}

        override fun metered(): Boolean = meteredNow

        override suspend fun consumeTrustedShare(url: String): Boolean = trusted

        override suspend fun restartEngine(): Boolean = restarted

        override fun showNotice(message: String, actionLabel: String?, action: (() -> Unit)?) {
            notices += message
        }

        override suspend fun signInStatus(site: String): Boolean = signedIn

        override fun fetchSubtitles(url: String, languages: List<String>, downloadId: String?, account: SignInMode?) {
            lastSubtitles = languages
            lastAccount = account
        }

        override fun isMusicLink(url: String): Boolean = false

        override fun isPostLink(url: String): Boolean = false

        override fun close() {
            closed++
        }

        override fun openDownload(id: String) {}

        override fun openTransfers() {}

        override fun openFreeSpace() {}
    }

    private fun store(host: FakeHost, clock: () -> Long): DownloadOptionsStore =
        DownloadOptionsStore(host, MutableStateFlow(DownloadPrefs()), now = clock)

    private fun openRead(host: FakeHost, clock: () -> Long, info: DownloadInfo = info()): DownloadOptionsStore {
        val s = store(host, clock)
        host.nextRead = ReadAnswer(ok = true, info = info, readAt = clock(), signIn = SignInUse(false, null))
        s.open(DownloadLinkParams(url = "https://youtube.com/watch?v=x", handoff = true))
        runBlocking { s.start() }
        return s
    }

    @Test
    fun readsOnce() =
        runBlocking {
            val host = FakeHost()
            val s = store(host) { 1_000 }
            host.nextRead = ReadAnswer(ok = true, info = info(), readAt = 1_000)
            s.open(DownloadLinkParams(url = "https://youtube.com/watch?v=x", handoff = true))
            s.start()
            assertEquals(1, host.reads.size)
            assertEquals(DownloadPhase.Open, s.ui.value.phase)
            assertEquals("1080", s.ui.value.pickKey)
            assertEquals("A video 1080p", s.ui.value.baseName)
            // The read carries the limit the screen allows it.
            assertEquals(180_000L, host.reads[0].limitMs)
        }

    @Test
    fun aLinkNoOneVouchedForWaits() =
        runBlocking {
            val host = FakeHost()
            host.trusted = false
            val s = store(host) { 1_000 }
            s.open(DownloadLinkParams(url = "https://youtube.com/watch?v=x"))
            s.start()
            assertTrue(host.reads.isEmpty())
            assertEquals(DownloadPhase.Ask, s.ui.value.phase)
        }

    @Test
    fun aFailedReadShowsTheError() =
        runBlocking {
            val host = FakeHost()
            val s = store(host) { 1_000 }
            host.nextRead = ReadAnswer(ok = false, code = "READ_TIMEOUT")
            s.open(DownloadLinkParams(url = "https://youtube.com/watch?v=x", handoff = true))
            s.start()
            assertEquals(DownloadPhase.Error, s.ui.value.phase)
            assertEquals("READ_TIMEOUT", s.ui.value.errorCode)
            assertTrue(s.ui.value.errorText!!.contains("The site didn't answer in time"))
        }

    @Test
    fun aQuietFailureKeepsTheForm() =
        runBlocking {
            val host = FakeHost()
            val s = openRead(host, { 1_000 })
            host.nextRead = ReadAnswer(ok = false, code = "SITE_FAILED")
            s.startRead(fresh = true, takeOver = null, quiet = true)
            assertEquals(DownloadPhase.Open, s.ui.value.phase)
            assertFalse(s.ui.value.refresh)
        }

    @Test
    fun downloadAddsWithTheNameAndFolder() =
        runBlocking {
            val host = FakeHost()
            val s = openRead(host, { 1_000 })
            s.pickSave(SaveChoice.Folder("/phone/Movies"))
            s.download()
            assertEquals(1, host.adds.size)
            val options = host.adds[0].options
            assertEquals("A video 1080p.mp4", options["name"])
            assertEquals("https://youtube.com/watch?v=x", options["pageUrl"])
            assertEquals(true, options["fromRead"])
            assertEquals(false, options["sort"])
            assertEquals("/phone/Movies", options["folder"])
            assertEquals(8, options["segments"])
            assertEquals(1, host.closed)
        }

    @Test
    fun aQueuedAddIsPaused() =
        runBlocking {
            val host = FakeHost()
            val s = openRead(host, { 1_000 })
            s.download(queued = true)
            val options = host.adds[0].options
            assertEquals(true, options["paused"])
            assertEquals(true, options["queued"])
            assertEquals("Added to queue", host.notices[0])
        }

    @Test
    fun aDuplicateCloses() =
        runBlocking {
            val host = FakeHost()
            val s = openRead(host, { 1_000 })
            host.nextAdd = AddAnswer(ok = false, code = "DUPLICATE", id = "d9")
            s.download()
            assertTrue(host.notices.any { it.contains("already in Transfers") })
            assertEquals(1, host.closed)
        }

    @Test
    fun aFailedAddShowsTheBanner() =
        runBlocking {
            val host = FakeHost()
            val s = openRead(host, { 1_000 })
            host.nextAdd = AddAnswer(ok = false, code = "NOT_INITIALIZED", message = "The engine isn't running", engineStopped = true)
            s.download()
            assertFalse(s.ui.value.adding)
            assertTrue(s.ui.value.addStopped)
            assertEquals("It couldn't be started again.", s.ui.value.addError)
        }

    @Test
    fun aStaleAnswerReadsThenAdds() =
        runBlocking {
            val host = FakeHost()
            var clock = 1_000L
            val s = openRead(host, { clock })
            clock = 1_000 + 10 * 60 * 1000
            host.nextRead = ReadAnswer(ok = true, info = info(), readAt = clock)
            s.download()
            // The answer was old: one quiet read ran, and the tap waits on the new answer.
            assertEquals(2, host.reads.size)
            assertTrue(host.adds.isEmpty())
            assertTrue(s.ui.value.startAfterRead)
            assertEquals(1, s.ui.value.startTick)
            s.startAfterRead()
            assertEquals(1, host.adds.size)
        }

    @Test
    fun theItemQueue() =
        runBlocking {
            val host = FakeHost()
            val s = openRead(host, { 1_000 })
            s.switchMode(DownloadMode.Photo)
            val read = info(photos = 2)
            host.nextRead = ReadAnswer(ok = true, info = read, readAt = 1_000)
            s.startRead(fresh = false, takeOver = null)
            s.switchMode(DownloadMode.Photo)
            s.download()
            assertEquals(1, host.queues.size)
            val q = host.queues[0]
            assertEquals("https://youtube.com/watch?v=x", q.pageUrl)
            assertEquals("photo", q.quality)
            assertEquals(listOf("photo-1", "photo-2"), q.entries.map { it.id })
            assertEquals(listOf("A video 1", "A video 2"), q.entries.map { it.title })
            assertEquals(listOf("https://youtube.com/watch?v=x&img_index=1", "https://youtube.com/watch?v=x&img_index=2"), q.entries.map { it.url })
        }

    @Test
    fun refreshTiming() =
        runBlocking {
            val host = FakeHost()
            var clock = 1_000L
            val s = store(host) { clock }
            assertNull(s.msUntilRefresh())
            host.nextRead = ReadAnswer(ok = true, info = info(), readAt = clock)
            s.open(DownloadLinkParams(url = "https://youtube.com/watch?v=x", handoff = true))
            s.start()
            assertEquals(600_000L, s.msUntilRefresh())
            clock += 600_000
            assertEquals(0L, s.msUntilRefresh())
        }

    @Test
    fun accountPickReadsWithIt() =
        runBlocking {
            val host = FakeHost()
            val s = openRead(host, { 1_000 })
            host.nextRead = ReadAnswer(ok = true, info = info(), readAt = 1_000)
            s.pickAccount(true)
            assertEquals(SignInMode.On, host.reads.last().account)
            assertTrue(s.ui.value.accountOn)
        }

    @Test
    fun aSubtitleFetchFollowsAStartedVideo() =
        runBlocking {
            val host = FakeHost()
            val s = openRead(host, { 1_000 })
            s.subtitlesOn(true)
            s.toggleSubtitle("en", true)
            s.download()
            assertEquals(listOf("en"), host.lastSubtitles)
        }

    @Test
    fun theViewAfterAFailure() =
        runBlocking {
            val host = FakeHost()
            val s = store(host) { 1_000 }
            host.nextRead = ReadAnswer(ok = false, code = "SITE_NO_VIDEO")
            s.open(DownloadLinkParams(url = "https://youtube.com/watch?v=x", handoff = true))
            s.start()
            val view = s.view()
            assertEquals(DownloadPhase.Error, s.ui.value.phase)
            assertEquals("SITE_NO_VIDEO", s.ui.value.errorCode)
            assertEquals("There's no video in this post. Open it in Maglev's browser to see it.", s.ui.value.errorText)
            assertNull(view.picked)
        }
}
