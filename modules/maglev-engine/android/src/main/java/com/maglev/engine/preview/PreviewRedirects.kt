package com.maglev.engine.preview

import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.net.Proxy
import java.net.ProxySelector
import java.net.URI
import java.net.URISyntaxException

/** Application interceptor so each new destination passes the same checks before a connection opens. */
internal class PreviewRedirects(
    private val policy: PreviewPolicy,
    private val proxy: () -> String?,
    private val routes: (URI) -> List<Proxy>? = { ProxySelector.getDefault()?.select(it) },
) : Interceptor {
    private companion object {
        const val MAX_REDIRECTS = 5
        val playbackHeaders = listOf("Range", "Accept", "Accept-Encoding", "User-Agent")
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        var request = chain.request()
        if (request.method != "GET" && request.method != "HEAD") throw IOException("Unsupported preview method")
        val visited = mutableSetOf<HttpUrl>()
        while (true) {
            val url = request.url
            if (!visited.add(url.withoutFragment())) throw IOException("Preview redirect loop")
            if (!policy.allows(url) || !PreviewPolicy.direct(proxy)) throw IOException("Preview unavailable")
            val direct = try {
                PreviewPolicy.directRoute(routes(url.toUri()))
            } catch (_: Exception) {
                false
            }
            if (!direct || chain.call().isCanceled()) throw IOException("Preview unavailable")

            val response = chain.proceed(request)
            when (response.code) {
                301, 302, 303, 307, 308 -> response.use {
                    if (visited.size > MAX_REDIRECTS) throw IOException("Too many preview redirects")
                    val target = destination(it.request.url, it.headers("Location").singleOrNull())
                    val next = Request.Builder().url(target).method(request.method, null)
                    for (name in playbackHeaders) request.header(name)?.let { value -> next.header(name, value) }
                    request = next.build()
                }
                // Media3 resolves relative resources against this response's request URL.
                else -> return response
            }
        }
    }

    /** Reject ambiguous references before OkHttp can repair them or discard empty user information. */
    private fun destination(base: HttpUrl, location: String?): HttpUrl {
        if (location.isNullOrBlank()) throw IOException("Missing preview redirect")
        val reference = try {
            URI(location)
        } catch (_: URISyntaxException) {
            throw IOException("Invalid preview redirect")
        }
        if (reference.rawAuthority?.contains('@') == true ||
            ((reference.isAbsolute || location.startsWith("//")) && reference.rawAuthority == null)
        ) throw IOException("Invalid preview redirect")
        return base.resolve(location)?.withoutFragment() ?: throw IOException("Invalid preview redirect")
    }

    private fun HttpUrl.withoutFragment(): HttpUrl =
        if (fragment == null) this else newBuilder().fragment(null).build()
}
