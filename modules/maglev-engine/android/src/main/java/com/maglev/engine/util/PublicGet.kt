package com.maglev.engine.util

import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/**
 * A single GET with checked DNS. The existing readers track HttpURLConnection
 * so that stopping a read can cancel an in-flight call and close its body.
 */
internal class PublicGet(
    url: URL,
    private val target: HttpUrl,
    private val client: OkHttpClient,
) : HttpURLConnection(url) {
    @Volatile private var stopped = false
    @Volatile private var call: Call? = null
    @Volatile private var reply: Response? = null

    private fun response(): Response {
        if (stopped) throw IOException("Read stopped")
        reply?.let { return it }
        val request = Request.Builder().url(target)
        for ((name, values) in requestProperties) {
            for (value in values) request.addHeader(name, value)
        }
        val next = client.newBuilder()
            .connectTimeout(connectTimeout.toLong(), TimeUnit.MILLISECONDS)
            .readTimeout(readTimeout.toLong(), TimeUnit.MILLISECONDS)
            .build().newCall(request.build())
        call = next
        if (stopped) throw IOException("Read stopped")
        val result = next.execute()
        reply = result
        if (stopped) {
            result.close()
            throw IOException("Read stopped")
        }
        connected = true
        return result
    }

    override fun usingProxy() = false
    override fun connect() { response() }
    override fun getResponseCode() = response().code
    override fun getHeaderField(name: String?) = name?.let { response().header(it) }
    override fun getInputStream(): InputStream = response().body?.byteStream() ?: throw IOException("No response body")

    override fun disconnect() {
        stopped = true
        call?.cancel()
        reply?.close()
    }
}
