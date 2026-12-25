package com.maglev.engine.share

import com.maglev.engine.permissions.PermissionHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AccessHoldTest {
    private val link = "https://example.com/a.zip"
    private val magnet = "magnet:?xt=urn:btih:abc"

    @Test fun `the first link waits, and the same one again stays one`() {
        assertEquals(AccessHold.Next.REPLACE, AccessHold.next(null, link))
        assertEquals(AccessHold.Next.REPLACE, AccessHold.next(link, link))
    }

    @Test fun `a second link joins the one that waits`() {
        assertEquals(AccessHold.Next.START_LIST, AccessHold.next(link, magnet))
        assertEquals(AccessHold.Next.ADD_TO_LIST, AccessHold.next(AccessHold.LIST + "share_1", link))
    }

    @Test fun `a tap on a notification or the tile never pushes out a link`() {
        for (page in listOf("maglev://from/tile", "maglev://torrent/ab", "maglev://settings/video-sites?focus=x", "maglev://browse", "maglev://add-torrent"))
            assertEquals(page, AccessHold.Next.KEEP, AccessHold.next(link, page))
    }

    @Test fun `something that is not a plain link takes the place`() {
        for (other in listOf("file:///data/a.torrent", "maglev://share?u=a&u=b", "maglev://add-torrent?source=x"))
            assertEquals(other, AccessHold.Next.REPLACE, AccessHold.next(link, other))
        assertEquals(AccessHold.Next.REPLACE, AccessHold.next("file:///data/a.torrent", link))
    }

    @Test fun `a link that waited for the access has no age limit`() {
        assertTrue(HandoffEntry(link, 1000L, null, 60_000L, kept = true).isFresh(1000L + 30 * 24 * 3_600_000L))
    }

    @Test fun `a phone with no settings page for the access is not held back, until Android changes`() {
        assertEquals("off", PermissionHelper.allFilesAnswer("off", null, "build1"))
        assertEquals("unavailable", PermissionHelper.allFilesAnswer("off", "build1", "build1"))
        assertEquals("off", PermissionHelper.allFilesAnswer("off", "build1", "build2"))
        assertEquals("on", PermissionHelper.allFilesAnswer("on", "build1", "build1"))
    }
}
