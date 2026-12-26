package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.RandomAccessFile

/** Joins that run together share the free space instead of each counting all of it. */
class JoinSpaceTest {
    @get:Rule val tmp = TemporaryFolder()

    private val mb = 1024L * 1024
    private val phone by lazy { tmp.newFolder("phone") }
    private val card by lazy { tmp.newFolder("card") }
    private val cache by lazy { tmp.newFolder("cache") }

    /** Free megabytes before any join, per volume; what the joins have written comes off, as on a real disk. */
    private var phoneFree = 0L
    private var cardFree = 0L
    private var onPause: () -> Unit = { throw AssertionError("nothing to wait for") }

    private val space = JoinSpace(
        volumeOf = { f ->
            if (f == card) JoinSpace.Volume(cardFree * mb - used(card), 64_000 * mb)
            else JoinSpace.Volume(phoneFree * mb - used(phone) - used(cache), 128_000 * mb)
        },
        pause = { onPause() },
    )

    private fun used(folder: File) = folder.listFiles().orEmpty().sumOf { it.length() }

    /** A file that says it is [size] MB and takes no real room. */
    private fun fill(f: File, size: Long) = RandomAccessFile(f, "rw").use { it.setLength(size * mb) }

    @Test fun aSecondJoinDoesNotCountTheSpaceTheFirstWillFill() {
        phoneFree = 1500
        val first = space.forOne(File(phone, "a.tmp"), 1000 * mb, cache)
        assertNotNull(first)
        // 1500 MB are free on the phone, but 1010 of them are spoken for. The first join runs on, ends, and its parts go.
        val steps = ArrayDeque(listOf({ fill(File(phone, "a.tmp"), 600) }, { fill(File(phone, "a.tmp"), 1000) }, {
            File(phone, "a.tmp").renameTo(File(phone, "a.mp4"))
            first!!.close()
        }, { phoneFree += 1000 }))
        var waits = 0
        onPause = {
            waits++
            steps.removeFirst()()
        }
        assertNotNull(space.forOne(File(phone, "b.tmp"), 1000 * mb, cache))
        assertEquals("it started once the parts were gone", 4, waits)
    }

    @Test fun whatAJoinHasWrittenIsNotCountedTwice() {
        phoneFree = 2100
        assertNotNull(space.forOne(File(phone, "a.tmp"), 1000 * mb, cache))
        fill(File(phone, "a.tmp"), 1000)
        assertNotNull(space.forOne(File(phone, "b.tmp"), 1000 * mb, cache))
    }

    @Test fun withNoOtherJoinThereIsNothingToWaitFor() {
        phoneFree = 900
        assertNull(space.forOne(File(phone, "a.tmp"), 1000 * mb, cache))
    }

    @Test fun aJoinOnACardNeedsRoomForItsIndexOnThePhone() {
        cardFree = 20_000
        phoneFree = 50
        assertNull(space.forOne(File(card, "a.tmp"), 10_000 * mb, cache))
        phoneFree = 200
        val a = space.forOne(File(card, "a.tmp"), 10_000 * mb, cache)
        assertNotNull(a)
        // The first one's index takes 100 of those 200 MB.
        onPause = { a!!.close() }
        assertNotNull(space.forOne(File(card, "b.tmp"), 9_000 * mb, cache))
    }

    @Test fun aCopyThroughAppStorageLeavesRoomForTheJoinsAlreadyRunning() {
        phoneFree = 4000
        val a = space.forTwo(File(cache, "a.mp4"), File(phone, "a.tmp"), 1000 * mb)
        assertNotNull(a)
        assertNull(space.forTwo(File(cache, "b.mp4"), File(phone, "b.tmp"), 1000 * mb))
        a!!.close()
        assertNotNull(space.forTwo(File(cache, "b.mp4"), File(phone, "b.tmp"), 1000 * mb))
    }
}
