package com.maglev.engine.ui.data

import android.util.Xml
import com.maglev.engine.feeds.FeedParser
import com.maglev.engine.util.OwnNetwork
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException

/**
 * Fetches and parses one feed for the Feeds tab, the Kotlin twin of fetchFeed in utils/feeds.ts:
 * the same 10 s timeout and 2 MB cap, the same http(s) rules through OwnNetwork (a feed the
 * person follows may be on their own network; a redirect into it from outside is refused), and
 * the same one parser the background feed check uses (FeedParser).
 *
 * The error lines are the ones the React Native screen shows, from utils/feeds.ts and
 * utils/guardedFetch.ts; scripts/test-compose-feeds.js compares them.
 */
internal object FeedFetcher {
    const val TIMEOUT_MS = 10_000
    const val MAX_BYTES = 2 * 1024 * 1024

    // utils/feeds.ts fetchFeed, one line per failure it names.
    const val SERVER_ANSWERED = "The feed server answered"
    const val TOO_LARGE = "The feed is too large to read."
    const val NOT_A_FEED = "This address is not an RSS or Atom feed."
    const val TOO_LONG = "The feed took too long to respond."
    const val UNREACHABLE = "Could not reach the feed. Check your connection."

    // utils/guardedFetch.ts OWN_NETWORK_REFUSED.
    const val OWN_NETWORK_REFUSED = "That link sent Maglev to a device on your own network or to this phone, so it was not followed."

    suspend fun fetch(url: String): FeedFetch = withContext(Dispatchers.IO) { fetchNow(url) }

    private fun fetchNow(url: String): FeedFetch {
        var conn: HttpURLConnection? = null
        return try {
            conn = OwnNetwork.open(url, null, TIMEOUT_MS)
            val code = conn.responseCode
            if (code !in 200..299) return FeedFetch.Failed("$SERVER_ANSWERED $code.")
            val bytes = ByteArrayOutputStream()
            conn.inputStream.use { input ->
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    bytes.write(buffer, 0, n)
                    if (bytes.size() > MAX_BYTES) return FeedFetch.Failed(TOO_LARGE)
                }
            }
            val raw = bytes.toByteArray()
            // The RN parser accepts only an rss, feed or rdf:RDF document; a web page is not a feed.
            val text = String(raw, Charsets.UTF_8)
            if (!Regex("<(rss|feed|rdf:RDF)[\\s>]", RegexOption.IGNORE_CASE).containsMatchIn(text)) {
                return FeedFetch.Failed(NOT_A_FEED)
            }
            val parser = Xml.newPullParser()
            parser.setInput(ByteArrayInputStream(raw), null)
            val parsed = FeedParser.parseFeed(parser)
            FeedFetch.Loaded(
                parsed.title,
                parsed.items.map { FeedItem(it.guid, "", it.title, it.source, it.infoHash, it.sizeBytes, it.publishedAt) },
            )
        } catch (_: OwnNetwork.Refused) {
            FeedFetch.Failed(OWN_NETWORK_REFUSED)
        } catch (_: SocketTimeoutException) {
            FeedFetch.Failed(TOO_LONG)
        } catch (_: Exception) {
            FeedFetch.Failed(UNREACHABLE)
        } finally {
            conn?.disconnect()
        }
    }
}
