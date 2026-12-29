package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TabPicturesTest {
    @Test fun privatePicturesAreScopedToTheSessionEvenWhenSleeping() {
        val open = mutableSetOf("session1", "session2")
        val shelf = PictureShelf<String>(10, open::contains) { it.length }
        shelf.put("regular", "a", "site", "a")
        shelf.put("private", "b", "site", "b", "session1")
        shelf.put("other", "c", "site", "c", "session2")
        assertEquals("b", shelf.find("private", "b", "", true))
        assertEquals("b", shelf.find("private", "", "site", true))
        assertEquals(null, shelf.find("private", "", "site"))
        assertEquals(null, shelf.find("regular", "a", "", true))
        open.remove("session1")
        assertEquals(null, shelf.find("private", "b", "", true))
        shelf.endSession("session1")
        shelf.put("other", "late", "site", "late", "session1")
        assertEquals("c", shelf.find("other", "c", "", true))
        assertEquals("a", shelf.find("regular", "a", ""))
        open.add("session1")
        assertEquals(null, shelf.find("private", "", "site", true))
    }

    @Test fun shelfKeepsOnlyTheDrawnPageOfAnOpenTab() {
        val shelf = PictureShelf<String>(10) { it.length }
        shelf.put("a", "doc1", "https://a.test/", "aaaa")
        assertEquals("aaaa", shelf.find("a", "doc1", ""))
        assertEquals("a sleeping tab at the same address", "aaaa", shelf.find("a", "", "https://a.test/"))
        assertEquals(null, shelf.find("a", "doc2", "https://a.test/"))
        assertEquals(null, shelf.find("a", "", "https://a.test/next"))
        assertEquals(null, shelf.find("b", "doc1", "https://a.test/"))
        shelf.retain(listOf("b"))
        assertTrue("closed", shelf.isEmpty())
    }

    @Test fun shelfStaysWithinItsLimit() {
        val shelf = PictureShelf<String>(10) { it.length }
        shelf.put("a", "1", "a", "aaaa")
        shelf.put("b", "2", "b", "bbbb")
        shelf.find("a", "1", "")
        shelf.put("c", "3", "c", "cccc")
        assertEquals("least recently used goes", null, shelf.find("b", "2", ""))
        assertEquals("aaaa", shelf.find("a", "1", ""))
        shelf.put("a", "4", "a", "aaaaaa")
        assertEquals("replaced, not counted twice", "cccc", shelf.find("c", "3", ""))
        shelf.put("d", "5", "d", "d".repeat(11))
        assertEquals(null, shelf.find("d", "5", ""))
        shelf.clear()
        assertTrue(shelf.isEmpty())
    }
}
