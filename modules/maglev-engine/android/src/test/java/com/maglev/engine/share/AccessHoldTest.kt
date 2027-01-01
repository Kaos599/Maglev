package com.maglev.engine.share

import com.maglev.engine.permissions.PermissionHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class AccessHoldTest {
    private val link = "https://example.com/a.zip"
    private val magnet = "magnet:?xt=urn:btih:abc"
    private val file = "file:///data/a.torrent"

    @Test fun `everything handed over waits behind what came before`() {
        assertEquals(AccessHold.Next.APPEND, AccessHold.next(emptyList(), link))
        for (other in listOf(file, "maglev://share?u=a&u=b", "maglev://add-torrent?source=x", "maglev://torrent/ab", "maglev://settings/video-sites?focus=x", "maglev-internal-repick:queue"))
            assertEquals(other, AccessHold.Next.APPEND, AccessHold.next(listOf(link), other))
        assertEquals(AccessHold.Next.APPEND, AccessHold.next(listOf(file), link))
    }

    @Test fun `plain links that follow each other become one list to review`() {
        assertEquals(AccessHold.Next.START_LIST, AccessHold.next(listOf(file, link), magnet))
        assertEquals(AccessHold.Next.ADD_TO_LIST, AccessHold.next(listOf(AccessHold.LIST + "share_1"), link))
        assertEquals("a list behind a file is left where it is", AccessHold.Next.APPEND, AccessHold.next(listOf(AccessHold.LIST + "share_1", file), link))
    }

    @Test fun `the same one again, and a tap that only shows Transfers, add nothing`() {
        assertEquals(AccessHold.Next.KEEP, AccessHold.next(listOf(file, link), file))
        for (tap in listOf("maglev://from/tile", "maglev://from/notification")) {
            assertEquals(tap, AccessHold.Next.KEEP, AccessHold.next(listOf(link), tap))
            assertEquals(tap, AccessHold.Next.KEEP, AccessHold.next(emptyList(), tap))
        }
    }

    @Test fun `a full queue says so, and a link can still join a list`() {
        val full = List(AccessHold.MAX) { "file:///data/$it.torrent" }
        assertEquals(AccessHold.Next.FULL, AccessHold.next(full, file))
        assertEquals(AccessHold.Next.FULL, AccessHold.next(full, link))
        assertEquals(AccessHold.Next.ADD_TO_LIST, AccessHold.next(full.drop(1) + (AccessHold.LIST + "share_1"), link))
    }

    @Test fun `a full list survives the next link and the link waits in its own slot`() {
        val list = File.createTempFile("held-list", ".txt")
        try {
            val first = "a".repeat(LinkShare.MAX_BYTES)
            list.writeText(first)
            val waiting = listOf(AccessHold.Item(AccessHold.LIST + "share_1"))
            val next = AccessHold.Item(link, link)
            assertFalse(LinkShare.appendLine(list, link))
            assertEquals(first, list.readText())
            assertEquals(waiting + next, AccessHold.appendSeparately(waiting, next))
            val full = List(AccessHold.MAX - 1) { AccessHold.Item("file:///$it") } + waiting
            assertNull(AccessHold.appendSeparately(full, next))
            assertNull(AccessHold.appendSeparately(full.dropLast(1) + AccessHold.Item(magnet), next))
        } finally {
            list.delete()
        }
    }

    @Test fun `list growth counts UTF-8 bytes including the newline and permits an exact fit`() {
        val list = File.createTempFile("held-list", ".txt")
        try {
            val entry = "https://example.com/é"
            val remaining = entry.toByteArray().size + 1
            list.writeText("a".repeat(LinkShare.MAX_BYTES - remaining + 1))
            assertFalse(LinkShare.appendLine(list, entry))
            list.writeText("a".repeat(LinkShare.MAX_BYTES - remaining))
            assertTrue(LinkShare.appendLine(list, entry))
            assertEquals(LinkShare.MAX_BYTES.toLong(), list.length())
            assertTrue(list.readText().endsWith("\n" + entry))
        } finally {
            list.delete()
        }
    }

    @Test fun `failed enqueue or carry restores preferences before a retry checks for duplicates`() {
        for (before in listOf(null, "previous queue")) {
            var memory = before
            val attempts = mutableListOf<String?>()
            assertFalse(commitHeldQueue(memory, "pending") { next ->
                memory = next
                attempts += next
                false
            })
            assertEquals(listOf("pending", before), attempts)
            assertEquals(before, memory)
            assertTrue(commitHeldQueue(memory, "pending") { next ->
                memory = next
                true
            })
            assertEquals("pending", memory)
        }
    }

    @Test fun `they come out in the order they went in`() {
        val items = listOf(AccessHold.Item(file), AccessHold.Item(link, link))
        assertEquals(AccessHold.Item(file) to listOf(AccessHold.Item(link, link)), AccessHold.pop(items))
        assertNull(AccessHold.pop(emptyList()).first)
    }

    @Test fun `files shared together come out one at a time, and the rest stay on disk`() {
        val (first, rest) = AccessHold.pop(listOf(AccessHold.Item("maglev://share?u=a&u=b&u=c"), AccessHold.Item(link)))
        assertEquals("maglev://share?u=a", first?.link)
        assertEquals(listOf("maglev://share?u=b&u=c", link), rest.map { it.link })
        assertEquals("maglev://share?u=c" to emptyList<AccessHold.Item>(), AccessHold.pop(listOf(AccessHold.Item("maglev://share?u=c"))).let { it.first?.link to it.second })
    }

    @Test fun `only two pages Android says are not there count as none`() {
        assertTrue(PermissionHelper.neitherPageExists(listOf(true, true)))
        assertFalse(PermissionHelper.neitherPageExists(listOf(true, false)))
        assertFalse(PermissionHelper.neitherPageExists(listOf(false, false)))
        assertFalse(PermissionHelper.neitherPageExists(emptyList()))
    }

    @Test fun `a phone with no settings page for the access is not held back, until Android changes`() {
        assertEquals("off", PermissionHelper.allFilesAnswer("off", null, "build1"))
        assertEquals("unavailable", PermissionHelper.allFilesAnswer("off", "build1", "build1"))
        assertEquals("off", PermissionHelper.allFilesAnswer("off", "build1", "build2"))
        assertEquals("on", PermissionHelper.allFilesAnswer("on", "build1", "build1"))
        assertTrue(AccessHold.MAX >= 10)
    }
}
