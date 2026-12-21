package com.maglev.engine.browser

import com.maglev.engine.util.Json
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Browser bookmarks: the pure half of utils/browser/bookmarks.ts, one rule per function so
 * JUnit can check them (BookmarksTest) and the Compose Browser settings screen reads the same
 * kv payload the React Native hook reads.
 *
 * The stored shape is the TypeScript schema, untouched: a JSON array of
 * `{ id, url, title, host, addedAt }`. This file never writes another schema.
 */

/** One saved page, the fields utils/browser/bookmarks.ts keeps. */
internal data class BookmarkRow(
    val id: String,
    val url: String,
    val title: String,
    val host: String,
    val addedAt: Long,
)

/** utils/browser/bookmarks.ts BOOKMARK_CAP. */
internal const val BOOKMARK_CAP = 5000

/** utils/browser/bookmarks.ts TITLE_MAX. */
private const val BOOKMARK_TITLE_MAX = 200

/** utils/browser/bookmarks.ts BOOKMARKS_KEY. */
internal const val BOOKMARKS_KEY = "maglev.browser.bookmarks.v1"

private val hostPattern = Regex("^https?://(?:[^/?#@]*@)?(\\[[^\\]]+\\]|[^/?#:]+)", RegexOption.IGNORE_CASE)
private val pagePattern = Regex("^(https?)://([^/?#]+)([^?#]*)(\\?[^#]*)?", RegexOption.IGNORE_CASE)
private val spaceRun = Regex("\\s+")

/** The host of an http(s) link without credentials or port, lower case, or "". Port of hostFrom. */
internal fun bookmarkHostFrom(url: String): String = hostPattern.find(url.trim())?.groupValues?.get(1)?.lowercase() ?: ""

/**
 * One key per page: scheme and host lower case, fragment dropped, a bare trailing slash dropped.
 * Query strings stay, because they often pick the page. Anything that isn't http(s) gives "".
 */
internal fun normalizeBookmarkUrl(url: String): String {
    val t = url.trim()
    val m = pagePattern.find(t) ?: return ""
    if (bookmarkHostFrom(t).isEmpty()) return ""
    val path = if (m.groupValues[3] == "/") "" else m.groupValues[3]
    return "${m.groupValues[1].lowercase()}://${m.groupValues[2].lowercase()}$path${m.groupValues[4]}"
}

/** A blank title falls back to the host, so a row is never empty. Port of cleanTitle. */
internal fun cleanBookmarkTitle(title: String, fallback: String): String =
    title.replace(spaceRun, " ").trim().take(BOOKMARK_TITLE_MAX).ifEmpty { fallback }

/**
 * Reads whatever was stored and keeps only well-formed rows, in stored order. Corrupt JSON gives
 * an empty list. Port of parseBookmarks.
 */
internal fun parseBookmarksJson(raw: String?): List<BookmarkRow> {
    if (raw.isNullOrEmpty()) return emptyList()
    val seen = HashSet<String>()
    val out = ArrayList<BookmarkRow>()
    for (row in Json.parseArray(raw)) {
        val o = row as? Map<*, *> ?: continue
        val id = o["id"] as? String ?: continue
        if (id.isEmpty()) continue
        val url = o["url"] as? String ?: continue
        val key = normalizeBookmarkUrl(url)
        if (key.isEmpty() || !seen.add(key)) continue
        val host = bookmarkHostFrom(url)
        val rawTitle = o["title"] as? String ?: ""
        val added = (o["addedAt"] as? Number)?.toDouble()?.takeIf { it.isFinite() }?.toLong() ?: 0L
        out += BookmarkRow(id, url, cleanBookmarkTitle(rawTitle, host), host, added)
        if (out.size >= BOOKMARK_CAP) break
    }
    return out
}

/** The list back as the stored payload, the same field names the React Native store writes. */
internal fun bookmarksJson(list: List<BookmarkRow>): String =
    Json.toJson(
        list.map {
            linkedMapOf("id" to it.id, "url" to it.url, "title" to it.title, "host" to it.host, "addedAt" to it.addedAt)
        },
    )

/** One link read from a file. [addedAt] is milliseconds, or null when the file had no usable date. */
internal data class FileLink(val url: String, val title: String, val addedAt: Long?)

/** The result of appending file links to the saved list. Port of ImportMerge. */
internal data class ImportMerge(
    val list: List<BookmarkRow>,
    /** New bookmarks that made it in. */
    val added: Int,
    /** Links already saved, or repeated inside the file. */
    val duplicates: Int,
    /** New links that didn't fit under [BOOKMARK_CAP]. */
    val overCap: Int,
)

/**
 * File import: keeps [existing] as it is, then appends each link whose address isn't saved yet,
 * in file order, until [BOOKMARK_CAP]. Links are trusted only as far as normalizeBookmarkUrl
 * goes: a non-web address is dropped without a count. Port of mergeImported.
 */
internal fun mergeImported(existing: List<BookmarkRow>, links: List<FileLink>, now: Long, makeId: () -> String): ImportMerge {
    val out = existing.toMutableList()
    val keys = LinkedHashSet<String>()
    for (b in existing) normalizeBookmarkUrl(b.url).takeIf { it.isNotEmpty() }?.let(keys::add)
    var added = 0
    var duplicates = 0
    var overCap = 0
    for (l in links) {
        val key = normalizeBookmarkUrl(l.url)
        if (key.isEmpty()) continue
        if (!keys.add(key)) {
            duplicates++
            continue
        }
        if (out.size >= BOOKMARK_CAP) {
            overCap++
            continue
        }
        val host = bookmarkHostFrom(l.url)
        out += BookmarkRow(makeId(), l.url.trim(), cleanBookmarkTitle(l.title, host), host, l.addedAt ?: now)
        added++
    }
    return ImportMerge(out, added, duplicates, overCap)
}

private fun escapeBookmarkHtml(s: String): String =
    s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&#39;")

/**
 * The whole list as Netscape bookmark HTML, in list order, flat, with ADD_DATE in seconds.
 * Addresses are written exactly as saved, like Chrome's export. Port of bookmarksToHtml.
 */
internal fun bookmarksToHtml(list: List<BookmarkRow>): String {
    val rows =
        list.map { b ->
            val secs = b.addedAt / 1000
            val date = if (secs > 0) " ADD_DATE=\"$secs\"" else ""
            "    <DT><A HREF=\"${escapeBookmarkHtml(b.url)}\"$date>${escapeBookmarkHtml(b.title)}</A>"
        }
    val lines = ArrayList<String>()
    lines += "<!DOCTYPE NETSCAPE-Bookmark-file-1>"
    lines += "<!-- This is an automatically generated file. It will be read and overwritten. DO NOT EDIT! -->"
    lines += "<META HTTP-EQUIV=\"Content-Type\" CONTENT=\"text/html; charset=UTF-8\">"
    lines += "<TITLE>Bookmarks</TITLE>"
    lines += "<H1>Bookmarks</H1>"
    lines += "<DL><p>"
    lines += rows
    lines += "</DL><p>"
    lines += ""
    return lines.joinToString("\n")
}

/** maglev-bookmarks-YYYY-MM-DD.html, in the phone's local date. Port of bookmarksFileName. */
internal fun bookmarksFileName(now: Long): String =
    "maglev-bookmarks-" + SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(now)) + ".html"
