package com.maglev.engine

import android.app.ApplicationExitInfo
import com.maglev.engine.storage.M4aRoute
import com.maglev.engine.storage.StreamMuxer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** runPendingMuxes: which downloads get a join (MuxTracker) and what a join does (MuxRunner). */
class MuxJobsTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun dl(id: String, state: String = "verifying", mux: Boolean = true, folder: String = "/f", name: String = "a.mp4", extractAudio: Boolean = false) =
        mapOf<String, Any?>("id" to id, "state" to state, "mux_needed" to mux, "extract_audio" to extractAudio, "folder" to folder, "name" to name)

    // ---- MuxTracker -----------------------------------------------------------------------------------------

    @Test fun nothingPendingGivesNoJobs() {
        val t = MuxTracker()
        assertTrue(t.claim(emptyList()).isEmpty())
        assertTrue(t.claim(listOf(dl("a", state = "downloading", mux = false), dl("b", state = "finished", mux = false))).isEmpty())
        // verifying without mux_needed is an ordinary download being checked
        assertTrue(t.claim(listOf(dl("c", mux = false))).isEmpty())
    }

    @Test fun onePendingGivesOneJobWithItsFiles() {
        val jobs = MuxTracker().claim(listOf(dl("a", folder = "/dl", name = "clip 720p.mp4")))
        assertEquals(1, jobs.size)
        assertEquals("a", jobs[0].id)
        assertEquals(File("/dl", "clip 720p.mp4.video.part"), jobs[0].video)
        assertEquals(File("/dl", "clip 720p.mp4.audio.part"), jobs[0].audio)
        assertEquals(File("/dl", ".maglev-joined-a"), jobs[0].output)
    }

    // ---- MP4 rewrap of a single MPEG-TS stream -------------------------------------------------------------

    @Test fun aRewrapIsClaimedFromItsFlagAndReadsTheOneDownloadedFile() {
        val row = dl("r", folder = "/dl", name = "clip.mp4") + ("remux_to_mp4" to true)
        val tracker = MuxTracker()
        val job = tracker.claim(listOf(row)).single()
        assertTrue(job.remux)
        assertEquals(File("/dl", "clip.mp4.part"), job.source)
        assertEquals(File("/dl", ".maglev-joined-r"), job.output)
        assertTrue(tracker.claim(listOf(row)).isEmpty())
        // A join, and a download saved before the flag existed, are not rewraps.
        assertFalse(MuxTracker().claim(listOf(dl("j"))).single().remux)
        // An audio save is never a rewrap, whatever the row says.
        assertFalse(MuxTracker().claim(listOf(dl("e", extractAudio = true) + ("remux_to_mp4" to true))).single().remux)
    }

    @Test fun aRewrapWritesTheMp4FromTheOneFileOnly() {
        val j = MuxJob("r", tmp.newFolder().path, "clip.mp4", remux = true)
        j.source.writeText("ts bytes")
        val told = Told()
        val r = MuxRunner.run(j, { _, _, _ -> throw AssertionError("no join") }, told::finish,
            extract = { _, _ -> throw AssertionError("no sound copy") },
            remux = { src, out ->
                assertEquals(j.source, src)
                out.writeText("mp4")
            })
        assertEquals(MuxOutcome.JOINED, r)
        assertEquals(listOf(Triple("r", true, "")), told.calls)
    }

    @Test fun aFailedRewrapIsReportedSoRustKeepsTheTsAndNothingIsLeftUnderTheMp4Name() {
        val j = MuxJob("r", tmp.newFolder().path, "clip.mp4", remux = true)
        j.source.writeText("ts bytes")
        val told = Told()
        val r = MuxRunner.run(j, { _, _, _ -> }, told::finish, remux = { _, _ -> throw StreamMuxer.MuxException(StreamMuxer.CANT_JOIN) })
        assertEquals(MuxOutcome.FAILED_REPORTED, r)
        assertEquals(Triple("r", false, StreamMuxer.CANT_JOIN), told.calls.single())
        assertTrue(j.source.isFile)
        assertFalse(j.output.exists())
        // Anything the platform threw goes the same way: a failure report, never an exception out of the runner.
        val again = Told()
        assertEquals(MuxOutcome.FAILED_REPORTED, MuxRunner.run(j, { _, _, _ -> }, again::finish, remux = { _, _ -> throw IllegalArgumentException("muxer") }))
        assertEquals(false, again.calls.single().second)
    }

    @Test fun aRewrapFinishedBeforeTheAppDiedIsReportedWithoutRewrappingAgain() {
        val j = MuxJob("r", tmp.newFolder().path, "clip.mp4", remux = true)
        j.source.writeText("ts bytes")
        j.note.writeText("")
        j.output.writeText("mp4 from before")
        val told = Told()
        assertEquals(MuxOutcome.JOINED, MuxRunner.run(j, { _, _, _ -> }, told::finish, remux = { _, _ -> throw AssertionError("rewrapped twice") }))
        assertEquals("mp4 from before", j.output.readText())
    }

    @Test fun aWaitIsHandedOutOnceNotOnEveryPoll() {
        val t = MuxTracker()
        assertEquals(1, t.claim(listOf(dl("a"))).size)
        assertTrue(t.claim(listOf(dl("a"))).isEmpty())
        assertTrue(t.claim(listOf(dl("a"))).isEmpty())
    }

    @Test fun retryAfterAFailureJoinsAgain() {
        val t = MuxTracker()
        assertEquals(1, t.claim(listOf(dl("a"))).size)
        // MUX_FAILED: the download is in error, so it leaves the waiting set and the id is forgotten
        assertTrue(t.claim(listOf(dl("a", state = "error", mux = false))).isEmpty())
        // Retry makes it verifying again
        assertEquals(1, t.claim(listOf(dl("a"))).size)
    }

    @Test fun releaseLetsTheNextPollRetryAnUnreportedJoin() {
        val t = MuxTracker()
        val job = t.claim(listOf(dl("a"))).single()
        assertTrue(t.claim(listOf(dl("a"))).isEmpty())
        t.release(job.id)
        assertEquals(1, t.claim(listOf(dl("a"))).size)
    }

    @Test fun aNewProcessStartsTheWaitAgain() {
        // After a restart the tracker is empty and the saved download is still waiting.
        assertEquals(1, MuxTracker().claim(listOf(dl("a"))).size)
        assertEquals(1, MuxTracker().claim(listOf(dl("a"))).size)
    }

    @Test fun twoWaitsAreIndependentAndEntriesWithoutFolderOrNameAreSkipped() {
        val t = MuxTracker()
        val jobs = t.claim(listOf(dl("a"), dl("b"), mapOf("id" to "c", "state" to "verifying", "mux_needed" to true)))
        assertEquals(listOf("a", "b"), jobs.map { it.id })
    }

    // ---- MuxRunner ------------------------------------------------------------------------------------------

    private class Told {
        val calls = ArrayList<Triple<String, Boolean, String>>()
        var accept = true
        fun finish(id: String, ok: Boolean, msg: String): Boolean {
            calls.add(Triple(id, ok, msg))
            return accept
        }
    }

    private fun job(withParts: Boolean = true): MuxJob {
        val dir = tmp.newFolder()
        val j = MuxJob("a", dir.path, "clip.mp4")
        if (withParts) {
            j.video.writeText("v")
            j.audio.writeText("a")
        }
        return j
    }

    private val writeOutput: (File, File, File) -> Unit = { _, _, o -> o.writeText("joined") }

    @Test fun successWritesTheOutputAndReportsOk() {
        val j = job()
        val told = Told()
        val r = MuxRunner.run(j, writeOutput, told::finish)
        assertEquals(MuxOutcome.JOINED, r)
        assertEquals(listOf(Triple("a", true, "")), told.calls)
        assertTrue(j.output.isFile)
    }

    @Test fun aMuxFailureIsReportedWithItsMessageAndLeavesThePartsForRetry() {
        val j = job()
        val told = Told()
        val r = MuxRunner.run(j, { _, _, _ -> throw StreamMuxer.MuxException("The video part has no video track") }, told::finish)
        assertEquals(MuxOutcome.FAILED_REPORTED, r)
        assertEquals(listOf(Triple("a", false, "The video part has no video track")), told.calls)
        assertTrue(j.video.isFile && j.audio.isFile) // Rust keeps the parts (Effect::KeepPart); Retry joins again
        assertFalse(j.output.exists())
    }

    @Test fun anUnexpectedErrorIsReportedInPlainWordsWithoutDetails() {
        val j = job()
        val told = Told()
        MuxRunner.run(j, { _, _, _ -> throw IllegalStateException("secret path /x/y") }, told::finish)
        assertEquals(Triple("a", false, "Couldn't join the video and audio. Try again."), told.calls.single())
    }

    @Test fun anUnexpectedErrorWhileTakingTheSoundIsAlsoInPlainWords() {
        val dir = tmp.newFolder()
        val j = MuxJob("e", dir.path, "clip.m4a", extractAudio = true)
        j.source.writeText("mp4bytes")
        val told = Told()
        MuxRunner.run(j, { _, _, _ -> }, told::finish, extract = { _, _ -> throw java.io.IOException("/storage/x") })
        assertEquals(Triple("e", false, "Couldn't take the sound from this video. Try again."), told.calls.single())
    }

    @Test fun aMissingPartFailsWithoutStartingTheMuxer() {
        for (missing in listOf("video", "audio", "both")) {
            val j = job()
            if (missing != "audio") j.video.delete()
            if (missing != "video") j.audio.delete()
            var muxed = false
            val told = Told()
            val r = MuxRunner.run(j, { _, _, _ -> muxed = true }, told::finish)
            assertEquals(missing, MuxOutcome.FAILED_REPORTED, r)
            assertFalse(missing, muxed)
            assertEquals(false, told.calls.single().second)
            assertEquals("A downloaded part is missing", told.calls.single().third)
        }
    }

    @Test fun restartAfterAJoinThatRustNeverHeardAboutReportsItAsJoined() {
        // The app died after the muxer renamed its temp file and before nativeFinishMux. The output is there,
        // the parts are still there, and the muxer would refuse with "already exists" on every retry.
        val j = job()
        j.note.writeText("")
        j.output.writeText("joined earlier")
        var muxed = false
        val told = Told()
        val r = MuxRunner.run(j, { _, _, _ -> muxed = true }, told::finish)
        assertEquals(MuxOutcome.JOINED, r)
        assertFalse("must not mux over the finished file", muxed)
        assertEquals(listOf(Triple("a", true, "")), told.calls)
        assertEquals("joined earlier", j.output.readText())
    }

    @Test fun aFileThatGotTheVideosNameIsNeitherTakenNorTouched() {
        val j = job()
        val theirs = File(j.folder, j.name).also { it.writeText("theirs") }
        val told = Told()
        assertEquals(MuxOutcome.JOINED, MuxRunner.run(j, { _, _, o -> assertTrue("noted first", j.note.isFile); o.writeText("joined") }, told::finish))
        assertEquals("joined", j.output.readText())
        assertEquals("theirs", theirs.readText())
    }

    @Test fun aFileWithoutTheNoteIsNotMaglevsJoin() {
        for (bytes in listOf("somebody's", "")) {
            val j = job()
            j.output.writeText(bytes)
            val stopped = ArrayList<String>()
            val r = MuxRunner.run(j, { _, _, _ -> throw AssertionError("must not join over it") }, { _, _, _ -> throw AssertionError("nothing was tried") },
                notTried = { _, message -> stopped.add(message) })
            assertEquals(MuxOutcome.FAILED_REPORTED, r)
            assertEquals(listOf(M4aRoute.NAME_TAKEN), stopped)
            assertEquals(bytes, j.output.readText())
            assertFalse(j.note.exists())
            assertTrue(j.video.isFile && j.audio.isFile)
        }
    }

    @Test fun theNoteGoesWithTheResultAndAfterAFailure() {
        val failed = job()
        MuxRunner.run(failed, { _, _, _ -> throw StreamMuxer.MuxException("no") }, Told()::finish)
        assertFalse(failed.note.exists())
        val refused = job()
        MuxRunner.run(refused, writeOutput, { _, _, _ -> false })
        assertFalse(refused.note.exists())
        // The engine gives the result its name, and the note has nothing left to say.
        val done = job()
        MuxRunner.run(done, writeOutput, { _, _, _ -> done.output.renameTo(File(done.folder, done.name)) })
        assertFalse(done.note.exists())
    }

    @Test fun anEmptyLeftoverOutputIsReplacedByANewJoin() {
        val j = job()
        j.note.writeText("")
        j.output.writeText("")
        val told = Told()
        assertEquals(MuxOutcome.JOINED, MuxRunner.run(j, writeOutput, told::finish))
        assertEquals("joined", j.output.readText())
    }

    @Test fun ifRustCannotBeToldTheFileThisRunMadeIsRemoved() {
        val j = job()
        val told = Told().also { it.accept = false }
        val r = MuxRunner.run(j, writeOutput, told::finish)
        assertEquals(MuxOutcome.NOT_REPORTED, r)
        assertFalse(j.output.exists())
        assertTrue(j.video.isFile && j.audio.isFile)
    }

    @Test fun ifRustCannotBeToldAFileFromBeforeTheRestartIsKept() {
        val j = job()
        j.note.writeText("")
        j.output.writeText("joined earlier")
        val told = Told().also { it.accept = false }
        assertEquals(MuxOutcome.NOT_REPORTED, MuxRunner.run(j, writeOutput, told::finish))
        assertTrue(j.output.isFile)
    }

    @Test fun runningTheSameJobTwiceAfterASuccessIsIdempotent() {
        val j = job()
        val told = Told()
        assertEquals(MuxOutcome.JOINED, MuxRunner.run(j, writeOutput, told::finish))
        assertEquals(MuxOutcome.JOINED, MuxRunner.run(j, { _, _, _ -> throw AssertionError("muxed twice") }, told::finish))
        assertEquals(2, told.calls.size)
    }

    // ---- A join that closes Maglev --------------------------------------------------------------------------

    /** What is on disk, and Maglev as it starts, crashes and is closed. */
    private class Phone {
        var disk = JoinMarks()
        var writable = true
        private var crashed = false
        lateinit var tries: JoinTries

        init { start(crash = false) }

        /** The last process ended, by a crash or because Android closed it, and a new one starts. */
        fun start(crash: Boolean) {
            crashed = crash
            tries = JoinTries({ disk }, { m -> if (writable) disk = m; writable }, { crashed })
        }

        fun refuses(id: String): String? = try {
            tries.begin(id)
            null
        } catch (e: JoinNotTried) {
            e.message
        }
    }

    @Test fun aJoinThatCrashedMaglevThreeTimesIsNotStartedAgainAndTryAgainStartsOver() {
        val phone = Phone()
        repeat(JoinTries.MAX) {
            phone.tries.begin("a")
            assertEquals("marked on disk before it runs", setOf("a"), phone.disk.running)
            phone.start(crash = true)
        }
        val j = job()
        val told = Told()
        var muxed = false
        val stopped = ArrayList<Pair<String, String>>()
        val r = MuxRunner.run(j, { _, _, _ -> muxed = true }, told::finish, tries = phone.tries, notTried = { id, m -> stopped.add(id to m) })
        assertEquals(MuxOutcome.FAILED_REPORTED, r)
        assertFalse(muxed)
        assertTrue("a refusal is not a failed try", told.calls.isEmpty())
        assertEquals(listOf("a" to JoinTries.GAVE_UP), stopped)
        assertTrue(j.video.isFile && j.audio.isFile)
        assertEquals("Try again starts over", JoinMarks(), phone.disk)
        assertEquals(MuxOutcome.JOINED, MuxRunner.run(j, writeOutput, told::finish, tries = phone.tries))
        assertEquals(JoinMarks(), phone.disk)
    }

    @Test fun joinsBesideTheOneThatCrashesMaglevAreNeverRefused() {
        val phone = Phone()
        // Every start begins all of them, as the poll does; "bad" crashes Maglev whenever it runs.
        for (id in listOf("good", "bad", "fine")) phone.tries.begin(id)
        phone.start(crash = true)
        assertNull("nobody knows yet whose crash it was", phone.refuses("bad"))
        repeat(JoinTries.MAX) {
            phone.start(crash = true)
            if (it < JoinTries.MAX - 1) phone.tries.begin("bad")
        }
        assertEquals(JoinTries.GAVE_UP, phone.refuses("bad"))
        phone.tries.end("bad")
        for (id in listOf("good", "fine")) {
            assertNull(phone.refuses(id))
            phone.tries.end(id)
        }
        assertEquals(JoinMarks(), phone.disk)
    }

    @Test fun afterACrashJoinsRunOneAtATimeUntilTheSuspectsAreDone() {
        val phone = Phone()
        phone.tries.begin("a")
        phone.tries.begin("b")
        phone.start(crash = true)
        phone.tries.begin("a")
        val started = java.util.concurrent.CountDownLatch(1)
        val waiting = Thread { phone.tries.begin("b"); started.countDown() }.apply { isDaemon = true; start() }
        assertFalse("b waits for a", started.await(700, java.util.concurrent.TimeUnit.MILLISECONDS))
        phone.tries.end("a")
        assertTrue(started.await(5, java.util.concurrent.TimeUnit.SECONDS))
        waiting.join(5000)
        phone.tries.end("b")
        // No suspect left: side by side again.
        phone.tries.begin("c")
        phone.tries.begin("d")
        assertEquals(setOf("c", "d"), phone.disk.running)
    }

    @Test fun aRemovedDownloadStopsWaitingForItsTurn() {
        val phone = Phone()
        phone.tries.begin("a")
        phone.start(crash = true)
        phone.tries.begin("a")
        try {
            phone.tries.begin("b") { false }
            throw AssertionError("b must not start beside a suspect")
        } catch (_: JoinNotTried) {}
        assertEquals(setOf("a"), phone.disk.running)
    }

    @Test fun aRestartedPhoneOrAndroidTakingTheMemoryCountsForNothing() {
        val phone = Phone()
        repeat(10) {
            assertNull(phone.refuses("a"))
            assertNull("and nothing waits in line", phone.refuses("b"))
            phone.start(crash = false)
        }
        assertNull(phone.refuses("a"))
        assertTrue(phone.disk.crashes.isEmpty())
    }

    @Test fun aJoinWhoseMarkCannotBeSavedIsNotStarted() {
        val phone = Phone()
        phone.writable = false
        val j = job()
        val told = Told()
        var muxed = false
        val stopped = ArrayList<String>()
        MuxRunner.run(j, { _, _, _ -> muxed = true }, told::finish, tries = phone.tries, notTried = { _, m -> stopped.add(m) })
        assertFalse("unmarked, it could close Maglev forever", muxed)
        assertEquals(listOf(JoinTries.NOT_SAVED), stopped)
        phone.writable = true
        assertEquals(MuxOutcome.JOINED, MuxRunner.run(j, writeOutput, told::finish, tries = phone.tries))
    }

    @Test fun aRefusalTheEngineDidNotTakeIsRefusedAgain() {
        val phone = Phone()
        phone.disk = JoinMarks(crashes = mapOf("a" to JoinTries.MAX))
        val r = MuxRunner.run(job(), writeOutput, Told()::finish, tries = phone.tries, notTried = { _, _ -> false })
        assertEquals(MuxOutcome.NOT_REPORTED, r)
        assertEquals(JoinTries.GAVE_UP, phone.refuses("a"))
    }

    @Test fun aSuspectThatNoLongerWaitsIsForgotten() {
        val phone = Phone()
        phone.disk = JoinMarks(crashes = mapOf("gone" to 1, "here" to 2))
        phone.tries.keepOnly(setOf("here"))
        assertEquals(mapOf("here" to 2), phone.disk.crashes)
    }

    @Test fun aTryThatEndsInAnErrorDoesNotCount() {
        val j = job()
        val phone = Phone()
        repeat(5) {
            val told = Told()
            MuxRunner.run(j, { _, _, _ -> throw OutOfMemoryError() }, told::finish, tries = phone.tries)
            assertEquals("Couldn't join the video and audio. Try again.", told.calls.single().third)
            assertEquals(JoinMarks(), phone.disk)
        }
    }

    @Test fun aRewrapThatRunsOutOfMemoryOnceKeepsItsDownloadForTryAgain() {
        val j = MuxJob("r", tmp.newFolder().path, "clip.mp4", remux = true)
        j.source.writeText("ts bytes")
        val phone = Phone()
        val told = Told()
        val stopped = ArrayList<Pair<String, String>>()
        fun rewrap(work: (File, File) -> Unit) = MuxRunner.run(j, { _, _, _ -> }, told::finish, remux = work, tries = phone.tries,
            notTried = { id, m -> stopped.add(id to m) })
        assertEquals(MuxOutcome.FAILED_REPORTED, rewrap { _, _ -> throw StreamMuxer.NoMemory() })
        assertEquals(listOf("r" to StreamMuxer.NO_MEMORY), stopped)
        assertTrue("told as a failed try, the engine would make a .ts of it", told.calls.isEmpty())
        assertEquals("the try ended", JoinMarks(), phone.disk)
        // Try again, with memory this time.
        phone.tries.end("r")
        assertEquals(MuxOutcome.JOINED, rewrap { _, out -> out.writeText("mp4") })
    }

    @Test fun aRewrapThatNeverFitsInMemoryIsKeptAsItCame() {
        val j = MuxJob("r", tmp.newFolder().path, "clip.mp4", remux = true)
        j.source.writeText("ts bytes")
        val phone = Phone()
        val told = Told()
        val stopped = ArrayList<String>()
        repeat(2) {
            MuxRunner.run(j, { _, _, _ -> }, told::finish, remux = { _, _ -> throw StreamMuxer.NoMemory() }, tries = phone.tries,
                notTried = { _, m -> stopped.add(m) })
            phone.tries.end("r")
        }
        assertEquals(1, stopped.size)
        assertEquals(listOf(Triple("r", false, StreamMuxer.NO_MEMORY)), told.calls)
    }

    @Test fun aJoinThatRunsOutOfMemoryIsAFailedTryAndKeepsItsParts() {
        val j = job()
        val told = Told()
        MuxRunner.run(j, { _, _, _ -> throw StreamMuxer.NoMemory() }, told::finish, tries = Phone().tries, notTried = { _, _ -> throw AssertionError("it was tried") })
        assertEquals(listOf(Triple("a", false, StreamMuxer.NO_MEMORY)), told.calls)
        assertTrue(j.video.isFile && j.audio.isFile)
    }

    @Test fun aFinishedFileIsReportedHoweverOftenMaglevClosed() {
        val j = job()
        j.note.writeText("")
        j.output.writeText("joined earlier")
        val phone = Phone()
        phone.disk = JoinMarks(crashes = mapOf("a" to JoinTries.MAX))
        assertEquals(MuxOutcome.JOINED, MuxRunner.run(j, writeOutput, Told()::finish, tries = phone.tries))
        assertEquals("joined earlier", j.output.readText())
    }

    @Test fun onlyMaglevsOwnEndsCountAgainstAJoin() {
        for (own in listOf(ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE, ApplicationExitInfo.REASON_ANR)) {
            assertTrue(JoinMarksStore.endedByItself(own, phoneRestarted = false))
        }
        for (other in listOf(ApplicationExitInfo.REASON_LOW_MEMORY, ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_SIGNALED)) {
            assertFalse(JoinMarksStore.endedByItself(other, phoneRestarted = false))
        }
        assertFalse("the phone restarted: Android has no note", JoinMarksStore.endedByItself(null, phoneRestarted = true))
        assertTrue("an Android that can't tell", JoinMarksStore.endedByItself(null, phoneRestarted = false))
    }

    // ---- extractAudio jobs ----------------------------------------------------------------------------------

    @Test fun extractAudioClaimSetsFlagAndSourcePart() {
        val jobs = MuxTracker().claim(listOf(dl("e", folder = "/dl", name = "clip.m4a", extractAudio = true)))
        assertEquals(1, jobs.size)
        assertTrue(jobs[0].extractAudio)
        assertEquals(File("/dl", "clip.m4a.part"), jobs[0].source)
        assertEquals(File("/dl", ".maglev-joined-e"), jobs[0].output)
    }

    @Test fun extractAudioWritesOutputAndReportsOk() {
        val dir = tmp.newFolder()
        val j = MuxJob("e", dir.path, "clip.m4a", extractAudio = true)
        j.source.writeText("mp4bytes")
        val told = Told()
        val r = MuxRunner.run(j, { _, _, _ -> throw AssertionError("mux must not run") }, told::finish, extract = { _, o -> o.writeText("m4abytes") })
        assertEquals(MuxOutcome.JOINED, r)
        assertEquals(listOf(Triple("e", true, "")), told.calls)
        assertEquals("m4abytes", j.output.readText())
    }

    @Test fun extractAudioMissingPartFailsWithoutStartingExtractor() {
        val dir = tmp.newFolder()
        val j = MuxJob("e", dir.path, "clip.m4a", extractAudio = true)
        var ran = false
        val told = Told()
        val r = MuxRunner.run(j, { _, _, _ -> }, told::finish, extract = { _, _ -> ran = true })
        assertEquals(MuxOutcome.FAILED_REPORTED, r)
        assertFalse(ran)
        assertEquals(Triple("e", false, "A downloaded part is missing"), told.calls.single())
    }

    @Test fun extractAudioFailureKeepsSourcePartForRetryAndRestartReusesFinishedOutput() {
        val dir = tmp.newFolder()
        val j = MuxJob("e", dir.path, "clip.m4a", extractAudio = true)
        j.source.writeText("mp4bytes")
        val told = Told()
        val failRes = MuxRunner.run(j, { _, _, _ -> }, told::finish, extract = { _, _ -> throw StreamMuxer.MuxException("This video has no sound track") })
        assertEquals(MuxOutcome.FAILED_REPORTED, failRes)
        assertTrue(j.source.isFile)
        assertFalse(j.output.exists())

        // Simulate restart after output was written before Rust heard about it.
        j.note.writeText("")
        j.output.writeText("extracted earlier")
        var ran = false
        val okRes = MuxRunner.run(j, { _, _, _ -> }, told::finish, extract = { _, _ -> ran = true })
        assertEquals(MuxOutcome.JOINED, okRes)
        assertFalse(ran)
    }
    // ---- M4A saves ------------------------------------------------------------------------------------------

    private val m4a = AudioConvert("m4a", 0, "Song", "Band", "", asIs = true)

    @Test fun anM4aRecordReadsItsAlbumTrackAndAsIsAndAnOlderRecordReadsThemEmpty() {
        val c = AudioConvert.from(mapOf("format" to "m4a", "title" to "Song", "album" to "Album", "track" to 3, "as_is" to true))!!
        assertEquals(Triple("Album", 3, true), Triple(c.album, c.track, c.asIs))
        val old = AudioConvert.from(mapOf("format" to "m4a", "title" to "Song"))!!
        assertEquals(Triple("", 0, false), Triple(old.album, old.track, old.asIs))
    }

    @Test fun aPartMovedIntoPlaceIsMovedBackWhenRustCannotBeTold() {
        val dir = tmp.newFolder()
        val j = MuxJob("e", dir.path, "song.m4a", extractAudio = true, convert = m4a)
        j.source.writeText("the song")
        val told = Told().also { it.accept = false }
        val r = MuxRunner.run(j, { _, _, _ -> }, told::finish, convert = { s, o, _ -> assertTrue(s.renameTo(o)); true })
        assertEquals(MuxOutcome.NOT_REPORTED, r)
        assertEquals("the song", j.source.readText())
        assertFalse(j.output.exists())
    }

    @Test fun aMovedPartIsDeletedNotRenamedBackWhenTheDownloadWasRemovedMeanwhile() {
        val dir = tmp.newFolder()
        val j = MuxJob("e", dir.path, "song.m4a", extractAudio = true, convert = m4a)
        j.source.writeText("the song")
        val told = Told().also { it.accept = false }
        val r = MuxRunner.run(j, { _, _, _ -> }, told::finish, convert = { s, o, _ -> assertTrue(s.renameTo(o)); true }, stillWanted = { false })
        assertEquals(MuxOutcome.NOT_REPORTED, r)
        assertFalse(j.output.exists())
        assertFalse(j.source.exists())
    }

    @Test fun aCopyIsRemovedNotRenamedToThePartWhenThePartWentMeanwhile() {
        // The download was removed while its sound was saved: Rust deleted the part, and the copy must not take its name.
        val dir = tmp.newFolder()
        val j = MuxJob("e", dir.path, "song.m4a", extractAudio = true, convert = m4a)
        j.source.writeText("the song")
        val told = Told().also { it.accept = false }
        val r = MuxRunner.run(j, { _, _, _ -> }, told::finish, convert = { s, o, _ -> o.writeText(s.readText()); s.delete(); false })
        assertEquals(MuxOutcome.NOT_REPORTED, r)
        assertFalse(j.output.exists())
        assertFalse(j.source.exists())
    }
}
