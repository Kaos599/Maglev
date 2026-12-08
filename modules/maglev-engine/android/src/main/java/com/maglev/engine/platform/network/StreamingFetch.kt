package com.maglev.engine.platform.network

import android.util.Base64
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLException

/**
 * Streaming HTTP for the TypeScript fetch facade (`platform/fetch.ts`).
 *
 * One request is one [HttpURLConnection] read on its own thread. The head, every body chunk, the
 * end and any failure go back as events of [EVENT], each carrying the request id the facade made,
 * so replies of two requests can never cross. The connection is plain JDK/Android code, so HTTPS
 * streaming needs nothing extra.
 */
object StreamingFetch {
    const val EVENT = "onStreamingFetch"

    private val requests = ConcurrentHashMap<String, Request>()

    private val workers = Executors.newCachedThreadPool { task ->
        Thread(task, "maglev-stream-fetch").apply { isDaemon = true }
    }

    private class Request(val id: String) {
        val cancelled = AtomicBoolean(false)

        @Volatile
        var connection: HttpURLConnection? = null

        @Volatile
        var input: java.io.InputStream? = null
    }

    /**
     * Starts [url] and returns at once. The caller hears about the answer through [emit]:
     * `head` (status, ok, headers), `chunk` (base64 bytes), `end` or `error`.
     */
    fun start(
        id: String,
        url: String,
        method: String,
        headers: Map<String, String>,
        body: String?,
        emit: (String, Map<String, Any?>) -> Unit,
    ) {
        val request = Request(id)
        // The id is the only thing that matches a reply to its request, so a reused one is refused
        // rather than letting two requests share an answer.
        if (requests.putIfAbsent(id, request) != null) {
            emit(EVENT, linkedMapOf("id" to id, "type" to "error", "message" to "That request is already running."))
            return
        }
        workers.execute { run(request, url, method, headers, body, emit) }
    }

    /** Stops [id] if it is still running. Disconnecting makes the blocking read return. */
    fun abort(id: String) {
        val request = requests[id] ?: return
        request.cancelled.set(true)
        // Closing the stream wakes a read that is already blocked; disconnect also ends a connect.
        try {
            request.input?.close()
        } catch (_: Throwable) {
            // The read is already ending.
        }
        try {
            request.connection?.disconnect()
        } catch (_: Throwable) {
            // The read is already ending.
        }
    }

    private fun run(
        request: Request,
        url: String,
        method: String,
        headers: Map<String, String>,
        body: String?,
        emit: (String, Map<String, Any?>) -> Unit,
    ) {
        val id = request.id

        fun send(payload: Map<String, Any?>) {
            try {
                emit(EVENT, payload)
            } catch (_: Throwable) {
                // The JS side is gone; nothing can receive the rest.
            }
        }

        var connection: HttpURLConnection? = null
        try {
            connection = URL(url).openConnection() as HttpURLConnection
            request.connection = connection
            connection.connectTimeout = 20_000
            // A stream may be quiet between chunks (SSE keep-alives, a slow torrent file). The
            // caller's abort ends it; a read timeout here would cut a healthy stream.
            connection.readTimeout = 0
            connection.instanceFollowRedirects = true
            connection.requestMethod = method.ifBlank { "GET" }
            for ((name, value) in headers) connection.setRequestProperty(name, value)
            if (body != null) {
                connection.doOutput = true
                connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            if (request.cancelled.get()) return

            val status = connection.responseCode
            if (request.cancelled.get()) return
            send(
                linkedMapOf(
                    "id" to id,
                    "type" to "head",
                    "status" to status,
                    "ok" to (status in 200..299),
                    "headers" to responseHeaders(connection),
                ),
            )

            // getInputStream throws for an error status; its body lives in errorStream.
            val input = if (status >= 400) connection.errorStream else connection.inputStream
            if (input == null) {
                send(linkedMapOf("id" to id, "type" to "end"))
                return
            }
            request.input = input
            input.use { stream ->
                val buffer = ByteArray(16 * 1024)
                while (!request.cancelled.get()) {
                    val read = stream.read(buffer)
                    if (read < 0) break
                    if (read == 0) continue
                    val chunk = buffer.copyOf(read)
                    send(
                        linkedMapOf(
                            "id" to id,
                            "type" to "chunk",
                            "data" to Base64.encodeToString(chunk, Base64.NO_WRAP),
                        ),
                    )
                }
            }
            if (!request.cancelled.get()) send(linkedMapOf("id" to id, "type" to "end"))
        } catch (t: Throwable) {
            if (!request.cancelled.get()) {
                send(linkedMapOf("id" to id, "type" to "error", "message" to plainMessage(t)))
            }
        } finally {
            request.input = null
            try {
                connection?.disconnect()
            } catch (_: Throwable) {
                // Already closed.
            }
            requests.remove(id)
        }
    }

    /** Every response header, lower-cased and joined, as the facade's `headers.get` expects. */
    private fun responseHeaders(connection: HttpURLConnection): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        for (entry in connection.headerFields) {
            val name = entry.key ?: continue
            val values = entry.value ?: continue
            if (values.isEmpty()) continue
            out[name.lowercase()] = values.joinToString(", ")
        }
        return out
    }

    /** A short, plain reason. Never the raw exception class name. */
    private fun plainMessage(t: Throwable): String = when (t) {
        is UnknownHostException -> "Couldn't reach that address. Check the connection."
        is SocketTimeoutException -> "The server took too long to answer."
        is SSLException -> "The secure connection failed."
        else -> t.message?.takeIf { it.isNotBlank() } ?: "The request failed."
    }
}
