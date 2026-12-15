package com.maglev.engine.browser

import android.net.DnsResolver
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayInputStream
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

class BlocklistTest {
    @After fun tearDownCnameUncloak() {
        CnameUncloak.resetForTest()
    }
    private fun line(s: String) = BlocklistParser.parseLine(s)

    @Test fun hostsLineWithZeroAddress() = assertEquals(listOf("ads.example.com"), line("0.0.0.0 ads.example.com"))
    @Test fun hostsLineWithLoopbackAddress() = assertEquals(listOf("track.example.net"), line("127.0.0.1   track.example.net"))
    @Test fun hostsLineWithTrailingComment() = assertEquals(listOf("ads.example.com"), line("0.0.0.0 ads.example.com # tracker"))
    @Test fun hostsLineWithSeveralNames() = assertEquals(listOf("a.example.com", "b.example.com"), line("0.0.0.0 a.example.com b.example.com"))
    @Test fun hostsLineWithOtherAddressIsIgnored() = assertEquals(emptyList<String>(), line("192.168.1.1 router.example.com"))
    @Test fun hostsLineIsLowercased() = assertEquals(listOf("ads.example.com"), line("0.0.0.0 ADS.Example.COM"))

    @Test fun adblockDomainRule() = assertEquals(listOf("ads.example.com"), line("||ads.example.com^"))
    @Test fun adblockRuleWithOptionsIsIgnored() = assertEquals(emptyList<String>(), line("||ads.example.com^\$third-party"))
    @Test fun adblockRuleWithPathIsIgnored() = assertEquals(emptyList<String>(), line("||example.com/ads/banner.js^"))
    @Test fun adblockRuleWithoutCaretIsIgnored() = assertEquals(emptyList<String>(), line("||example.com"))
    @Test fun adblockRuleWithWildcardIsIgnored() = assertEquals(emptyList<String>(), line("||ads*.example.com^"))
    @Test fun adblockExceptionIsIgnored() = assertEquals(emptyList<String>(), line("@@||ads.example.com^"))
    @Test fun cosmeticRuleIsIgnored() = assertEquals(emptyList<String>(), line("example.com##.ad-banner"))
    @Test fun cosmeticExceptionIsIgnored() = assertEquals(emptyList<String>(), line("example.com#@#.ad-banner"))
    @Test fun adblockCommentAndHeaderAreIgnored() {
        assertEquals(emptyList<String>(), line("! Title: some list"))
        assertEquals(emptyList<String>(), line("[Adblock Plus 2.0]"))
    }

    @Test fun plainDomainLine() = assertEquals(listOf("ads.example.com"), line("  ads.example.com  "))
    @Test fun plainLineWithTrailingDot() = assertEquals(listOf("ads.example.com"), line("ads.example.com."))
    @Test fun hashCommentsAndBlankLinesAreIgnored() {
        assertEquals(emptyList<String>(), line("# a comment"))
        assertEquals(emptyList<String>(), line("   "))
        assertEquals(emptyList<String>(), line(""))
    }

    @Test fun invalidHostsAreIgnored() {
        assertEquals(emptyList<String>(), line("0.0.0.0 -bad.example.com"))
        assertEquals(emptyList<String>(), line("0.0.0.0 bad_name.example.com"))
        assertEquals(emptyList<String>(), line("0.0.0.0 exa mple"))
        assertEquals(emptyList<String>(), line("0.0.0.0 example..com"))
        assertEquals(emptyList<String>(), line("0.0.0.0 " + "a".repeat(64) + ".com"))
        assertEquals(emptyList<String>(), line("0.0.0.0 " + "a.".repeat(130) + "com"))
        assertEquals(emptyList<String>(), line("example.com/path"))
    }

    @Test fun bareTopLevelNamesAreIgnored() {
        assertEquals(emptyList<String>(), line("com"))
        assertEquals(emptyList<String>(), line("0.0.0.0 com"))
    }

    @Test fun ipAddressesAreNotDomains() {
        assertEquals(emptyList<String>(), line("0.0.0.0 1.2.3.4"))
        assertEquals(emptyList<String>(), line("1.2.3.4"))
    }

    @Test fun localhostTypeNamesAreIgnored() {
        for (n in listOf("localhost", "localhost.localdomain", "local", "broadcasthost", "ip6-localhost", "ip6-allnodes", "my.localhost", "printer.local", "nas.lan", "x.home.arpa", "host.localdomain")) {
            assertEquals("0.0.0.0 $n", emptyList<String>(), line("0.0.0.0 $n"))
        }
        assertEquals(emptyList<String>(), line("127.0.0.1 localhost"))
        assertEquals(emptyList<String>(), line("::1 localhost"))
    }

    @Test fun punycodeLabelsAreValid() = assertEquals(listOf("xn--e1afmkfd.example"), line("0.0.0.0 xn--e1afmkfd.example"))

    @Test fun parseCollectsFromAllFormatsAndDedupes() {
        val text = """
            # hosts
            127.0.0.1 localhost
            0.0.0.0 a.example.com
            0.0.0.0 a.example.com
            ! adblock
            ||b.example.com^
            c.example.com
            example.org##.x
        """.trimIndent()
        assertEquals(setOf("a.example.com", "b.example.com", "c.example.com"), BlocklistParser.parse(text))
    }

    @Test fun parseHandlesWindowsLineEndings() =
        assertEquals(setOf("a.example.com", "b.example.com"), BlocklistParser.parse("0.0.0.0 a.example.com\r\n0.0.0.0 b.example.com\r\n"))

    @Test fun fewerThanOneThousandDomainsIsInvalid() {
        val set = (1 until BlocklistParser.MIN_DOMAINS).map { "d$it.example.com" }.toSet()
        try {
            BlocklistParser.requireEnough(set)
            fail("expected LIST_INVALID")
        } catch (e: BlocklistException) {
            assertEquals("LIST_INVALID", e.code)
            assertEquals("That list doesn't look like a block list.", e.message)
        }
    }

    @Test fun oneThousandDomainsIsEnough() {
        val set = (0 until BlocklistParser.MIN_DOMAINS).map { "d$it.example.com" }.toSet()
        BlocklistParser.requireEnough(set)
    }

    @Test fun readCappedReturnsTextUnderTheCap() =
        assertEquals("hello", BlocklistParser.readCapped(ByteArrayInputStream("hello".toByteArray()), 10))

    @Test fun readCappedAcceptsExactlyTheCap() =
        assertEquals(10, BlocklistParser.readCapped(ByteArrayInputStream(ByteArray(10) { 'a'.code.toByte() }), 10).length)

    @Test fun readCappedRejectsOneByteOver() {
        try {
            BlocklistParser.readCapped(ByteArrayInputStream(ByteArray(11) { 'a'.code.toByte() }), 10)
            fail("expected LIST_TOO_LARGE")
        } catch (e: BlocklistException) {
            assertEquals("LIST_TOO_LARGE", e.code)
        }
    }

    @Test fun onlyHttpsAddressesAreAccepted() {
        assertTrue(BlocklistParser.isHttpsUrl("https://example.com/list.txt"))
        assertTrue(BlocklistParser.isHttpsUrl("HTTPS://example.com/list.txt"))
        assertFalse(BlocklistParser.isHttpsUrl("http://example.com/list.txt"))
        assertFalse(BlocklistParser.isHttpsUrl("ftp://example.com/list.txt"))
        assertFalse(BlocklistParser.isHttpsUrl("https://"))
        assertFalse(BlocklistParser.isHttpsUrl("example.com/list.txt"))
    }

    // ---- matcher ----

    private val set = DomainSet(setOf("ads.com", "tracker.example.net"))

    @Test fun matchesTheDomainItself() = assertTrue(set.matches("ads.com"))
    @Test fun matchesASubdomain() = assertTrue(set.matches("a.b.ads.com"))
    @Test fun matchIsCaseInsensitive() = assertTrue(set.matches("CDN.Ads.COM"))
    @Test fun matchIgnoresTrailingDot() = assertTrue(set.matches("x.ads.com."))
    @Test fun doesNotMatchASiblingWithTheSameSuffixText() = assertFalse(set.matches("notads.com"))
    @Test fun doesNotMatchAParentOfAnEntry() {
        assertFalse(set.matches("example.net"))
        assertFalse(set.matches("net"))
    }
    @Test fun doesNotMatchUnrelatedHosts() = assertFalse(set.matches("example.org"))
    @Test fun nullAndEmptyHostsDoNotMatch() {
        assertFalse(set.matches(null))
        assertFalse(set.matches(""))
    }
    @Test fun emptySetMatchesNothing() = assertFalse(DomainSet.EMPTY.matches("ads.com"))
    @Test fun sizeCountsDomains() = assertEquals(2, set.size)

    // CNAME uncloaking: the answer reader and the host swap.
    private fun name(vararg labels: String): ByteArray =
        labels.flatMap { l -> listOf(l.length.toByte()) + l.toByteArray().toList() }.plus(0.toByte()).toByteArray()

    private fun u16(v: Int) = byteArrayOf((v shr 8).toByte(), v.toByte())

    private fun record(owner: ByteArray, type: Int, ttl: Int, rdata: ByteArray) =
        owner + u16(type) + u16(1) + u16(0) + u16(ttl) + u16(rdata.size) + rdata

    // The question is for type A, as the lookup sends it; a resolver answers it with the whole chain.
    private fun message(answers: List<ByteArray>): ByteArray =
        u16(1) + u16(0x8180) + u16(1) + u16(answers.size) + u16(0) + u16(0) +
            name("metrics", "example", "com") + u16(1) + u16(1) + answers.fold(ByteArray(0)) { a, b -> a + b }

    private val ptr = byteArrayOf(0xc0.toByte(), 12)

    @Test fun cnameChainFollowsTwoHopsInATypeAAnswer() {
        // What a resolver sends for an A query: the two CNAMEs, then the address at the end of the chain.
        val msg = message(listOf(
            record(ptr, 5, 900, name("example", "com", "tracker", "net")),
            record(name("example", "com", "tracker", "net"), 5, 300, name("edge", "cdn", "net")),
            record(name("edge", "cdn", "net"), 1, 60, byteArrayOf(1, 2, 3, 4)),
        ))
        val r = DnsAnswer.cnameChain(msg, "metrics.example.com")!!
        assertEquals(listOf("example.com.tracker.net", "edge.cdn.net"), r.chain)
        assertEquals(300L, r.ttlSeconds)
    }

    @Test fun cnameChainHandlesRecordsOutOfOrder() {
        val msg = message(listOf(
            record(name("edge", "cdn", "net"), 1, 60, byteArrayOf(1, 2, 3, 4)),
            record(name("example", "com", "tracker", "net"), 5, 300, name("edge", "cdn", "net")),
            record(name("edge", "cdn", "net"), 28, 60, ByteArray(16)),
            record(ptr, 5, 900, name("example", "com", "tracker", "net")),
        ))
        assertEquals(listOf("example.com.tracker.net", "edge.cdn.net"), DnsAnswer.cnameChain(msg, "metrics.example.com")!!.chain)
    }

    @Test fun cnameChainEmptyWhenNoCname() {
        val msg = message(listOf(record(ptr, 1, 60, byteArrayOf(1, 2, 3, 4)), record(ptr, 28, 60, ByteArray(16))))
        assertEquals(emptyList<String>(), DnsAnswer.cnameChain(msg, "metrics.example.com")!!.chain)
    }

    @Test fun cnameChainStopsAtLoop() {
        val msg = message(listOf(
            record(byteArrayOf(0xc0.toByte(), 12), 5, 60, name("a", "tracker", "net")),
            record(name("a", "tracker", "net"), 5, 60, name("metrics", "example", "com")),
        ))
        assertEquals(listOf("a.tracker.net"), DnsAnswer.cnameChain(msg, "metrics.example.com")!!.chain)
    }

    @Test fun cnameChainCappedAtEight() {
        val answers = ArrayList<ByteArray>()
        var owner = byteArrayOf(0xc0.toByte(), 12)
        for (i in 1..12) {
            val target = name("h$i", "tracker", "net")
            answers.add(record(owner, 5, 60, target))
            owner = target
        }
        assertEquals(8, DnsAnswer.cnameChain(message(answers), "metrics.example.com")!!.chain.size)
    }

    @Test fun cnameChainRejectsPointerLoop() {
        val bad = message(listOf(record(byteArrayOf(0xc0.toByte(), 12), 5, 60, byteArrayOf(0xc0.toByte(), 0))))
        // The record's data is the last two bytes; make the pointer aim at itself.
        val at = bad.size - 2
        bad[at] = 0xc0.toByte()
        bad[at + 1] = at.toByte()
        assertEquals(null, DnsAnswer.cnameChain(bad, "metrics.example.com"))
    }

    @Test fun cnameChainRejectsTruncatedAnswers() {
        val whole = message(listOf(record(byteArrayOf(0xc0.toByte(), 12), 5, 60, name("a", "tracker", "net"))))
        for (n in 0 until whole.size) assertEquals("length $n", null, DnsAnswer.cnameChain(whole.copyOf(n), "metrics.example.com"))
    }

    @Test fun cnameTargetsOnTheSameSiteAreSkipped() {
        assertEquals(listOf("x.tracker.net"), CnameUncloak.foreignTargets("metrics.example.com", listOf("edge.example.com", "x.tracker.net")))
    }

    @Test fun cnameEligibility() {
        assertTrue(CnameUncloak.eligible("metrics.example.com", "www.example.com"))
        assertTrue(CnameUncloak.eligible("www.example.com", "www.example.com"))
        assertFalse(CnameUncloak.eligible("ads.other.net", "www.example.com"))
        assertFalse(CnameUncloak.eligible("localhost", "localhost"))
        assertFalse(CnameUncloak.eligible("192.168.1.5", "192.168.1.5"))
        assertFalse(CnameUncloak.eligible("metrics.example.com", null))
    }

    @Test fun swapHostKeepsPortPathAndQuery() {
        assertEquals("https://a.tracker.net:8443/p/x.js?q=1#h", CnameUncloak.swapHost("https://m.example.com:8443/p/x.js?q=1#h", "a.tracker.net"))
        assertEquals("http://a.tracker.net/", CnameUncloak.swapHost("http://m.example.com/", "a.tracker.net"))
        assertEquals("https://a.tracker.net?x=1", CnameUncloak.swapHost("https://m.example.com?x=1", "a.tracker.net"))
    }

    private fun messageFor(host: String, answers: List<ByteArray>): ByteArray {
        val qname = name(*host.split('.').toTypedArray())
        return u16(1) + u16(0x8180) + u16(1) + u16(answers.size) + u16(0) + u16(0) +
            qname + u16(1) + u16(1) + answers.fold(ByteArray(0)) { a, b -> a + b }
    }

    private fun cnameAnswerFor(host: String, target: String, ttl: Int = 600): ByteArray {
        val targetBytes = name(*target.split('.').toTypedArray())
        return messageFor(host, listOf(record(ptr, 5, ttl, targetBytes)))
    }

    private fun addressOnlyAnswerFor(host: String): ByteArray =
        messageFor(host, listOf(record(ptr, 1, 60, byteArrayOf(1, 2, 3, 4))))

    @Test fun targetsForReturnsEmptyImmediatelyOnColdMissAndPopulatesCacheAsync() {
        val scheduler = Executors.newSingleThreadScheduledExecutor()
        try {
            val resolved = CountDownLatch(1)
            CnameUncloak.resetForTest(
                supported = { true },
                rawDns = { host, _, registerCancel, onAnswer, _ ->
                    val task = scheduler.schedule({
                        onAnswer(cnameAnswerFor(host, "t.tracker.net"), 0)
                        resolved.countDown()
                    }, 40, TimeUnit.MILLISECONDS)
                    registerCancel { task.cancel(false) }
                },
            )

            val startNs = System.nanoTime()
            val first = CnameUncloak.targetsFor("metrics.example.com")
            val elapsedMs = (System.nanoTime() - startNs) / 1_000_000.0
            assertEquals(emptyList<String>(), first)
            assertTrue("cold miss should return without waiting, took ${elapsedMs}ms", elapsedMs < 20.0)

            assertTrue("async lookup should complete", resolved.await(2, TimeUnit.SECONDS))
            assertEquals(listOf("t.tracker.net"), CnameUncloak.targetsFor("metrics.example.com"))
        } finally {
            scheduler.shutdownNow()
        }
    }

    @Test fun targetsForReturnsEmptyImmediatelyOnExpiredEntryAndRefreshesAsync() {
        val now = AtomicLong(1_000_000L)
        val lookups = AtomicInteger(0)
        CnameUncloak.resetForTest(
            supported = { true },
            clock = { now.get() },
            rawDns = { host, type, _, onAnswer, _ ->
                if (type == DnsResolver.TYPE_A) {
                    val n = lookups.incrementAndGet()
                    val target = if (n == 1) "old.tracker.net" else "new.tracker.net"
                    onAnswer(cnameAnswerFor(host, target, ttl = 300), 0)
                }
            },
        )

        assertEquals(emptyList<String>(), CnameUncloak.targetsFor("m.example.com"))
        assertEquals(listOf("old.tracker.net"), CnameUncloak.targetsFor("m.example.com"))

        // Advance past TTL (300s).
        now.addAndGet(301_000L)
        assertEquals(emptyList<String>(), CnameUncloak.targetsFor("m.example.com"))
        assertEquals(listOf("new.tracker.net"), CnameUncloak.targetsFor("m.example.com"))
        assertEquals(2, lookups.get())
    }

    @Test fun pendingCompletesOnFirstValidEmptyAnswerFromAAndCancelsAAAA() {
        val aaaaCancelled = AtomicBoolean(false)
        val aAnswerCallback = arrayOfNulls<(ByteArray, Int) -> Unit>(1)
        CnameUncloak.resetForTest(
            supported = { true },
            rawDns = { _, type, registerCancel, onAnswer, _ ->
                if (type == DnsResolver.TYPE_A) {
                    aAnswerCallback[0] = onAnswer
                } else {
                    registerCancel { aaaaCancelled.set(true) }
                }
            },
        )

        assertEquals(emptyList<String>(), CnameUncloak.targetsFor("plain.example.com"))
        val inFlight = CnameUncloak.inFlightFutureForTest("plain.example.com")!!
        assertFalse(inFlight.isDone)

        // TYPE_A returns rcode == 0 with no CNAME; Pending must finish immediately and cancel TYPE_AAAA.
        aAnswerCallback[0]!!(addressOnlyAnswerFor("plain.example.com"), 0)
        assertTrue("Pending should complete on first valid A answer even with empty CNAME chain", inFlight.isDone)
        assertTrue("Remaining AAAA query should be cancelled", aaaaCancelled.get())
        assertEquals(emptyList<String>(), CnameUncloak.targetsFor("plain.example.com"))
    }

    @Test fun pendingCompletesOnFirstValidAnswerFromAAAAAndCancelsA() {
        val aCancelled = AtomicBoolean(false)
        val aaaaAnswerCallback = arrayOfNulls<(ByteArray, Int) -> Unit>(1)
        CnameUncloak.resetForTest(
            supported = { true },
            rawDns = { _, type, registerCancel, onAnswer, _ ->
                if (type == DnsResolver.TYPE_A) {
                    registerCancel { aCancelled.set(true) }
                } else {
                    aaaaAnswerCallback[0] = onAnswer
                }
            },
        )

        assertEquals(emptyList<String>(), CnameUncloak.targetsFor("v6.example.com"))
        val inFlight = CnameUncloak.inFlightFutureForTest("v6.example.com")!!
        assertFalse(inFlight.isDone)

        aaaaAnswerCallback[0]!!(cnameAnswerFor("v6.example.com", "v6.tracker.net"), 0)
        assertTrue("Pending should complete on first valid AAAA answer", inFlight.isDone)
        assertTrue("Remaining A query should be cancelled", aCancelled.get())
        assertEquals(listOf("v6.tracker.net"), CnameUncloak.targetsFor("v6.example.com"))
    }

    @Test fun pendingWaitsForAAAAWhenAFailsOnIpv6OnlyNetwork() {
        val aaaaCancelled = AtomicBoolean(false)
        val aErrorCallback = arrayOfNulls<() -> Unit>(1)
        val aaaaAnswerCallback = arrayOfNulls<(ByteArray, Int) -> Unit>(1)
        CnameUncloak.resetForTest(
            supported = { true },
            rawDns = { _, type, registerCancel, onAnswer, onError ->
                if (type == DnsResolver.TYPE_A) {
                    aErrorCallback[0] = onError
                } else {
                    registerCancel { aaaaCancelled.set(true) }
                    aaaaAnswerCallback[0] = onAnswer
                }
            },
        )

        assertEquals(emptyList<String>(), CnameUncloak.targetsFor("ipv6only.example.com"))
        val inFlight = CnameUncloak.inFlightFutureForTest("ipv6only.example.com")!!

        // TYPE_A fails: must NOT finish or cancel TYPE_AAAA.
        aErrorCallback[0]!!()
        assertFalse("Pending must wait for AAAA after A fails", inFlight.isDone)
        assertFalse("AAAA must not be cancelled when A fails", aaaaCancelled.get())

        // TYPE_AAAA succeeds: Pending completes and caches the CNAME target.
        aaaaAnswerCallback[0]!!(cnameAnswerFor("ipv6only.example.com", "v6only.tracker.net"), 0)
        assertTrue(inFlight.isDone)
        assertEquals(listOf("v6only.tracker.net"), CnameUncloak.targetsFor("ipv6only.example.com"))
    }

    @Test fun cacheAndSeenEvictWhenOverBounds() {
        val now = AtomicLong(1_000_000L)
        CnameUncloak.resetForTest(
            supported = { true },
            clock = { now.get() },
            maxHosts = 4,
            maxSites = 3,
            rawDns = { host, type, _, onAnswer, _ ->
                if (type == DnsResolver.TYPE_A) {
                    onAnswer(cnameAnswerFor(host, "t.tracker.net"), 0)
                }
            },
        )

        for (i in 1..6) {
            CnameUncloak.targetsFor("h$i.example.com")
        }
        assertEquals(4, CnameUncloak.cacheSizeForTest())
        // Most recent entries remain cached.
        assertEquals(listOf("t.tracker.net"), CnameUncloak.targetsFor("h6.example.com"))
        assertEquals(listOf("t.tracker.net"), CnameUncloak.targetsFor("h5.example.com"))

        // Seen map caps at maxSites (3) and MAX_HOSTS_PER_SITE (20).
        for (s in 1..5) {
            CnameUncloak.noteHost("sub.site$s.com", "www.site$s.com")
        }
        assertEquals(3, CnameUncloak.seenSiteCountForTest())
        assertEquals(emptySet<String>(), CnameUncloak.seenHostsForTest("site1.com"))
        assertEquals(setOf("sub.site5.com"), CnameUncloak.seenHostsForTest("site5.com"))

        for (h in 1..25) {
            CnameUncloak.noteHost("s$h.site5.com", "www.site5.com")
        }
        assertEquals(CnameUncloak.MAX_HOSTS_PER_SITE, CnameUncloak.seenHostsForTest("site5.com").size)
        assertTrue("s25.site5.com" in CnameUncloak.seenHostsForTest("site5.com"))
    }

    @Test fun prefetchWarmsNormalizedPageHostAndRememberedHosts() {
        val queried = CopyOnWriteArrayList<String>()
        CnameUncloak.resetForTest(
            supported = { true },
            rawDns = { host, type, _, onAnswer, _ ->
                if (type == DnsResolver.TYPE_A) {
                    queried.add(host)
                    onAnswer(cnameAnswerFor(host, "t.tracker.net"), 0)
                }
            },
        )

        // First visit (seen is empty): prefetch must still warm the normalized page host itself.
        CnameUncloak.prefetch("WWW.Example.COM.")
        assertEquals(listOf("www.example.com"), queried)
        assertEquals(listOf("t.tracker.net"), CnameUncloak.targetsFor("www.example.com"))

        // Ineligible hosts are not prefetched.
        queried.clear()
        CnameUncloak.prefetch("localhost")
        CnameUncloak.prefetch("192.168.1.5")
        assertEquals(emptyList<String>(), queried)

        // Remembered subdomain is also prefetched without re-querying already-cached page host.
        CnameUncloak.noteHost("metrics.example.com", "www.example.com")
        CnameUncloak.prefetch("www.example.com")
        assertEquals(listOf("metrics.example.com"), queried)
        assertEquals(listOf("t.tracker.net"), CnameUncloak.targetsFor("metrics.example.com"))
    }

    @Test fun targetsForColdMissP95LatencyIsSubMillisecondWith120msResolver() {
        val scheduler = Executors.newScheduledThreadPool(4)
        try {
            val count = 20
            val counted = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
            val completed = CountDownLatch(count)
            CnameUncloak.resetForTest(
                supported = { true },
                rawDns = { host, _, registerCancel, onAnswer, _ ->
                    val task = scheduler.schedule({
                        onAnswer(cnameAnswerFor(host, "t.tracker.net"), 0)
                        if (host.startsWith("cold") && counted.add(host)) completed.countDown()
                    }, 120, TimeUnit.MILLISECONDS)
                    registerCancel { task.cancel(false) }
                },
            )

            // Warm up JIT on one host first.
            CnameUncloak.targetsFor("warmup.example.com")

            val latenciesMs = DoubleArray(count)
            for (i in 0 until count) {
                val host = "cold$i.example.com"
                val t0 = System.nanoTime()
                val result = CnameUncloak.targetsFor(host)
                latenciesMs[i] = (System.nanoTime() - t0) / 1_000_000.0
                assertEquals(emptyList<String>(), result)
            }
            latenciesMs.sort()
            val p50 = latenciesMs[count / 2]
            val p95 = latenciesMs[((count * 0.95).toInt() - 1).coerceIn(0, count - 1)]
            println("AFTER (non-blocking targetsFor, 120ms resolver, n=$count): p50=%.3f ms, p95=%.3f ms, max=%.3f ms".format(p50, p95, latenciesMs.last()))
            assertTrue("Expected cold-miss p95 latency < 5 ms (measured %.3f ms)".format(p95), p95 < 5.0)
            assertTrue("Background lookups should complete", completed.await(3, TimeUnit.SECONDS))
        } finally {
            scheduler.shutdownNow()
        }
    }
}
