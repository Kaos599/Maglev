package com.maglev.engine.storage

import androidx.media3.common.Format
import androidx.media3.muxer.BufferInfo
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.FileOutputStream
import java.nio.ByteBuffer

/**
 * Joining very long videos. A phone gives an app 192 to 512 MB of memory for everything it does, and what a join keeps
 * grows with the number of frames, not with the size of the file: 12 hours at 60 frames a second are 2.6 million
 * pictures and 1.9 million pieces of sound.
 */
class LongJoinTest {
    @get:Rule val tmp = TemporaryFolder()

    private val vp9 = Format.Builder().setSampleMimeType("video/x-vnd.on2.vp9").setWidth(1920).setHeight(1080)
        .setInitializationData(listOf(StreamMuxer.vp9Setup(1920, 1080, 60f))).build()
    private val aac = Format.Builder().setSampleMimeType("audio/mp4a-latm").setSampleRate(44_100).setChannelCount(2)
        .setInitializationData(listOf(byteArrayOf(0x12, 0x10))).build()

    private fun liveBytes(): Long {
        val r = Runtime.getRuntime()
        repeat(3) { System.gc() }
        return r.totalMemory() - r.freeMemory()
    }

    @Test fun twelveHoursAtSixtyFramesNeedNoMoreMemoryThanAShortVideo() {
        val muxer = StreamMuxer.newMuxer(FileOutputStream(tmp.newFile("long.mp4")))
        val v = muxer.addTrack(vp9)
        val a = muxer.addTrack(aac)
        val sample = ByteBuffer.allocate(8)
        val before = liveBytes()
        val end = 12 * 3600 * 1_000_000L
        var frames = 0L
        var sounds = 0L
        while (true) {
            val vt = frames * 1_000_000 / 60
            val at = sounds * 1024 * 1_000_000 / 44_100
            if (vt >= end && at >= end) break
            sample.clear()
            if (vt <= at) {
                muxer.writeSampleData(v, sample, BufferInfo(vt, 8, if (frames % 300 == 0L) 1 else 0))
                frames++
            } else {
                muxer.writeSampleData(a, sample, BufferInfo(at, 8, 1))
                sounds++
            }
        }
        val kept = liveBytes() - before
        muxer.close()
        assertTrue("${frames + sounds} samples keep ${kept / 1024 / 1024} MB", kept < 8L * 1024 * 1024)
    }
}
