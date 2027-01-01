package com.maglev.engine.feeds

import android.content.SharedPreferences
import com.maglev.engine.util.Json
import java.lang.reflect.Proxy
import java.util.concurrent.CancellationException
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class FeedPollCommitTest {
    private val a = FeedSource("a", "https://feed.test/a", "A")
    private val b = FeedSource("b", "https://feed.test/b", "B")
    private val old = FeedItem("Show S01E01", "old", "https://feed.test/old.torrent")
    private val fresh = FeedItem("Show S01E02", "fresh", "https://feed.test/new.torrent")

    @Test fun splitDnsGuidanceSurvivesAnotherFailedFeedAndClearsOnSuccess() {
        val prefs = Preferences()
        val poll = FeedStore.beginPoll(prefs.value)
        val blocked = readFeed { throw com.maglev.engine.util.OwnNetwork.LocalAddress() }
        FeedStore.commitPoll(prefs.value, poll, listOf(
            blocked.observe(poll, a) { true }, poll.observe(b, null) { true },
        )) {}
        val error = prefs.values["lastError"] as String
        assertEquals(true, error.contains("A") && error.contains("IP") && error.contains(".local"))
        assertEquals(null, prefs.values["seen_a"])
        commit(prefs, listOf(Read(a, listOf(old)))) {}
        assertEquals(null, prefs.values["lastError"])
    }

    @Test fun slowerPollCannotForgetAnItemQueuedByCheckNow() {
        val prefs = Preferences()
        val before = Read(a, listOf(old))
        val after = Read(a, listOf(fresh, old))
        commit(prefs, listOf(before)) {}

        // Scheduled check has read A and is waiting for B when Check now completes.
        val scheduled = FeedStore.beginPoll(prefs.value)
        commit(prefs, listOf(after)) {}
        commit(prefs, listOf(before, Read(b, emptyList())), scheduled) {}
        commit(prefs, listOf(after)) {}

        assertEquals(1, JSONArray(prefs.values["pending"] as String).length())
        assertEquals(listOf("a|old", "a|fresh"), JSONArray(prefs.values["seen_a"] as String).let { array -> List(array.length()) { array.getString(it) } })
    }

    @Test fun overlappingFirstReadsOnlySeedTheBaseline() {
        val prefs = Preferences()
        val scheduled = FeedStore.beginPoll(prefs.value)
        val manual = FeedStore.beginPoll(prefs.value)
        val middle = FeedItem("Show S01E00", "middle", "https://feed.test/middle.torrent")
        commit(prefs, listOf(Read(a, listOf(fresh, middle))), manual) {}
        commit(prefs, listOf(Read(a, listOf(middle, old))), scheduled) {}

        assertEquals(null, prefs.values["pending"])
        assertEquals(listOf("a|old", "a|middle", "a|fresh"), JSONArray(prefs.values["seen_a"] as String).let { array -> List(array.length()) { array.getString(it) } })
    }

    @Test fun baselineKeepsTheNewestGuids() {
        val prefs = Preferences()
        val rows = (0..FeedStore.SEEN_CAP).map { old.copy(guid = it.toString()) }
        commit(prefs, listOf(Read(a, rows))) {}
        commit(prefs, listOf(Read(a, rows))) {}

        val seen = JSONArray(prefs.values["seen_a"] as String)
        assertEquals(FeedStore.SEEN_CAP, seen.length())
        assertEquals("a|0", seen.getString(seen.length() - 1))
        assertEquals(null, prefs.values["pending"])
    }

    @Test fun successfulMatchPublishesQueueAndSeenKeysInOneEdit() {
        val prefs = Preferences()
        commit(prefs, listOf(Read(a, listOf(old)))) {}
        prefs.edits.clear()

        commit(prefs, listOf(Read(a, listOf(fresh, old)))) {}

        assertEquals(1, prefs.edits.size)
        assertEquals(setOf("seen_a", "pending", "lastRunAt", "lastError"), prefs.edits.single())
    }

    @Test fun duplicateRowsCanQueueTheUsableLinkOnlyOnce() {
        val prefs = Preferences()
        commit(prefs, listOf(Read(a, listOf(old)))) {}
        val rows = listOf(fresh, fresh, fresh.copy(source = null), old)

        commit(prefs, listOf(Read(a, rows))) {}

        assertEquals(1, JSONArray(prefs.values["pending"] as String).length())
        assertEquals(listOf("a|old", "a|fresh"), JSONArray(prefs.values["seen_a"] as String).let { array -> List(array.length()) { array.getString(it) } })
    }

    @Test fun removedFeedResultLeavesTheCurrentFeedErrorIntact() {
        val prefs = Preferences()
        val oldPoll = FeedStore.beginPoll(prefs.value)
        prefs.setFeeds(listOf(b))
        commit(prefs, listOf(Read(b, null))) {}
        assertEquals("Could not read B.", prefs.values["lastError"])
        val before = prefs.values.toMap()

        commit(prefs, listOf(Read(a, listOf(old))), oldPoll) {}

        assertEquals(before, prefs.values)
    }

    @Test fun disabledAutomationCannotCommitFetchedItems() {
        val prefs = Preferences()
        commit(prefs, listOf(Read(a, listOf(old)))) {}
        val poll = FeedStore.beginPoll(prefs.value)
        prefs.values["config"] = Json.toJson(mapOf("enabled" to false))
        val before = prefs.values.toMap()

        assertEquals(false, commit(prefs, listOf(Read(a, listOf(fresh, old))), poll) {})

        assertEquals(before, prefs.values)
    }

    @Test fun cancellationBeforePublishKeepsQueueAndSeenTogether() {
        val prefs = Preferences()
        commit(prefs, listOf(Read(a, listOf(old)))) {}
        val before = prefs.values.toMap()

        assertThrows(CancellationException::class.java) {
            commit(prefs, listOf(Read(a, listOf(fresh, old)))) {
                if (prefs.preparingEdit) throw CancellationException()
            }
        }

        assertEquals(before, prefs.values)
    }

    private data class Read(val feed: FeedSource, val items: List<FeedItem>?)

    private fun commit(
        prefs: Preferences,
        reads: List<Read>,
        poll: FeedPoll = FeedStore.beginPoll(prefs.value),
        checkActive: () -> Unit,
    ): Boolean = FeedStore.commitPoll(prefs.value, poll, reads.map { (feed, items) ->
        poll.observe(feed, items) { true }
    }, checkActive)

    private inner class Preferences {
        val values = mutableMapOf<String, Any?>()
        val edits = mutableListOf<Set<String>>()

        init {
            setFeeds(listOf(a, b))
        }

        fun setFeeds(feeds: List<FeedSource>) {
            values["config"] = Json.toJson(mapOf(
                "enabled" to true,
                "feeds" to feeds.map { mapOf("id" to it.id, "url" to it.url, "name" to it.name) },
                "rules" to listOf(mapOf("id" to "rule")),
            ))
        }

        var preparingEdit = false
        val value = proxy(SharedPreferences::class.java) { method, args ->
            when (method) {
                "contains" -> values.containsKey(args[0])
                "getString", "getStringSet" -> values[args[0]] ?: args[1]
                "edit" -> editor()
                else -> error("Unexpected preference operation $method")
            }
        }

        private fun editor(): SharedPreferences.Editor {
            preparingEdit = true
            val updates = mutableMapOf<String, Any?>()
            lateinit var edit: SharedPreferences.Editor
            edit = proxy(SharedPreferences.Editor::class.java) { method, args ->
                when (method) {
                    "putString", "putLong" -> {
                        updates[args[0] as String] = args[1]
                        edit
                    }
                    "apply" -> {
                        edits += updates.keys.toSet()
                        values.putAll(updates)
                        preparingEdit = false
                    }
                    else -> error("Unexpected editor operation $method")
                }
            }
            return edit
        }

        private fun <T : Any> proxy(type: Class<T>, invoke: (String, Array<out Any?>) -> Any?): T {
            val result = Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { _, method, args ->
                invoke(method.name, args ?: emptyArray())
            }
            return checkNotNull(type.cast(result))
        }
    }
}
