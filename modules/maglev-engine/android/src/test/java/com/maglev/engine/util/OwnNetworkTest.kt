package com.maglev.engine.util

import java.io.IOException
import java.net.InetAddress
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import java.net.UnknownHostException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class OwnNetworkTest {
    @Test fun onlyCheckedAnswersBecomeConnectionCandidates() {
        val publicIp = InetAddress.getByName("192.0.2.1")
        val home = InetAddress.getByName("192.168.1.1")
        assertEquals(listOf(publicIp), OwnNetwork.publicAnswers(listOf(publicIp)))
        assertThrows(UnknownHostException::class.java) { OwnNetwork.publicAnswers(emptyList()) }
        assertThrows(OwnNetwork.Refused::class.java) { OwnNetwork.publicAnswers(listOf(publicIp, home)) }
    }

    @Test fun onlyTheSuppliedNameGetsSplitDnsGuidance() {
        val client = OkHttpClient.Builder().proxy(java.net.Proxy.NO_PROXY).dns(object : okhttp3.Dns {
            override fun lookup(hostname: String): List<InetAddress> {
                assertEquals("nas.example.org", hostname)
                return OwnNetwork.publicAnswers(listOf(InetAddress.getByName("192.168.1.20")))
            }
        }).build()
        val url = "https://nas.example.org/feed".toHttpUrl()
        fun status(hops: Int) = OwnNetwork.checkedStatus(PublicGet(url.toUrl(), url, client), hops)
        assertThrows(OwnNetwork.LocalAddress::class.java) { status(0) }
        assertThrows(OwnNetwork.Refused::class.java) { status(1) }
        for (host in listOf("nas.local", "192.168.1.20")) {
            OwnNetwork.connection(java.net.URL("https://$host/feed"), null, allowOwn = true).disconnect()
        }
    }

    @Test fun guardedReadReusesOneResponseAndHonoursCancellation() {
        var calls = 0
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            calls++
            val request = chain.request()
            assertEquals("Maglev", request.header("User-Agent"))
            assertEquals("bytes=0-0", request.header("Range"))
            assertEquals(2500, chain.connectTimeoutMillis())
            assertEquals(1200, chain.readTimeoutMillis())
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                .code(206).message("Partial Content").header("Content-Length", "1")
                .body("a".toResponseBody()).build()
        }.build()
        val url = "https://example.org/photo".toHttpUrl()
        val conn = PublicGet(url.toUrl(), url, client)
        conn.connectTimeout = 2500
        conn.readTimeout = 1200
        conn.setRequestProperty("User-Agent", "Maglev")
        conn.setRequestProperty("Range", "bytes=0-0")
        assertEquals(206, conn.responseCode)
        assertEquals("1", conn.getHeaderField("Content-Length"))
        assertEquals("a", conn.inputStream.bufferedReader().use { it.readText() })
        conn.disconnect()
        assertThrows(IOException::class.java) { conn.inputStream }
        val cancelled = PublicGet(url.toUrl(), url, client)
        cancelled.disconnect()
        assertThrows(IOException::class.java) { cancelled.connect() }
        assertEquals(1, calls)
    }

    @Test fun anOutsidePageCannotOpenAnOwnNetworkLiteral() {
        for (host in listOf("127.0.0.1", "[::1]", "nas.local")) {
            assertThrows(OwnNetwork.Refused::class.java) {
                OwnNetwork.connection(java.net.URL("https://$host/"), null)
            }
        }
    }
}
