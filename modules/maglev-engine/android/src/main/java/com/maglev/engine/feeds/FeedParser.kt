package com.maglev.engine.feeds

import org.xmlpull.v1.XmlPullParser
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * One feed entry. [source] is a magnet URI or a .torrent URL, or null when the item has neither.
 * [sizeBytes] and [publishedAt] are what the entry said, or null when it said nothing; the
 * background check ignores them and the Feeds screen shows them.
 */
data class FeedItem(
    val title: String,
    val guid: String,
    val source: String?,
    val sizeBytes: Long? = null,
    val publishedAt: Long? = null,
    val infoHash: String? = null,
)

/** A parsed document: the feed's own title (empty when it has none) and its entries. */
data class ParsedFeed(val title: String, val items: List<FeedItem>)

/**
 * RSS 2.0 and Atom parser over XmlPullParser.
 * The caller creates the parser (Xml.newPullParser() on Android, KXmlParser in JVM tests) and sets its input.
 * Names are compared without their namespace prefix, so this works whether or not the parser is namespace aware.
 */
object FeedParser {

    fun parse(p: XmlPullParser): List<FeedItem> = parseFeed(p).items

    /**
     * Reads the whole document. The first top-level title is the feed's; an item's title comes
     * from its own block. Entries keep the document order (feeds list newest first).
     */
    fun parseFeed(p: XmlPullParser): ParsedFeed {
        val out = ArrayList<FeedItem>()
        var feedTitle = ""
        var inItems = false
        var event = p.eventType
        while (event != XmlPullParser.END_DOCUMENT) {
            if (event == XmlPullParser.START_TAG) {
                when (local(p.name)) {
                    "item", "entry" -> {
                        inItems = true
                        readItem(p)?.let { out.add(it) }
                    }
                    "title" -> if (!inItems && feedTitle.isEmpty()) feedTitle = text(p).trim()
                }
            }
            event = p.next()
        }
        return ParsedFeed(feedTitle, out)
    }

    private fun local(name: String?): String = (name ?: "").substringAfter(':').lowercase()

    private fun attr(p: XmlPullParser, name: String): String? {
        for (i in 0 until p.attributeCount) {
            if (local(p.getAttributeName(i)) == name) return p.getAttributeValue(i)
        }
        return null
    }

    private fun readItem(p: XmlPullParser): FeedItem? {
        val container = local(p.name)
        var title = ""
        var guid = ""
        var link = ""
        var enclosure: String? = null
        var magnetAttr: String? = null
        var infoHash: String? = null
        var enclosureLength: Long? = null
        var nyaaSize: String? = null
        var contentLength: Long? = null
        var pubDate: String? = null
        var published: String? = null
        var updated: String? = null
        var dcDate: String? = null
        var depth = 1
        while (depth > 0) {
            when (p.next()) {
                XmlPullParser.START_TAG -> {
                    depth++
                    val raw = p.name ?: ""
                    when (local(raw)) {
                        "title" -> title = text(p).also { depth-- }.trim()
                        "guid", "id" -> guid = text(p).also { depth-- }.trim()
                        "link" -> {
                            val href = attr(p, "href")
                            if (href != null) {
                                // Atom. rel defaults to "alternate".
                                if (attr(p, "rel") == "enclosure") enclosure = enclosure ?: href
                                else if (link.isEmpty() || attr(p, "rel") == null || attr(p, "rel") == "alternate") link = href
                            } else {
                                link = text(p).also { depth-- }.trim()
                            }
                        }
                        "enclosure" -> {
                            val url = attr(p, "url")
                            val type = attr(p, "type")?.lowercase() ?: ""
                            if (url != null && (type.contains("bittorrent") || isTorrentish(url))) enclosure = enclosure ?: url
                            enclosureLength = attr(p, "length")?.trim()?.toLongOrNull() ?: enclosureLength
                        }
                        "attr" -> {
                            // torznab:attr and newznab-style attr elements
                            when (attr(p, "name")?.lowercase()) {
                                "magneturl" -> magnetAttr = attr(p, "value")
                                "infohash" -> infoHash = attr(p, "value")
                            }
                        }
                        "magneturl", "magneturi" -> {
                            val value = text(p).also { depth-- }.trim()
                            if (isMagnet(value) && (magnetAttr == null || !isMagnet(magnetAttr))) {
                                magnetAttr = value
                            }
                        }
                        "infohash" -> infoHash = text(p).also { depth-- }.trim()
                        "size" -> nyaaSize = text(p).also { depth-- }.trim()
                        "contentlength" -> contentLength = text(p).also { depth-- }.trim().toLongOrNull()
                        "pubdate" -> pubDate = text(p).also { depth-- }.trim()
                        "published" -> published = text(p).also { depth-- }.trim()
                        "updated" -> updated = text(p).also { depth-- }.trim()
                        "date" -> dcDate = text(p).also { depth-- }.trim()
                    }
                }
                XmlPullParser.END_TAG -> depth--
                XmlPullParser.END_DOCUMENT -> depth = 0
            }
        }
        if (container != "item" && container != "entry") return null
        val source = pickSource(title, magnetAttr, enclosure, link, guid, infoHash)
        val id = guid.ifEmpty { link }
        if (id.isEmpty() && title.isEmpty()) return null
        // The same precedence as the React Native parser: the enclosure's length, then the site's size, then content length.
        val size = enclosureLength?.takeIf { it > 0 } ?: parseSize(nyaaSize) ?: contentLength?.takeIf { it > 0 }
        val date = pubDate ?: published ?: updated ?: dcDate
        return FeedItem(
            title,
            id.ifEmpty { title },
            source,
            sizeBytes = size,
            publishedAt = parseFeedDate(date),
            infoHash = source?.let(::infoHashOfMagnet),
        )
    }

    /**
     * Reads the text of the current element and leaves the parser on its END_TAG.
     * Child elements are skipped. The caller must lower its depth by one, because the end tag is consumed here.
     */
    private fun text(p: XmlPullParser): String {
        val sb = StringBuilder()
        var d = 1
        while (d > 0) {
            when (p.next()) {
                XmlPullParser.TEXT, XmlPullParser.CDSECT -> if (d == 1) sb.append(p.text)
                XmlPullParser.START_TAG -> d++
                XmlPullParser.END_TAG -> d--
                XmlPullParser.END_DOCUMENT -> d = 0
            }
        }
        return sb.toString()
    }

    private fun isMagnet(s: String) = s.startsWith("magnet:", ignoreCase = true)
    /** A feed may only hand over a magnet or a web link: never file:, content:, jar: or anything else on this phone. */
    private fun isFetchable(s: String) = isMagnet(s) || s.startsWith("http://", ignoreCase = true) || s.startsWith("https://", ignoreCase = true)
    private fun isTorrentish(s: String) = isMagnet(s) || s.substringBefore('?').endsWith(".torrent", ignoreCase = true)

    private fun pickSource(
        title: String, magnetAttr: String?, enclosure: String?, link: String, guid: String, infoHash: String?,
    ): String? {
        if (!magnetAttr.isNullOrBlank() && isMagnet(magnetAttr)) return magnetAttr
        val enc = enclosure?.trim()
        if (!enc.isNullOrEmpty() && isFetchable(enc)) return enc
        if (link.isNotEmpty() && isTorrentish(link) && isFetchable(link)) return link
        if (isMagnet(guid)) return guid
        val hash = infoHash?.trim()
        if (hash != null && Regex("^[0-9a-fA-F]{40}$").matches(hash)) {
            val dn = java.net.URLEncoder.encode(title, "UTF-8")
            return "magnet:?xt=urn:btih:${hash.lowercase()}" + if (title.isNotEmpty()) "&dn=$dn" else ""
        }
        return null
    }

    /** The lowercase hex info-hash inside a magnet, or null (a non-magnet, or a base32 hash). */
    fun infoHashOfMagnet(source: String?): String? {
        if (source == null || !isMagnet(source)) return null
        val m = Regex("xt=urn:btih:([0-9a-zA-Z]+)", RegexOption.IGNORE_CASE).find(source) ?: return null
        val h = m.groupValues[1]
        return if (Regex("^[0-9a-fA-F]{40}$").matches(h)) h.lowercase() else null
    }

    /**
     * A human size ("1.5 GB", "800 MiB") in bytes, or null. Binary units, as formatBytes counts them;
     * the same table as parseSize in utils/feeds.ts.
     */
    fun parseSize(text: String?): Long? {
        val t = text?.trim().orEmpty()
        if (t.isEmpty()) return null
        val m = Regex("^([\\d.]+)\\s*([KMGT]?i?B)?$", RegexOption.IGNORE_CASE).find(t) ?: return null
        val n = m.groupValues[1].toDoubleOrNull() ?: return null
        if (!n.isFinite()) return null
        val unit = (m.groupValues[2].ifEmpty { "B" }).uppercase()
        val pow = mapOf("B" to 0, "KB" to 1, "KIB" to 1, "MB" to 2, "MIB" to 2, "GB" to 3, "GIB" to 3, "TB" to 4, "TIB" to 4)[unit] ?: 0
        return Math.round(n * Math.pow(1024.0, pow.toDouble()))
    }

    /**
     * A feed date in milliseconds, or null. Handles the RFC 822 form RSS uses and the ISO 8601
     * form Atom uses, with or without a zone; java.time needs API 26 and minSdk here is 24.
     */
    fun parseFeedDate(text: String?): Long? {
        val t = text?.trim().orEmpty()
        if (t.isEmpty()) return null
        for (pattern in DATE_PATTERNS) {
            val utc = pattern.endsWith("'Z'")
            val format = SimpleDateFormat(pattern, Locale.US).apply {
                isLenient = false
                timeZone = TimeZone.getTimeZone(if (utc) "UTC" else "GMT")
            }
            try {
                val pos = ParsePosition(0)
                val date = format.parse(t, pos) ?: continue
                if (pos.index == t.length) return date.time
            } catch (_: Exception) {
                // Try the next shape.
            }
        }
        return null
    }

    // Most specific first: a fractional second, then a numeric zone, then a literal Z.
    private val DATE_PATTERNS = listOf(
        "EEE, dd MMM yyyy HH:mm:ss zzz",
        "EEE, dd MMM yyyy HH:mm:ss Z",
        "dd MMM yyyy HH:mm:ss zzz",
        "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
        "yyyy-MM-dd'T'HH:mm:ssXXX",
        "yyyy-MM-dd'T'HH:mm:ss.SSSZ",
        "yyyy-MM-dd'T'HH:mm:ssZ",
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
        "yyyy-MM-dd'T'HH:mm:ss",
        "yyyy-MM-dd",
    )
}
