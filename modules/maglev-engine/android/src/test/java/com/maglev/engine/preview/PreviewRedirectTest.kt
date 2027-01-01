package com.maglev.engine.preview

import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import okio.Buffer
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URI

class PreviewRedirectTest {
    private val url = "https://video.example/live/master.m3u8?token=first"
    private val request = Request.Builder().url(url).build()
    private val fixture = "http://127.0.0.1:8181/test/"
    private val direct = listOf(Proxy.NO_PROXY)

    private class Reply(val code: Int, vararg val locations: String)

    /** Run the actual application interceptor, replacing only the final network exchange. */
    private inner class Exchange(
        private vararg val replies: Reply,
        policy: PreviewPolicy = requireNotNull(PreviewPolicy.create(url, "hls", false)),
        proxy: () -> String? = { null },
        routes: (URI) -> List<Proxy>? = { direct },
        cancelOnReply: Boolean = false,
    ) {
        val requests = mutableListOf<Request>()
        var closed = 0
        private val client = OkHttpClient.Builder().followRedirects(false)
            .addInterceptor(PreviewRedirects(policy, proxy, routes))
            .addInterceptor { chain ->
                assertEquals("Close the previous response before following", requests.size, closed)
                val reply = replies.getOrNull(requests.size) ?: Reply(200)
                requests.add(chain.request())
                if (cancelOnReply) chain.call().cancel()
                val body = object : ResponseBody() {
                    private val buffer = Buffer()
                    override fun contentType() = null
                    override fun contentLength() = 0L
                    override fun source() = buffer
                    override fun close() {
                        closed++
                        super.close()
                    }
                }
                Response.Builder().request(chain.request()).code(reply.code)
                    .message("test").protocol(Protocol.HTTP_1_1).body(body)
                    .apply { reply.locations.forEach { addHeader("Location", it) } }.build()
            }.build()

        fun fetch(start: Request = request): Response = client.newCall(start).execute()

        fun refused(count: Int, start: Request = request) {
            assertThrows(IOException::class.java) { fetch(start).close() }
            assertEquals(count, requests.size)
            assertEquals(count, closed)
        }
    }

    @Test fun fiveApprovedHopsExposeTheFinalManifestBaseAndLeaveItsBodyOpen() {
        for (method in listOf("GET", "HEAD")) {
            val exchange = Exchange(
                Reply(301, "../start"), Reply(302, "//cdn.example/live/index"),
                Reply(303, "parts/index"), Reply(307, "/media/next"),
                Reply(308, "list.m3u8?sig=a%2Bb%2F#ignore"),
            )
            exchange.fetch(request.newBuilder().method(method, null).build()).use {
                assertEquals(200, it.code)
                assertEquals("https://cdn.example/media/list.m3u8?sig=a%2Bb%2F", it.request.url.toString())
                assertEquals("https://cdn.example/live/parts/index", exchange.requests[3].url.toString())
                assertTrue(exchange.requests.all { r -> r.method == method })
                assertEquals(5, exchange.closed)
            }
            assertEquals(6, exchange.closed)
        }
    }

    @Test fun cdnReceivesOnlyMediaHeadersAndItsOwnQuery() {
        val start = request.newBuilder().header("Range", "bytes=300-")
            .header("Accept", "video/mp2t").header("Accept-Encoding", "identity")
            .header("User-Agent", "player").header("Cookie", "session=example")
            .header("Authorization", "Bearer example").header("Proxy-Authorization", "example")
            .header("Referer", url).header("Origin", "https://video.example")
            .header("X-Private", "example").build()
        val exchange = Exchange(Reply(302, "https://cdn.example/chunk"), Reply(206))
        exchange.fetch(start).use {
            assertEquals(206, it.code)
            assertEquals("https://cdn.example/chunk", it.request.url.toString())
            val allowed = setOf("Range", "Accept", "Accept-Encoding", "User-Agent")
            assertEquals(allowed, it.request.headers.names())
            for (name in allowed) assertEquals(start.header(name), it.request.header(name))
        }
    }

    @Test fun rejectsBadLocationsWithoutIssuingAnotherRequest() {
        for (bad in listOf(
            Reply(302), Reply(302, ""), Reply(302, "/one", "/two"),
            Reply(302, "http://cdn.example/plain"), Reply(302, "file:///part"),
            Reply(302, "//name:pass@cdn.example/file"), Reply(302, "https://127.1/live"),
            Reply(302, "https://[::1]/live"), Reply(302, "https://server.local/part"),
            Reply(302, "https:///missing"), Reply(302, "https:opaque"),
            Reply(302, "//@cdn.example/part"), Reply(302, "/bad%zz"), Reply(302, "/a\\b"),
        )) Exchange(Reply(301, "/next"), bad).refused(2)
    }

    @Test fun cancellationClosesTheRedirectAndDoesNotContactTheNextHost() {
        Exchange(Reply(302, "https://cdn.example/part"), cancelOnReply = true).refused(1)
    }

    @Test fun rejectsCyclesAndASixthHop() {
        Exchange(Reply(302, "/next"), Reply(307, "$url#again")).refused(2)
        Exchange(*(1..6).map { Reply(302, "/$it") }.toTypedArray()).refused(6)
    }

    @Test fun refusesOtherMethodsAndDoesNotFollowOtherStatuses() {
        Exchange().refused(0, request.newBuilder().delete().build())
        for (code in listOf(300, 304, 305, 403)) {
            val exchange = Exchange(Reply(code, "/ignored"))
            exchange.fetch().use { assertEquals(code, it.code) }
            assertEquals(1, exchange.requests.size)
        }
    }

    @Test fun everyHopChecksAppAndSystemProxyAgain() {
        val next = Reply(302, "https://cdn.example/media")
        var calls = 0
        Exchange(next, proxy = { if (++calls == 1) null else "proxy" }).refused(1)
        calls = 0
        Exchange(next, proxy = { if (++calls == 1) null else throw IOException() }).refused(1)
        val proxy = Proxy(Proxy.Type.HTTP, InetSocketAddress.createUnresolved("proxy.example", 8080))
        for (routes in listOf(null, emptyList(), direct + proxy)) {
            Exchange(next, routes = { if (it.host == "video.example") direct else routes }).refused(1)
        }
        Exchange(next, routes = { if (it.host == "video.example") direct else throw IllegalStateException() }).refused(1)
    }

    @Test fun debugFixtureStaysOnItsLoopbackPort() {
        val policy = requireNotNull(PreviewPolicy.create(fixture, "dash", true))
        val start = Request.Builder().url(fixture).build()
        Exchange(Reply(307, "next.mpd"), policy = policy).fetch(start).use {
            assertEquals(fixture + "next.mpd", it.request.url.toString())
        }
        for (target in listOf("http://127.0.0.1:8182/test", url)) {
            Exchange(Reply(307, target), policy = policy).refused(1, start)
        }
    }
}
