package com.maglev.engine.browser.filters

import com.maglev.engine.util.OwnNetwork
import org.json.JSONArray
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.File
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.io.OutputStreamWriter
import java.io.Reader
import java.io.Writer
import java.net.URL
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ExecutorService
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicBoolean

/** A fetch failure. [code] is `NETWORK`, `HTTP_STATUS`, `LIST_TOO_LARGE` or `LIST_INVALID`; [host] is the list's own host. */
class FetchException(val code: String, message: String, val host: String?) : Exception(message)

/** `If-None-Match` and `If-Modified-Since` for one address. */
data class Validators(val etag: String?, val lastModified: String?)

/**
 * One list's answer. [sha] is null on 304; otherwise the staged destination file holds the UTF-8 list text with this
 * SHA-256 digest. [mirror] is true when the copy came from jsDelivr at a pinned commit: as a fallback for a list's own
 * host, such a copy is never accepted over the change cap (see FilterStore.checkList).
 */
class Fetched(val sha: String?, val validators: Validators?, val mirror: Boolean)

/**
 * Downloads one filter list: https only, redirects that stay on https and on public host names (5 at most), 10 MB at most, 30 s time-outs, and
 * `!#include` lines replaced by the file they name in the same folder (uBlock Origin's `filters.txt` is mostly
 * includes). When the list's own host can't be reached or answers with an error, and the list lives on GitHub, the
 * copy is taken from jsDelivr, but only at the newest commit of that file that is at least a day old: jsDelivr serves
 * any GitHub repository, so a fresh commit there gets no more trust than a day's wait gives the list's makers to
 * notice it. If GitHub can't name that commit, there is no fallback and the update waits for the next day.
 *
 * Every request says `User-Agent: Maglev` (the default one names the phone's model). Every redirect hop must again be
 * https on a public host name, so a list's host can't send the phone to its own network.
 */
object FilterFetch {
    /** Writes and hashes the exact staged bytes in one pass. */
    internal fun writeHashed(dest: File, write: (OutputStream) -> Unit): String {
        val hash = MessageDigest.getInstance("SHA-256")
        DigestOutputStream(dest.outputStream(), hash).use(write)
        return hash.digest().joinToString("") { "%02x".format(it) }
    }

    private class StagingFailed(cause: Throwable? = null) : Exception(cause)

    private class CappedOutputStream(
        private val out: OutputStream,
        private val limit: Int,
        private val host: String?,
    ) : OutputStream() {
        private var written = 0

        override fun write(b: Int) {
            if (written >= limit) throw FetchException("LIST_TOO_LARGE", "That list is too big (over 10 MB).", host)
            out.write(b)
            written++
        }

        override fun write(b: ByteArray, off: Int, len: Int) {
            if (len == 0) return
            if (len > limit - written) throw FetchException("LIST_TOO_LARGE", "That list is too big (over 10 MB).", host)
            out.write(b, off, len)
            written += len
        }

        override fun flush() = out.flush()
        override fun close() = out.close()
    }

    private class StagingInputStream(input: InputStream) : FilterInputStream(input) {
        override fun read(): Int = try {
            super.read()
        } catch (e: IOException) {
            throw StagingFailed(e)
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int = try {
            super.read(b, off, len)
        } catch (e: IOException) {
            throw StagingFailed(e)
        }
    }

    /** A single staged direct response. Its raw bytes stay on disk until the caller streams them into the destination file. */
    internal class Prefetch(
        private val file: File,
        private val cancelled: AtomicBoolean,
        private val reply: Future<Result<Triple<Int, Unit?, Validators?>>>,
        val validators: Validators? = null,
    ) : AutoCloseable {
        fun <T> read(allowed: () -> Boolean, consume: (Int, File?, Validators?) -> T): T {
            if (!allowed()) throw PolicyBlocked()
            val result = reply.get()
            if (!allowed()) throw PolicyBlocked()
            val (code, body, validators) = result.getOrThrow()
            if (body != null && (!file.isFile || file.length() > MAX_BYTES)) throw StagingFailed()
            return consume(code, if (body != null) file else null, validators)
        }

        fun <T> readOrFetch(allowed: () -> Boolean, consume: (Int, File?, Validators?) -> T, fetch: () -> T): T {
            return try {
                read(allowed, consume)
            } catch (_: StagingFailed) {
                close()
                fetch()
            }
        }

        override fun close() {
            cancelled.set(true)
            file.delete()
        }
    }

    internal fun prefetch(executor: ExecutorService, dir: File, list: FilterList, validators: Validators?, allowed: () -> Boolean): Prefetch {
        val file = File.createTempFile("list-response-", ".tmp", dir)
        val cancelled = AtomicBoolean()
        val output = try {
            file.outputStream()
        } catch (e: Exception) {
            file.delete()
            throw e
        }
        val host = hostOf(list.url)
        return try {
            val future = executor.submit<Result<Triple<Int, Unit?, Validators?>>> {
                runCatching {
                    try {
                        output.use { out ->
                            request(list.url, validators, host, ACCEPT_TEXT, { !cancelled.get() && allowed() }) { input, _ ->
                                copyCapped(input, out, host) { !cancelled.get() }
                            }
                        }
                    } catch (e: IOException) {
                        throw StagingFailed(e)
                    }
                }
            }
            Prefetch(file, cancelled, future, validators)
        } catch (e: Exception) {
            output.close()
            file.delete()
            throw e
        }
    }

    internal fun copyCapped(input: InputStream, out: OutputStream, host: String?, allowed: () -> Boolean) {
        val bytes = ByteArray(BUFFER_SIZE)
        var total = 0
        while (true) {
            if (!allowed()) throw PolicyBlocked()
            if (total == MAX_BYTES) {
                if (input.read() < 0) return
                throw FetchException("LIST_TOO_LARGE", "That list is too big (over 10 MB).", host)
            }
            val count = input.read(bytes, 0, minOf(bytes.size, MAX_BYTES - total))
            if (count < 0) return
            try {
                out.write(bytes, 0, count)
            } catch (e: IOException) {
                throw StagingFailed(e)
            }
            total += count
        }
    }

    /** A connection change is a hold, not a host failure or a reason to try another mirror. */
    class PolicyBlocked : Exception()

    const val MAX_BYTES = 10 * 1024 * 1024
    internal const val MAX_JSON_BYTES = 256 * 1024
    private const val BUFFER_SIZE = 8 * 1024
    private const val INCLUDE_PREFIX = "!#include"
    private const val ACCEPT_TEXT = "text/plain, *" + "/" + "*"
    private const val TIMEOUT_MS = 30_000
    private const val MAX_REDIRECTS = 5
    private const val DAY_MS = 24 * 60 * 60 * 1000L
    /** The most `!#include` files one list may pull in. uBlock Origin's `filters.txt` uses about a dozen. */
    const val MAX_INCLUDES = 20
    const val USER_AGENT = "Maglev"
    /** A lookup that failed (GitHub's API limit) is not asked again for this long, so 60 lists don't hammer it. */
    private const val LOOKUP_RETRY_MS = 60 * 60 * 1000L
    /** The commit a repository's branch had a day ago, by `repo@branch`: resolved at, and the commit (null when it failed). */
    private val pins = HashMap<String, Pair<Long, String?>>()
    private val INCLUDE = Regex("^!#include\\s+(\\S+)\\s*$")
    private val SAME_FOLDER = Regex("^[A-Za-z0-9._-]+\\.txt$")
    /** Put where each include was, so a stored text shows it had includes (and is fetched whole next time). */
    const val INCLUDE_MARK = "! *** "

    fun hostOf(url: String): String? = try {
        URL(url).host?.lowercase()
    } catch (_: Exception) {
        null
    }

    /**
     * Fetches [list] into [dest]. [validators] are sent only for a list without includes: a 304 for `filters.txt` says nothing
     * about the files it includes, which change every day. [haveCopy] is whether the phone holds a copy of the list,
     * [user] whether the user tapped it on (as against Maglev's own rule or an update).
     *
     * A list from uBlock Origin's catalog on GitHub is taken the safe way first, like the catalog file: jsDelivr's copy
     * at a commit a day old. When that can't be had (GitHub's API limits, a 403) a list the phone already holds keeps
     * its copy and tries again next time, and so does a list Maglev switched on by itself; only a list the user just
     * tapped on, with no copy yet, is taken from its own address, so the tap isn't left hanging.
     *
     * [fallback] false leaves jsDelivr's day-old copy out when the list's own host fails.
     */
    internal fun fetch(list: FilterList, validators: Validators?, dest: File, now: Long = System.currentTimeMillis(), haveCopy: Boolean = true, user: Boolean = false, fallback: Boolean = true, prefetched: Prefetch? = null, allowed: () -> Boolean): Fetched {
        val host = hostOf(list.url)
        if (list.pinnedFirst && list.github != null) {
            val sha: String? = try {
                pinnedCommit(list.github, now, allowed)
            } catch (e: PolicyBlocked) {
                throw e
            } catch (_: Exception) {
                null
            }
            if (sha != null) {
                try {
                    val pinned = fetchFrom("https://cdn.jsdelivr.net/gh/${list.github.repo}@$sha/${list.github.path}", validators, list.format, host, dest, allowed)
                    return Fetched(pinned.sha, pinned.validators, mirror = true)
                } catch (e: FetchException) {
                    if (haveCopy || !user) throw e
                }
            } else if (haveCopy || !user) {
                throw FetchException("NETWORK", "The list's pinned copy couldn't be looked up. The copy on your phone stays.", host)
            }
        }
        return try {
            fetchFrom(list.url, validators, list.format, host, dest, allowed, prefetched)
        } catch (e: FetchException) {
            if (e.code != "NETWORK" && e.code != "HTTP_STATUS") throw e
            if (list.pinnedFirst || !fallback) throw e
            val gh = list.github ?: throw e
            val pinned: String? = try {
                pinnedCommit(gh, now, allowed)
            } catch (e: PolicyBlocked) {
                throw e
            } catch (_: Exception) {
                null
            }
            val sha = pinned ?: throw e
            try {
                val mirrored = fetchFrom("https://cdn.jsdelivr.net/gh/${gh.repo}@$sha/${gh.path}", null, list.format, host, dest, allowed)
                Fetched(mirrored.sha, null, mirror = true)
            } catch (_: FetchException) {
                throw e
            }
        }
    }

    private fun fetchFrom(url: String, validators: Validators?, format: String, host: String?, dest: File, allowed: () -> Boolean, prefetched: Prefetch? = null): Fetched {
        val direct = { fetchDirect(url, validators, format, host, dest, allowed) }
        return prefetched?.readOrFetch(
            allowed = allowed,
            consume = { code, raw, v ->
                if (code == 304) {
                    dest.delete()
                    Fetched(null, validators, mirror = false)
                } else {
                    val source = raw ?: throw StagingFailed()
                    val sha = writeList(source, dest, url, format, host, allowed, fromStaging = true)
                    Fetched(sha, v, mirror = false)
                }
            },
            fetch = direct,
        ) ?: direct()
    }

    private fun fetchDirect(url: String, validators: Validators?, format: String, host: String?, dest: File, allowed: () -> Boolean): Fetched {
        dest.parentFile?.mkdirs()
        val raw = File.createTempFile("list-raw-", ".tmp", dest.parentFile)
        try {
            val (code, _, v) = try {
                raw.outputStream().use { out ->
                    request(url, validators, host, ACCEPT_TEXT, allowed) { input, _ ->
                        copyCapped(input, out, host, allowed)
                    }
                }
            } catch (e: StagingFailed) {
                throw (e.cause as? IOException) ?: IOException("Couldn't write list response.", e)
            }
            if (code == 304) {
                dest.delete()
                return Fetched(null, validators, mirror = false)
            }
            val sha = writeList(raw, dest, url, format, host, allowed, fromStaging = false)
            return Fetched(sha, v, mirror = false)
        } finally {
            raw.delete()
        }
    }

    private fun rawReader(raw: File, fromStaging: Boolean): Reader {
        val input = try {
            raw.inputStream()
        } catch (e: IOException) {
            if (fromStaging) throw StagingFailed(e) else throw e
        }
        val checked = if (fromStaging) StagingInputStream(input) else input
        return InputStreamReader(checked, Charsets.UTF_8)
    }

    private fun scanRaw(raw: File, host: String?, checkIncludes: Boolean, fromStaging: Boolean): Boolean {
        var sawNonWhitespace = false
        var matchPos = 0
        var foundInclude = false
        rawReader(raw, fromStaging).use { reader ->
            val chars = CharArray(BUFFER_SIZE)
            while (true) {
                val count = reader.read(chars)
                if (count < 0) break
                for (i in 0 until count) {
                    val c = chars[i]
                    if (!sawNonWhitespace && !c.isWhitespace()) {
                        sawNonWhitespace = true
                        if (c == '<') throw FetchException("LIST_INVALID", "The list address sent a web page, not a list.", host)
                        if (!checkIncludes) return false
                    }
                    if (checkIncludes && !foundInclude) {
                        if (c == INCLUDE_PREFIX[matchPos]) {
                            matchPos++
                            if (matchPos == INCLUDE_PREFIX.length) foundInclude = true
                        } else {
                            matchPos = if (c == INCLUDE_PREFIX[0]) 1 else 0
                        }
                    }
                    if (sawNonWhitespace && (!checkIncludes || foundInclude)) return foundInclude
                }
            }
        }
        return foundInclude
    }

    /**
     * Decodes [raw] as UTF-8, rejects HTML pages, expands `!#include` directives when [format] is `standard`,
     * enforces [MAX_BYTES] on the written UTF-8 bytes, and streams the result into [dest] while hashing it.
     */
    internal fun writeList(
        raw: File, dest: File, url: String, format: String, host: String?, allowed: () -> Boolean,
        fromStaging: Boolean = false,
        openInclude: (String, (InputStream) -> Unit) -> Unit = { includeUrl, consume ->
            request(includeUrl, null, host, ACCEPT_TEXT, allowed) { stream, _ ->
                consume(limitedInput(stream, host, MAX_BYTES, allowed))
            }
        },
    ): String {
        try {
            val hasIncludes = scanRaw(raw, host, checkIncludes = format == "standard", fromStaging = fromStaging)
            return writeHashed(dest) { digestOut ->
                val capped = CappedOutputStream(digestOut, MAX_BYTES, host)
                if (!hasIncludes) {
                    rawReader(raw, fromStaging).use { reader ->
                        OutputStreamWriter(capped, Charsets.UTF_8).use { writer ->
                            val chars = CharArray(BUFFER_SIZE)
                            while (true) {
                                val count = reader.read(chars)
                                if (count < 0) break
                                writer.write(chars, 0, count)
                            }
                        }
                    }
                } else {
                    val folder = url.substring(0, url.lastIndexOf('/') + 1)
                    BufferedReader(rawReader(raw, fromStaging), BUFFER_SIZE).use { reader ->
                        BufferedWriter(OutputStreamWriter(capped, Charsets.UTF_8), BUFFER_SIZE).use { writer ->
                            expandIncludes(reader, writer, folder, host, allowed, openInclude)
                        }
                    }
                }
            }
        } catch (t: Throwable) {
            dest.delete()
            throw t
        }
    }

    /**
     * Replaces each `!#include` line with the file it names. At most [MAX_INCLUDES] includes, and the list plus all of
     * them together stay under [MAX_BYTES], so a list can't make the phone fetch a chain of files that adds up to
     * more than one list may be.
     */
    internal fun expandIncludes(
        input: Reader, output: Writer, folder: String, host: String?, allowed: () -> Boolean,
        openInclude: (String, (InputStream) -> Unit) -> Unit = { url, consume ->
            request(url, null, host, ACCEPT_TEXT, allowed) { stream, _ ->
                consume(limitedInput(stream, host, MAX_BYTES, allowed))
            }
        },
    ) {
        val reader = input as? BufferedReader ?: BufferedReader(input, BUFFER_SIZE)
        var includes = 0
        while (true) {
            val line = reader.readLine() ?: break
            val trimmed = line.trim()
            val m = if (trimmed.startsWith(INCLUDE_PREFIX)) INCLUDE.find(trimmed) else null
            if (m == null) {
                output.write(line)
                output.write('\n'.code)
                continue
            }
            val name = m.groupValues[1]
            // Same folder only, as uBlock Origin itself allows; one level, which is all its lists use.
            if (!SAME_FOLDER.matches(name)) continue
            if (++includes > MAX_INCLUDES) throw FetchException("LIST_TOO_LARGE", "That list includes too many files.", host)
            openInclude(folder + name) { subStream ->
                output.write(INCLUDE_MARK)
                output.write(name)
                output.write(" ***\n")
                BufferedReader(InputStreamReader(subStream, Charsets.UTF_8), BUFFER_SIZE).use { subReader ->
                    while (true) {
                        val l = subReader.readLine() ?: break
                        val subTrimmed = l.trim()
                        if (!subTrimmed.startsWith(INCLUDE_PREFIX) || !INCLUDE.matches(subTrimmed)) {
                            output.write(l)
                            output.write('\n'.code)
                        }
                    }
                }
            }
        }
    }

    /**
     * The commit [gh]'s branch had a day ago, from GitHub's commits API: any file of the repository read at it is at
     * least a day old. Asked for the repository, not the file, so a repository with sixty lists costs one call a day;
     * the answer is kept for 24 h, and a failed lookup for an hour. Null when GitHub names none.
     */
    fun pinnedCommit(gh: GitHubSource, now: Long, allowed: () -> Boolean): String? {
        val key = "${gh.repo}@${gh.branch}"
        synchronized(pins) {
            val hit = pins[key]
            if (hit != null) {
                val age = now - hit.first
                if (hit.second != null && age in 0 until DAY_MS) return hit.second
                if (hit.second == null && age in 0 until LOOKUP_RETRY_MS) return null
            }
        }
        val sha = try {
            lookupCommit(gh, now, allowed)
        } catch (e: PolicyBlocked) {
            throw e
        } catch (e: Exception) {
            synchronized(pins) { pins[key] = now to null }
            throw e
        }
        synchronized(pins) { pins[key] = now to sha }
        return sha
    }

    private fun lookupCommit(gh: GitHubSource, now: Long, allowed: () -> Boolean): String? {
        val until = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(now - DAY_MS))
        val url = "https://api.github.com/repos/${gh.repo}/commits?sha=${enc(gh.branch)}&until=${enc(until)}&per_page=1"
        val (_, text, _) = get(url, null, "api.github.com", accept = "application/vnd.github+json", allowed = allowed)
        val a = JSONArray(text ?: "[]")
        if (a.length() == 0) return null
        val sha = a.getJSONObject(0).optString("sha")
        return sha.takeIf { Regex("^[0-9a-f]{40}$").matches(it) }
    }

    private fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8")

    private fun get(start: String, validators: Validators?, host: String?, accept: String = ACCEPT_TEXT, maxBytes: Int = MAX_JSON_BYTES, allowed: () -> Boolean): Triple<Int, String?, Validators?> {
        return request(start, validators, host, accept, allowed, maxBytes = maxBytes) { input, length -> readCapped(input, host, length, maxBytes) }
    }

    private fun <T> request(start: String, validators: Validators?, host: String?, accept: String, allowed: () -> Boolean, maxBytes: Int = MAX_BYTES, read: (InputStream, Long) -> T): Triple<Int, T?, Validators?> {
        var url = start
        var hops = 0
        while (true) {
            if (!url.startsWith("https://", ignoreCase = true)) throw FetchException("NETWORK", "The list address isn't https.", host)
            if (!allowed()) throw PolicyBlocked()
            val conn = try {
                OwnNetwork.connection(URL(url), null)
            } catch (_: Exception) {
                throw FetchException("NETWORK", "That list address isn't valid.", host)
            }
            try {
                conn.connectTimeout = TIMEOUT_MS
                conn.readTimeout = TIMEOUT_MS
                conn.instanceFollowRedirects = false
                conn.setRequestProperty("Accept", accept)
                conn.setRequestProperty("User-Agent", USER_AGENT)
                validators?.etag?.let { conn.setRequestProperty("If-None-Match", it) }
                validators?.lastModified?.let { conn.setRequestProperty("If-Modified-Since", it) }
                val code = conn.responseCode
                if (code in 300..399 && code != 304) {
                    val next = conn.getHeaderField("Location")
                    if (next == null || ++hops > MAX_REDIRECTS) throw FetchException("NETWORK", "The list address redirected too many times.", host)
                    url = URL(URL(url), next).toString()
                    // Each hop is checked like the first address: a host can't send the phone to its own network.
                    if (!FilterCatalog.isPublicHttpsAddress(url)) throw FetchException("NETWORK", "The list address redirected somewhere that isn't allowed.", host)
                    continue
                }
                if (code == 304 && validators != null) return Triple(304, null, validators)
                if (code != 200) throw FetchException("HTTP_STATUS", "The list server answered $code.", host)
                if (conn.contentLengthLong > maxBytes) throw FetchException("LIST_TOO_LARGE", "That list is too big (over 10 MB).", host)
                val body = conn.inputStream.use { read(it, conn.contentLengthLong) }
                return Triple(200, body, Validators(conn.getHeaderField("ETag"), conn.getHeaderField("Last-Modified")))
            } catch (e: FetchException) {
                throw e
            } catch (_: IOException) {
                throw FetchException("NETWORK", "Couldn't reach the list. Check your connection and try again.", host)
            } finally {
                conn.disconnect()
            }
        }
    }

    private fun limitedInput(input: InputStream, host: String?, maxBytes: Int, allowed: () -> Boolean = { true }): InputStream =
        object : FilterInputStream(input) {
            private var remaining = maxBytes

            private fun atLimit(): Int {
                if (!allowed()) throw PolicyBlocked()
                if (input.read() >= 0) throw FetchException("LIST_TOO_LARGE", "That list is too big (over 10 MB).", host)
                return -1
            }

            override fun read(): Int {
                if (!allowed()) throw PolicyBlocked()
                if (remaining == 0) return atLimit()
                val byte = input.read()
                if (byte >= 0) remaining--
                return byte
            }

            override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
                if (length == 0) return 0
                if (!allowed()) throw PolicyBlocked()
                if (remaining == 0) return atLimit()
                val count = input.read(bytes, offset, minOf(length, remaining))
                if (count > 0) remaining -= count
                return count
            }
        }

    /** Reads small API responses (such as GitHub commit lookups) into memory with a tight byte cap. */
    internal fun readCapped(input: InputStream, host: String?, contentLength: Long = -1, maxBytes: Int = MAX_JSON_BYTES): String {
        val reader = limitedInput(input, host, maxBytes).reader(Charsets.UTF_8)
        // Never trust a remote Content-Length for a large allocation.
        val text = StringBuilder(contentLength.coerceIn(0, minOf(maxBytes, 64 * 1024).toLong()).toInt())
        val chars = CharArray(BUFFER_SIZE)
        while (true) {
            val count = reader.read(chars)
            if (count < 0) return text.toString()
            text.append(chars, 0, count)
        }
    }
}
