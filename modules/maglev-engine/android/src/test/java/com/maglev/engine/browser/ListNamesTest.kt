package com.maglev.engine.browser

import com.maglev.engine.browser.filters.ListNames
import org.junit.Assert.assertEquals
import org.junit.Test

class ListNamesTest {
    private var engine = 1L
    private val searched = ArrayList<String>()

    private fun ListNames.ask(host: String, list: String? = "easylist") = of(host, { engine }) {
        searched.add(it)
        list
    }

    // A page often has hundreds of blocked requests on one host, and each search reads every list on the phone.
    @Test fun aHostIsSearchedForOnce() {
        val names = ListNames(max = 8)
        repeat(300) { assertEquals("easylist", names.ask("ads.example")) }
        assertEquals(listOf("ads.example"), searched)
    }

    @Test fun aHostNoListNamesIsNotSearchedForAgainEither() {
        val names = ListNames(max = 8)
        repeat(3) { assertEquals(ListNames.UNKNOWN, names.ask("ads.example", list = null)) }
        assertEquals(1, searched.size)
    }

    @Test fun newListsAreSearchedAnew() {
        val names = ListNames(max = 8)
        names.ask("ads.example")
        engine = 2L
        assertEquals("easyprivacy", names.ask("ads.example", list = "easyprivacy"))
        assertEquals(2, searched.size)
    }

    @Test fun anAnswerFromListsThatChangedDuringTheSearchIsNotKept() {
        val names = ListNames(max = 8)
        val old = names.of("ads.example", { engine }) {
            engine = 2L
            "easylist"
        }
        assertEquals("easylist", old)
        assertEquals("easyprivacy", names.ask("ads.example", list = "easyprivacy"))
    }

    @Test fun onlyTheNewestHostsAreKept() {
        val names = ListNames(max = 2)
        for (host in listOf("a.example", "b.example", "a.example", "c.example")) names.ask(host)
        searched.clear()
        names.ask("a.example")
        names.ask("c.example")
        assertEquals(emptyList<String>(), searched)
        names.ask("b.example")
        assertEquals(listOf("b.example"), searched)
    }
}
