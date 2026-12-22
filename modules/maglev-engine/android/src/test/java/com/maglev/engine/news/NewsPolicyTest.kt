package com.maglev.engine.news

import org.junit.Assert.*
import org.junit.Test
import java.io.File

class NewsPolicyTest {
    private val start = NewsTime(1_800_000_000_000, 1_000, 5, 8, true)
    private val gap = 336L * 60 * 60 * 1000
    private val later = start.copy(wall = start.wall + gap, elapsed = start.elapsed + gap)
    private val first = NewsRelease("1.0", 100, true, true, emptyList())

    private fun ready(n: Long = 4): NewsPolicy = NewsPolicy().apply {
        decide(false, false, first, start, "first")
        enabled = true
        count = n
    }

    @Test fun installedBuildLabelsUseTheBundledReleaseKey() {
        assertEquals("1.7", reminderVersion("1.7-pr.3904"))
        assertEquals("1.7.2", reminderVersion("1.7.2-dev.23"))
        for (name in listOf("1.7", "1.7.2", "1.7-beta.4", "1.7-pr.x", "1.7-dev.3-extra", "1.7-pr.1-pr.2")) {
            assertEquals(name, reminderVersion(name))
        }
    }

    @Test fun nativeVideoSubmissionPrecedesReadingEvenForPlaylistsAndRestarts() {
        val root = generateSequence(File(System.getProperty("user.dir")).absoluteFile) { it.parentFile }
            .map { File(it, "modules/maglev-engine/android/src/main/java/com/maglev/engine") }
            .first { it.isDirectory }
        val card = File(root, "share/QuickVideoFlow.kt").readText().substringAfter("private fun startRead(")
        val jobs = File(root, "videosites/VideoJobs.kt").readText()
        val job = jobs.substringAfter("private fun read(")
        val direct = jobs.substringAfter("fun createDirect(")
        assertTrue(direct.indexOf("""News.noteNewsUse(c, "video")""") in 0 until direct.indexOf("VideoWork.save("))
        for (entry in listOf("create", "createDirect", "retry")) {
            val body = jobs.substringAfter("fun $entry(").substringBefore("\n    }")
            assertTrue(entry, body.indexOf("News.admitting(c) {") in 0 until body.indexOf("VideoWork.save(c, j)"))
        }
        assertTrue(card.indexOf("""News.noteNewsUse(app, "video")""") in 0 until card.indexOf("VideoSites.prepare("))
        assertTrue(job.indexOf("""News.noteNewsUse(c, "video")""") in 0 until job.indexOf("VideoSites.read("))
        val s = ready(19)
        s.use("browser", "")
        s.use("video", "")
        assertEquals("watches", s.decide(true, true, null, start, "tip"))
    }

    @Test fun admissionInvalidatesBothIdleAndInFlightPolls() {
        val activity = NewsActivity(Any())
        assertTrue(activity.busy)
        activity.polling {
            activity.update(false)
            assertFalse(activity.busy)
            activity.admitting {
                assertTrue(activity.busy)
                activity.polling { activity.update(false) }
                assertTrue(activity.busy)
            }
            activity.update(false)
            assertTrue(activity.busy)
        }
        val s = ready()
        assertNull(s.decide(true, !activity.busy, null, start, "miss"))
        activity.polling { activity.update(false) }
        assertFalse(activity.busy)
        assertNull(s.decide(true, !activity.busy, null, start, "late"))
    }

    @Test fun failedAdmissionAndProbeRequireANewIdleSample() {
        val activity = NewsActivity(Any())
        runCatching { activity.admitting { error("failed add") } }
        assertTrue(activity.busy)
        activity.polling {
            activity.update(false)
            assertFalse(activity.busy)
            activity.update(true)
            activity.update(false)
            assertTrue(activity.busy)
        }
        activity.polling { activity.update(false) }
        assertFalse(activity.busy)
    }

    @Test fun expiryAndBoundaries() {
        for (hour in listOf(7, 8, 21, 22)) {
            val s = ready()
            assertEquals(hour in 8..21, s.decide(true, true, null, start.copy(hour = hour), "x") != null)
            assertNull(s.decide(true, true, null, later, "again"))
        }
        for (n in listOf(4L, 19L, 49L)) {
            val s = ready(n - 1)
            assertNull(s.decide(true, true, null, start, "before"))
            assertNotNull(s.decide(true, true, null, start, "hit"))
            s.answer("hit", "clear")
            assertNull(s.decide(true, true, null, later, "after"))
            val blocked = ready(n)
            assertNull(blocked.decide(true, false, null, start, "busy"))
            assertEquals(n + 1, NewsPolicy(blocked.encode()).count)
            assertNull(blocked.decide(false, true, null, later, "replay"))
        }
        val off = NewsPolicy()
        off.count = 4
        assertFalse(off.enabled)
        assertNull(off.decide(true, true, first, start, "off"))
        off.enabled = true
        assertNull(off.decide(false, true, first, later, "retry"))
    }

    @Test fun clockAndCrash() {
        val s = ready()
        assertEquals("community", s.decide(true, true, null, start, "a"))
        val restored = NewsPolicy(s.encode())
        assertNull(restored.decide(false, true, first, later, "b"))
        restored.answer("a", "clear")
        assertFalse(restored.cooled(later.copy(elapsed = later.elapsed - 60_000)))
        assertFalse(restored.cooled(later.copy(wall = start.wall - 1)))
        assertTrue(restored.cooled(later))
        assertTrue(restored.cooled(later.copy(boot = 6, elapsed = 1)))
        assertFalse(restored.cooled(later.copy(boot = 6, automatic = false)))
        assertFalse(restored.cooled(later.copy(boot = -1)))
    }

    @Test fun strikesAndStaleActions() {
        for (response in listOf("clear", "open")) {
            val s = ready()
            s.decide(true, true, null, start, "one")
            assertFalse(s.answer("one", "sponsor"))
            assertTrue(s.answer("one", "later"))
            assertFalse(s.answer("one", "later"))
            s.setSwitch(false)
            s.setSwitch(true)
            val r = NewsPolicy(s.encode())
            r.count = 19
            r.decide(true, true, null, later, "two")
            assertFalse(r.answer("one", "open"))
            assertTrue(r.answer("two", response))
            r.count = 49
            r.decide(true, true, null, later.copy(wall = later.wall + gap, elapsed = later.elapsed + gap), "three")
            assertTrue(r.answer("three", "later"))
            val end = NewsPolicy(r.encode())
            end.setSwitch(true)
            assertEquals(response == "open", end.enabled)
            assertEquals(response == "clear", end.locked)
        }
    }

    @Test fun observedUseAndUpgrade() {
        for ((used, expected) in listOf(emptyList<String>() to "browser", listOf("browser") to "video",
            listOf("browser","video") to "watches", listOf("browser","video","watches") to null)) {
            val s = ready(19)
            assertEquals(expected, s.decide(true, true, first.copy(used = used), start, "x"))
            if (expected != null) s.use(expected, first.version)
            assertNull(s.card)
        }
        val update = first.copy(version = "2.0", code = 200)
        val s = ready()
        assertEquals("community", s.decide(true, true, update, start, "one"))
        assertNull(s.decide(false, true, update, later, "two"))
        assertEquals("community", s.card)
        val fallback = ready()
        fallback.use("community", first.version)
        assertEquals("notes", fallback.decide(true, true, update, start, "old"))
        assertNull(fallback.decide(false, false, update.copy(version = "3.0", code = 300, hasNotes = false), later, "none"))
        assertFalse(fallback.answer("old", "later"))
        assertNull(fallback.decide(false, true, update, later, "downgrade"))
        assertNull(fallback.decide(false, true, update.copy(code = 400), later, "reused"))
        assertNull(ready(3).decide(false, true, update, start, "early"))
        assertNull(ready().decide(true, true, first.copy(known = false), start, "unknown"))
        assertNull(ready(49).decide(true, true, first.copy(used = listOf("support")), start, "legacy"))
    }

    @Test fun unavailableAndRevoked() {
        val s = ready(19)
        assertEquals("watches", s.decide(true, true, null, start, "a", setOf("browser","video")))
        s.setSwitch(false)
        assertNull(s.token)
        assertFalse(s.answer("a", "later"))
        val support = ready(49)
        support.decide(true, true, null, start, "x")
        support.use("support", "1.0")
        assertNull(support.card)
        val read = ready(5)
        read.use("notes", "2.0")
        assertNull(read.decide(false, true, first.copy(version = "2.0", code = 200), later, "b"))
    }

    @Test fun handoffRechecksClockPermissionAndToken() {
        val s = ready()
        s.decide(true, true, null, start, "a")
        assertTrue(s.canHandOff("a", start, true))
        assertFalse(s.canHandOff("a", start, false))
        assertFalse(s.canHandOff("a", start.copy(hour = 22), true))
        assertFalse(s.canHandOff("a", start.copy(wall = start.wall - 1), true))
        assertFalse(s.canHandOff("a", start.copy(elapsed = start.elapsed - 1), true))
        assertFalse(s.canHandOff("a", start.copy(boot = 6), true))
        assertFalse(s.canHandOff("stale", start, true))
        s.use("community", first.version)
        assertFalse(s.canHandOff("a", start, true))
    }

    @Test fun unavailableStorageIsNotALockout() {
        val unavailable = newsStatus(null, false)
        assertEquals(false, unavailable["ok"])
        assertFalse(unavailable.containsKey("locked"))
        val blocked = newsStatus(ready(), true)
        assertEquals(true, blocked["enabled"])
        assertEquals(false, blocked["locked"])
        assertEquals(true, blocked["channelBlocked"])
    }
}
