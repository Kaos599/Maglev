package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.IOException
import java.nio.file.Files

/**
 * The last step on a join (VideoEmbed's tags, chapters and subtitles): its copy takes the real name only when it says it
 * is whole, and anything else (false, a throw, a half-written copy) leaves the plain join, on both routes.
 */
class StreamMuxerFinisherTest {
    private fun folder(): File = Files.createTempDirectory("finisher").toFile()

    /** Stands in for the muxer: the "join" is a fixed text. */
    private val plainJoin: (File, Boolean) -> Unit = { dest, _ -> dest.writeText("plain") }

    private fun leftovers(dir: File) = dir.list().orEmpty().filter { it.endsWith(".tmp") }

    /** Thrown as it is, or by Media3 as the cause of its own error. */
    @Test fun runningOutOfMemoryEndsTheJoinWithAReasonAndLeavesNothing() {
        for (error in listOf(OutOfMemoryError(), IOException("Exception encountered while parsing input media.", OutOfMemoryError()))) {
            val dir = folder()
            try {
                val out = File(dir, "v.mp4")
                val write: (File, Boolean) -> Unit = { dest, _ -> dest.writeText("half"); throw error }
                val direct = assertThrows(StreamMuxer.MuxException::class.java) { StreamMuxer.writeDirect(out, write = write) }
                val copied = assertThrows(StreamMuxer.MuxException::class.java) { StreamMuxer.viaWork(out, File(dir, "work.mp4"), 4, write = write) }
                assertEquals(listOf(StreamMuxer.NO_MEMORY, StreamMuxer.NO_MEMORY), listOf(direct.message, copied.message))
                assertEquals(emptyList<String>(), dir.list().orEmpty().toList())
            } finally {
                dir.deleteRecursively()
            }
        }
    }

    @Test fun aWholeCopyTakesTheNameStraightInTheSaveFolder() {
        val dir = folder()
        try {
            val out = File(dir, "v.mp4")
            StreamMuxer.writeDirect(out, finish = StreamMuxer.Finisher { from, to ->
                assertEquals("plain", from.readText())
                to.writeText("tagged")
                true
            }, write = plainJoin)
            assertEquals("tagged", out.readText())
            assertEquals(emptyList<String>(), leftovers(dir))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun aStepThatGivesUpOrThrowsKeepsThePlainJoinStraightInTheSaveFolder() {
        val steps = listOf(
            StreamMuxer.Finisher { _, to -> to.writeText("half"); false },
            StreamMuxer.Finisher { _, to -> to.writeText("half"); throw IllegalStateException("no writer") },
            StreamMuxer.Finisher { _, _ -> false },
        )
        for (step in steps) {
            val dir = folder()
            try {
                val out = File(dir, "v.mp4")
                StreamMuxer.writeDirect(out, finish = step, write = plainJoin)
                assertEquals("plain", out.readText())
                assertEquals(emptyList<String>(), leftovers(dir))
            } finally {
                dir.deleteRecursively()
            }
        }
    }

    @Test fun throughAppStorageTheStepWritesTheSaveFoldersCopyOrThePlainCopyIsMade() {
        for ((step, want) in listOf(
            StreamMuxer.Finisher { _, to -> to.writeText("tagged"); true } to "tagged",
            StreamMuxer.Finisher { _, to -> to.writeText("half"); false } to "plain",
            StreamMuxer.Finisher { _, _ -> throw IllegalStateException("no writer") } to "plain",
        )) {
            val save = folder()
            val work = folder()
            try {
                val out = File(save, "v.mp4")
                val workFile = File(work, "v.mp4")
                StreamMuxer.viaWork(out, workFile, 5, finish = step, write = plainJoin)
                assertEquals(want, out.readText())
                assertFalse("the work file goes", workFile.exists())
                assertEquals(emptyList<String>(), leftovers(save))
            } finally {
                save.deleteRecursively()
                work.deleteRecursively()
            }
        }
    }

    /** A join takes minutes: the look at the name before it says nothing about the moment of the rename. */
    @Test fun aFileThatCameToTheNameDuringTheJoinStays() {
        val whole = StreamMuxer.Finisher { _, to -> to.writeText("tagged"); true }
        for (finish in listOf(null, whole)) for (throughWork in listOf(false, true)) {
            val dir = folder()
            try {
                val out = File(dir, "v.mp4")
                val write: (File, Boolean) -> Unit = { dest, _ -> dest.writeText("plain"); out.writeText("theirs") }
                val e = assertThrows(StreamMuxer.MuxException::class.java) {
                    if (throughWork) StreamMuxer.viaWork(out, File(dir, "work.mp4"), 5, finish = finish, write = write)
                    else StreamMuxer.writeDirect(out, finish = finish, write = write)
                }
                assertEquals(M4aRoute.NAME_TAKEN, e.message)
                assertEquals("theirs", out.readText())
                assertEquals(listOf("v.mp4"), dir.list().orEmpty().toList())
            } finally {
                dir.deleteRecursively()
            }
        }
    }

    @Test fun withNoStepTheJoinIsAsBefore() {
        val dir = folder()
        try {
            val out = File(dir, "v.mp4")
            StreamMuxer.writeDirect(out, write = plainJoin)
            assertTrue(out.isFile)
            assertEquals("plain", out.readText())
        } finally {
            dir.deleteRecursively()
        }
    }
}
