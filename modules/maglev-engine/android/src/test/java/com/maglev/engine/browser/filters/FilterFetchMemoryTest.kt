package com.maglev.engine.browser.filters

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class FilterFetchMemoryTest {
    @Test fun stagedDigestMatchesTheBytesWrittenForTextAndAssets() {
        val dest = kotlin.io.path.createTempFile().toFile()
        val text = "a".repeat(8191) + "🚆\r\n日本語\ud800"
        val raw = byteArrayOf(0, 0xff.toByte(), 13, 10)
        try {
            val textHash = FilterFetch.writeHashed(dest) { output ->
                output.bufferedWriter(Charsets.UTF_8).use { it.write(text) }
            }
            assertArrayEquals(text.toByteArray(Charsets.UTF_8), dest.readBytes())
            assertEquals(sha256(dest.readBytes()), textHash)
            val rawHash = FilterFetch.writeHashed(dest) { raw.inputStream().use { i -> i.copyTo(it) } }
            assertArrayEquals(raw, dest.readBytes())
            assertEquals(sha256(raw), rawHash)
        } finally {
            dest.delete()
        }
    }

    private fun sha256(bytes: ByteArray) =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    @Test fun stagedDecodeRequiresTheExactLengthAndHandlesMalformedUtf8() {
        val bytes = byteArrayOf(0x61, 0xff.toByte(), 0xe2.toByte(), 0x82.toByte())
        fun staged(length: Long) = FilterFetch.readCapped(bytes.inputStream(), "host", length, staged = true)
        assertEquals(String(bytes, Charsets.UTF_8), staged(4))
        for (length in listOf(3L, 5L)) {
            try {
                staged(length)
                fail("a staged response changed size")
            } catch (_: java.io.IOException) {
            }
        }
    }

    @Test fun streamingDecodeMatchesUtf8ReplacementEvenAcrossReads() {
        val bytes = byteArrayOf(0x61, 0xe2.toByte(), 0x82.toByte(), 0xac.toByte(), 0xff.toByte(), 0xe2.toByte(), 0x82.toByte())
        val input = object : ByteArrayInputStream(bytes) {
            override fun read(b: ByteArray, off: Int, len: Int): Int = super.read(b, off, minOf(len, 1))
        }
        assertEquals(String(bytes, Charsets.UTF_8), FilterFetch.readCapped(input, "example.org"))
    }

    private fun repeatedBytes(size: Int): InputStream = object : InputStream() {
        var left = size
        override fun read(): Int = if (left-- > 0) 'a'.code else -1
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (left <= 0) return -1
            val n = minOf(left, len)
            java.util.Arrays.fill(b, off, off + n, 'a'.code.toByte())
            left -= n
            return n
        }
    }

    @Test fun byteLimitAppliesBeforeDecoding() {
        for (hint in listOf(-1L, 1L, FilterFetch.MAX_BYTES.toLong())) {
            assertEquals(FilterFetch.MAX_BYTES, FilterFetch.readCapped(repeatedBytes(FilterFetch.MAX_BYTES), "host", hint).length)
        }
        assertEquals("aaa", FilterFetch.readCapped(repeatedBytes(3), "host", FilterFetch.MAX_BYTES.toLong()))
        try {
            FilterFetch.readCapped(repeatedBytes(FilterFetch.MAX_BYTES + 1), "host")
            fail("oversized input was accepted")
        } catch (e: FetchException) {
            assertEquals("LIST_TOO_LARGE", e.code)
            assertEquals("host", e.host)
        }
    }

    @Test fun includesKeepOrderingAndStripNestedAndUnsafePaths() {
        val urls = mutableListOf<String>()
        val text = "first\r\n!#include one.txt\r\n!#include ../bad.txt\r\nlast"
        val result = FilterFetch.expandIncludes(text, "https://example.org/", "example.org", { true }) { url ->
            urls.add(url)
            "sub\n!#include nested.txt\nend"
        }
        assertEquals(listOf("https://example.org/one.txt"), urls)
        assertEquals("first\n! *** one.txt ***\nsub\nend\nlast\n", result)
    }

    @Test fun includeCountAndCombinedByteCapsStayInForce() {
        val calls = AtomicInteger(0)
        val includes = (0..FilterFetch.MAX_INCLUDES).joinToString("\n") { "!#include $it.txt" }
        try {
            FilterFetch.expandIncludes(includes, "https://example.org/", "host", { true }) {
                calls.incrementAndGet()
                "x"
            }
            fail("too many includes")
        } catch (e: FetchException) {
            assertEquals("LIST_TOO_LARGE", e.code)
            // Pre-scan rejects > MAX_INCLUDES before any network request starts.
            assertEquals(0, calls.get())
        }
        try {
            FilterFetch.expandIncludes("!#include a.txt", "https://example.org/", "host", { true }) { "x".repeat(FilterFetch.MAX_BYTES) }
            fail("oversized expanded list")
        } catch (e: FetchException) { assertEquals("LIST_TOO_LARGE", e.code) }
    }

    @Test fun parallelIncludesPreserveDeterministicOrderDeduplicateAndBoundConcurrency() {
        val text = buildString {
            appendLine("header")
            for (i in 0 until 8) appendLine("!#include part-$i.txt")
            // Duplicate include should be fetched once but expanded in both positions.
            appendLine("!#include part-0.txt")
            append("footer")
        }
        val active = AtomicInteger(0)
        val maxActive = AtomicInteger(0)
        val fetchCounts = ConcurrentHashMap<String, AtomicInteger>()
        val result = FilterFetch.expandIncludes(text, "https://example.org/", "example.org", { true }) { url ->
            val name = url.substringAfterLast('/')
            fetchCounts.computeIfAbsent(name) { AtomicInteger(0) }.incrementAndGet()
            val cur = active.incrementAndGet()
            maxActive.accumulateAndGet(cur, ::maxOf)
            try {
                // Reverse latency: earlier parts finish slower than later parts.
                val idx = name.removePrefix("part-").removeSuffix(".txt").toInt()
                Thread.sleep(((8 - idx) * 10L))
                "rule-$idx\n!#include nested-$idx.txt"
            } finally {
                active.decrementAndGet()
            }
        }
        assertTrue("expected parallel include fetches (got maxActive=${maxActive.get()})", maxActive.get() in 2..FilterFetch.MAX_INCLUDE_CONCURRENCY)
        assertEquals(8, fetchCounts.size)
        for (i in 0 until 8) {
            assertEquals("part-$i.txt fetched once", 1, fetchCounts["part-$i.txt"]?.get())
        }
        val expected = buildString {
            append("header\n")
            for (i in 0 until 8) {
                append("! *** part-$i.txt ***\n")
                append("rule-$i\n")
            }
            append("! *** part-0.txt ***\n")
            append("rule-0\n")
            append("footer\n")
        }
        assertEquals(expected, result)
    }

    @Test fun parallelIncludesCancelSiblingsAndPrioritizePolicyBlocked() {
        val text = (0 until 12).joinToString("\n") { "!#include p$it.txt" }
        val started = AtomicInteger(0)
        val allowedFlag = AtomicBoolean(true)
        val firstBatchStarted = CountDownLatch(2)
        try {
            FilterFetch.expandIncludes(text, "https://example.org/", "example.org", { allowedFlag.get() }) { url ->
                val idx = started.incrementAndGet()
                firstBatchStarted.countDown()
                if (url.endsWith("p0.txt")) {
                    firstBatchStarted.await(2, TimeUnit.SECONDS)
                    allowedFlag.set(false)
                    throw FilterFetch.PolicyBlocked()
                }
                if (url.endsWith("p1.txt")) {
                    throw FetchException("NETWORK", "simulated failure", "example.org")
                }
                Thread.sleep(80)
                "ok-$idx"
            }
            fail("PolicyBlocked must abort parallel includes")
        } catch (_: FilterFetch.PolicyBlocked) {
            assertTrue("expected queued includes to be cancelled (started=${started.get()})", started.get() < 12)
        }
    }

    @Test fun parallelIncludesStopRemainingWorkersOnCombinedByteOverflow() {
        val text = (0 until 12).joinToString("\n") { "!#include big$it.txt" }
        val started = AtomicInteger(0)
        val chunk = "a".repeat(FilterFetch.MAX_BYTES / 2 + 1024)
        try {
            FilterFetch.expandIncludes(text, "https://example.org/", "example.org", { true }) {
                started.incrementAndGet()
                Thread.sleep(20)
                chunk
            }
            fail("combined MAX_BYTES overflow must fail")
        } catch (e: FetchException) {
            assertEquals("LIST_TOO_LARGE", e.code)
            assertTrue("expected remaining includes to stop after overflow (started=${started.get()})", started.get() < 12)
        }
    }

    @Test fun pinnedCommitCoalescesConcurrentLookupsAndPreservesCacheRules() {
        val pool = Executors.newCachedThreadPool()
        try {
            val gh = GitHubSource("example/coalesce-repo", "main", "rules.txt")
            val now = 1_700_000_000_000L
            val calls = AtomicInteger(0)
            val gate = CountDownLatch(1)
            val started = CountDownLatch(1)
            val sha = "0123456789abcdef0123456789abcdef01234567"
            val futures = (0 until 6).map {
                pool.submit<String?> {
                    FilterFetch.pinnedCommitWith(gh, now, { true }) { _, _, _ ->
                        calls.incrementAndGet()
                        started.countDown()
                        gate.await(2, TimeUnit.SECONDS)
                        sha
                    }
                }
            }
            assertTrue(started.await(2, TimeUnit.SECONDS))
            Thread.sleep(30)
            gate.countDown()
            for (f in futures) assertEquals(sha, f.get(5, TimeUnit.SECONDS))
            assertEquals("concurrent callers must coalesce to one lookup", 1, calls.get())

            // Cached for 24h: subsequent call does not invoke lookup.
            val cached = FilterFetch.pinnedCommitWith(gh, now + 60_000L, { true }) { _, _, _ ->
                calls.incrementAndGet()
                "should-not-run"
            }
            assertEquals(sha, cached)
            assertEquals(1, calls.get())

            // Failed lookup is cached as null for 1h.
            val failGh = GitHubSource("example/coalesce-fail", "main", "rules.txt")
            val failCalls = AtomicInteger(0)
            try {
                FilterFetch.pinnedCommitWith(failGh, now, { true }) { _, _, _ ->
                    failCalls.incrementAndGet()
                    throw FetchException("NETWORK", "rate limited", "api.github.com")
                }
                fail("expected network failure")
            } catch (_: FetchException) {
            }
            assertNull(FilterFetch.pinnedCommitWith(failGh, now + 10_000L, { true }) { _, _, _ ->
                failCalls.incrementAndGet()
                sha
            })
            assertEquals(1, failCalls.get())

            // PolicyBlocked is never cached.
            val blockedGh = GitHubSource("example/coalesce-blocked", "main", "rules.txt")
            val blockedCalls = AtomicInteger(0)
            try {
                FilterFetch.pinnedCommitWith(blockedGh, now, { false }) { _, _, allowed ->
                    blockedCalls.incrementAndGet()
                    if (!allowed()) throw FilterFetch.PolicyBlocked()
                    sha
                }
                fail("expected PolicyBlocked")
            } catch (_: FilterFetch.PolicyBlocked) {
            }
            val afterUnblock = FilterFetch.pinnedCommitWith(blockedGh, now + 1_000L, { true }) { _, _, _ ->
                blockedCalls.incrementAndGet()
                sha
            }
            assertEquals(sha, afterUnblock)
            assertEquals(2, blockedCalls.get())
        } finally {
            pool.shutdownNow()
        }
    }

    @Test fun parallelDefaultListsAndIncludesAreStrictlyFasterThanSerial() {
        val defaults = FilterCatalog.builtIn.filter { it.bundled && it.refresh }
        assertEquals(8, defaults.size)
        val pool = Executors.newCachedThreadPool()
        val latencyMs = 40L
        val includeCount = 12
        val globalActive = AtomicInteger(0)
        val maxGlobal = AtomicInteger(0)
        val perHostActive = ConcurrentHashMap<String, AtomicInteger>()
        val maxPerHost = AtomicInteger(0)
        val includeActive = AtomicInteger(0)
        val maxInclude = AtomicInteger(0)

        try {
            val startNs = System.nanoTime()
            val batch = FilterFetch.fetchAllBounded(
                items = defaults,
                hostOf = { FilterFetch.hostOf(it.url) ?: "" },
                executor = pool,
                maxGlobal = FilterFetch.MAX_CONCURRENT_LISTS,
                maxPerHost = FilterFetch.MAX_CONCURRENT_PER_HOST,
            ) { list ->
                val host = FilterFetch.hostOf(list.url) ?: ""
                val g = globalActive.incrementAndGet()
                maxGlobal.accumulateAndGet(g, ::maxOf)
                val h = perHostActive.computeIfAbsent(host) { AtomicInteger(0) }.incrementAndGet()
                maxPerHost.accumulateAndGet(h, ::maxOf)
                try {
                    Thread.sleep(latencyMs)
                    if (list.id == "ubo-filters") {
                        val body = (0 until includeCount).joinToString("\n") { "!#include inc-$it.txt" }
                        FilterFetch.expandIncludes(body, "https://ublockorigin.github.io/uAssets/filters/", host, { true }, pool) { url ->
                            val ic = includeActive.incrementAndGet()
                            maxInclude.accumulateAndGet(ic, ::maxOf)
                            try {
                                Thread.sleep(latencyMs)
                                "||${url.substringAfterLast('/')}^"
                            } finally {
                                includeActive.decrementAndGet()
                            }
                        }
                    } else {
                        "||${list.id}.example^"
                    }
                } finally {
                    perHostActive[host]?.decrementAndGet()
                    globalActive.decrementAndGet()
                }
            }
            val outputs = batch.use { defaults.indices.map { i -> batch.futures[i].get(5, TimeUnit.SECONDS) } }
            val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L

            // Serial time would be (8 lists + 12 includes) * 40 ms = 800 ms.
            val serialMs = (defaults.size + includeCount) * latencyMs
            assertTrue(
                "expected bounded parallel execution to beat serial time: elapsed=${elapsedMs}ms, serial=${serialMs}ms",
                elapsedMs < (serialMs * 6) / 10,
            )
            assertTrue("expected global concurrency in 2..4, got ${maxGlobal.get()}", maxGlobal.get() in 2..FilterFetch.MAX_CONCURRENT_LISTS)
            assertTrue("expected per-host concurrency <= 2, got ${maxPerHost.get()}", maxPerHost.get() <= FilterFetch.MAX_CONCURRENT_PER_HOST)
            assertTrue("expected include concurrency in 2..4, got ${maxInclude.get()}", maxInclude.get() in 2..FilterFetch.MAX_INCLUDE_CONCURRENCY)

            // Verify deterministic ordering of both lists and expanded includes.
            assertEquals(defaults.size, outputs.size)
            val uboIndex = defaults.indexOfFirst { it.id == "ubo-filters" }
            val expectedUbo = (0 until includeCount).joinToString("") { i -> "! *** inc-$i.txt ***\n||inc-$i.txt^\n" }
            assertEquals(expectedUbo, outputs[uboIndex])
        } finally {
            pool.shutdownNow()
        }
    }
}
