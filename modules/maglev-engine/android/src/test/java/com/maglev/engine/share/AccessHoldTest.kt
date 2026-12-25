package com.maglev.engine.share

import com.maglev.engine.permissions.PermissionHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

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

    @Test fun `one that was handed out waits until its page was on the screen`() {
        val two = AccessHold.Item("maglev://share?u=a&u=b")
        val items = listOf(two, AccessHold.Item(link))
        assertEquals("a new start hands the same one out again", items, AccessHold.afterShown(items, null))
        val second = AccessHold.afterShown(items, AccessHold.pop(items).first!!.link)
        assertEquals(listOf("maglev://share?u=b", link), second.map { it.link })
        val third = AccessHold.afterShown(second, AccessHold.pop(second).first!!.link)
        assertEquals(listOf(link), third.map { it.link })
        assertEquals(emptyList<AccessHold.Item>(), AccessHold.afterShown(third, link))
        assertEquals("what is first now was never handed out", items, AccessHold.afterShown(items, link))
        assertEquals(emptyList<AccessHold.Item>(), AccessHold.afterShown(emptyList(), link))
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
