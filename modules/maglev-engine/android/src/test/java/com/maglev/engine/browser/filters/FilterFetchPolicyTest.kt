package com.maglev.engine.browser.filters

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.fail
import org.junit.Test

class FilterFetchPolicyTest {
    @Test fun aBlockedPinIsNeitherCachedNorRetriedOnTheDirectHost() {
        val source = GitHubSource("example/blocked", "main", "rules.txt")
        val list = FilterList("blocked", "https://example.org/rules.txt", "standard", false, source, 1, pinnedFirst = true)
        val dest = kotlin.io.path.createTempFile().toFile()
        dest.delete()
        var decisions = 0
        try {
            repeat(2) {
                try {
                    FilterFetch.fetch(list, null, dest, haveCopy = false, user = true) {
                        decisions++
                        false
                    }
                    fail("A blocked lookup must stop the update")
                } catch (_: FilterFetch.PolicyBlocked) {
                    assertEquals(it + 1, decisions)
                    assertFalse(dest.exists())
                }
            }
        } finally {
            dest.delete()
        }
    }

    @Test(expected = FilterFetch.PolicyBlocked::class)
    fun aBlockedDirectRequestDoesNotFallBackToGithub() {
        val source = GitHubSource("example/direct", "main", "rules.txt")
        val list = FilterList("direct", "https://example.org/rules.txt", "standard", false, source, 1)
        val dest = kotlin.io.path.createTempFile().toFile()
        dest.delete()
        var checked = false
        try {
            FilterFetch.fetch(list, null, dest) {
                check(!checked)
                checked = true
                false
            }
        } finally {
            dest.delete()
        }
    }
}
