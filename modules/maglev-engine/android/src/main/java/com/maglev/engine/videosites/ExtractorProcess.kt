package com.maglev.engine.videosites

import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject

/** One local Python process, with a bounded, private line protocol. */
internal class ExtractorProcess(private val child: java.lang.Process) : ExtractorWorker.Process {
    private val reader = BufferedReader(InputStreamReader(child.inputStream, Charsets.UTF_8))
    private val writer = OutputStreamWriter(child.outputStream, Charsets.UTF_8)
    private val closed = AtomicBoolean(false)
    private val draining = AtomicBoolean(false)

    private fun drainErrors() {
        if (!draining.compareAndSet(false, true)) return
        // A library warning must never fill stderr and hold the matcher up. It may contain a URL, so discard it.
        Thread({ runCatching { child.errorStream.use { input ->
            val buffer = ByteArray(1024)
            while (input.read(buffer) >= 0) { }
        } } }, "maglev-extractor-stderr").apply { isDaemon = true; start() }
    }

    override fun match(url: String): Boolean {
        drainErrors()
        writer.write(JSONObject().put("url", url).toString() + "\n")
        writer.flush()
        val line = StringBuilder()
        while (line.length <= 256) {
            val next = reader.read()
            if (next < 0) throw IllegalStateException("matcher stopped")
            if (next == '\n'.code) break
            line.append(next.toChar())
        }
        if (line.length > 256) throw IllegalStateException("matcher answer too long")
        return when (JSONObject(line.toString()).optString("match")) {
            "specific" -> true
            "unknown" -> false
            else -> throw IllegalStateException("matcher answer invalid")
        }
    }

    override fun stop() {
        if (closed.compareAndSet(false, true)) {
            try { child.destroy() } catch (t: Throwable) { closed.set(false); throw t }
        }
    }

    override fun close(): Boolean {
        stop()
        val deadline = System.nanoTime() + 500_000_000L
        do {
            try { child.exitValue(); return true } catch (_: IllegalThreadStateException) { }
            try { Thread.sleep(10) } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return false
            }
        } while (System.nanoTime() < deadline)
        return try { child.exitValue(); true } catch (_: IllegalThreadStateException) { false }
    }
}
