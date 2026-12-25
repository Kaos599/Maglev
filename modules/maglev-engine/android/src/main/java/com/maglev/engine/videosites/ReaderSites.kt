package com.maglev.engine.videosites

import android.content.Context
import android.util.Log
import com.maglev.engine.share.ShareHosts
import org.json.JSONObject

/**
 * The check "is this link a file?" is not the last word for a site the video reader knows: such a site can answer it with
 * an error, with nothing, or with JSON or a script, although its page holds a video. As utils/readerSites.ts, rule for
 * rule; the list is `constants/readerSites.json`, copied into the APK beside the video hosts.
 */
object ReaderSites {
    /** What the check's answer leads to: save the file, read the page once, or show the answer now. */
    enum class Then { FILE, PAGE, FINAL }

    private const val ASSET = "readerSites.json"
    private const val TAG = "MaglevReaderSites"

    @Volatile private var cached: Set<String>? = null

    /** Endings of a web page's address. Any other ending names a file. A site's player is often a `.js` address. */
    private val PAGE_ENDING = Regex("^(?:html?|xhtml|shtml|php\\d?|aspx?|jspx?|cfm|cgi|do|js)$", RegexOption.IGNORE_CASE)
    private val ENDING = Regex("\\.([a-z0-9]{1,5})$", RegexOption.IGNORE_CASE)
    private val DATA_TYPE = Regex("^(?:application|text)/(?:[\\w.-]+\\+)?(?:json|javascript|x-javascript|ecmascript)\\s*(?:;|$)", RegexOption.IGNORE_CASE)

    /** Empty when the asset can't be read: links then keep the answer of the check. */
    private fun sites(context: Context): Set<String> {
        cached?.let { return it }
        val list = try {
            context.assets.open(ASSET).use { parse(it.readBytes().toString(Charsets.UTF_8)) }
        } catch (t: Throwable) {
            Log.w(TAG, "couldn't read $ASSET: ${t.javaClass.simpleName}")
            emptySet()
        }
        if (list.isNotEmpty()) cached = list
        return list
    }

    internal fun parse(text: String): Set<String> {
        val arr = JSONObject(text).optJSONArray("sites") ?: return emptySet()
        return (0 until arr.length()).mapTo(HashSet()) { arr.optString(it).lowercase() }
    }

    /** True when the address ends in a file name ("/a/film.mp4", "/data.json"), so a page is not what it opens. */
    private fun namesFile(url: String): Boolean {
        val ending = ENDING.find(VideoHosts.pathOf(url).substringAfterLast('/'))?.groupValues?.get(1) ?: return false
        return ending.any { it.isLetter() } && !PAGE_ENDING.matches(ending)
    }

    private fun knows(sites: Set<String>, url: String): Boolean {
        val labels = VideoHosts.hostOf(url)?.split('.') ?: return false
        return labels.indices.any { labels.drop(it).joinToString(".") in sites }
    }

    /** The link may be a page of a site the reader knows. A cloud share link and an address that names a file never are. */
    internal fun mayBePage(sites: Set<String>, hosts: List<VideoHosts.Host>, url: String): Boolean =
        (VideoHosts.siteOf(hosts, url) != null || knows(sites, url)) && !ShareHosts.isShareLink(url) && !namesFile(url)

    fun mayBePage(context: Context, url: String): Boolean = mayBePage(sites(context), VideoHosts.all(context), url)

    /**
     * What a `probeUrl` answer leads to. A web page and a refusal lead to a read for any link. An error, no answer, and
     * JSON or a script lead there only when [mayBePage]; when the page then holds nothing, the answer is shown after all.
     * A busy server (429, 503) and a sign-in (401) are always final.
     */
    fun afterCheck(probe: Map<String, Any?>, mayBePage: Boolean): Then {
        if (probe["ok"] == true) return if (mayBePage && DATA_TYPE.containsMatchIn((probe["content_type"] as? String ?: "").trim())) Then.PAGE else Then.FILE
        val code = (probe["code"] as? String)?.uppercase()
        if (code == "NOT_A_FILE" || code == "LINK_REFUSED" || code == "SITE_CHECK") return Then.PAGE
        if (!mayBePage) return Then.FINAL
        // INTERNAL is what the check says when its own time ran out.
        if (code == "NETWORK" || code == "INTERNAL") return Then.PAGE
        val status = (probe["http_status"] as? Number)?.toInt() ?: 0
        return if (code == "HTTP_STATUS" && status !in setOf(401, 429, 503)) Then.PAGE else Then.FINAL
    }
}
