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

    /** What a site sends to its own pages' scripts: JSON, a script, XML or plain text. */
    private val PAGE_DATA = Regex("^(?:application|text)/(?:[\\w.-]+\\+)?(?:json|javascript|x-javascript|ecmascript|xml|plain)\\s*(?:;|$)", RegexOption.IGNORE_CASE)
    private val DATA_ENDING = Regex("^(?:json|jsonp|m?js|xml|rss|txt)$", RegexOption.IGNORE_CASE)

    private val MOBILE = Regex("^(?:www|m|mobile)\\.")

    /**
     * What the server itself says no with, or that there is nothing here. It is said at once and never followed by a read,
     * whatever page comes with it: a sign-in (401), a paywall (402), a proxy that wants a password (407), a network that wants
     * a sign-in (511), a page that is gone (404, 410), too many asks (429), a page closed for legal reasons (451) and a site
     * that is overloaded or used up (509, 529). So is a plain 503. A 403 is not among them, because it doesn't say why: many
     * sites refuse the plain check and give the reader's own request the page. utils/readerSites.ts says more.
     */
    internal val SAID_NO = setOf(401, 402, 404, 407, 410, 429, 451, 509, 511, 529)

    /** A label of a host people sign in on ("accounts.", "login."). */
    private val SIGN_IN_LABELS = setOf("accounts", "login", "passport", "signin", "auth", "sso", "id")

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

    /**
     * The link's host is one whose pages the reader takes: a listed video site, a host in the list, or any host under a
     * `*.` entry, except one people sign in on. A company's other hosts (its mail, its accounts, its file store) never count:
     * a link there is often private or signed, and must not be asked for a second time.
     */
    internal fun knows(sites: Set<String>, hosts: List<VideoHosts.Host>, url: String): Boolean {
        val host = VideoHosts.hostOf(url) ?: return false
        val listed = host.replace(MOBILE, "")
        if (hosts.any { it.host == listed } || host.removePrefix("www.") in sites) return true
        val labels = host.split('.')
        return (1 until labels.size).any { i -> "*." + labels.drop(i).joinToString(".") in sites && labels.take(i).none { it in SIGN_IN_LABELS } }
    }

    /** The link may be a page of a site the reader knows. A cloud share link and an address that names a file never are. */
    internal fun mayBePage(sites: Set<String>, hosts: List<VideoHosts.Host>, url: String): Boolean =
        knows(sites, hosts, url) && !ShareHosts.isShareLink(url) && !namesFile(url)

    fun mayBePage(context: Context, url: String): Boolean = mayBePage(sites(context), VideoHosts.all(context), url)

    /**
     * True for a named file that is data and no media: JSON, a script, XML or plain text. The ending of its name goes first,
     * because many servers call any file plain text; a name with no ending of a file goes by the type.
     */
    internal fun isData(mime: String?, name: String?): Boolean {
        val ending = ENDING.find(name?.trim() ?: "")?.groupValues?.get(1)?.takeIf { e -> e.any { it.isLetter() } && !PAGE_ENDING.matches(e) || DATA_ENDING.matches(e) }
        if (ending != null) return DATA_ENDING.matches(ending)
        return PAGE_DATA.containsMatchIn((mime ?: "").trim())
    }

    /**
     * True for a read that failed before it could say what the page holds: its time was up, the phone had no connection, the
     * reader didn't start, or the site asked for a pause or an account. Such a page may still hold a video.
     */
    internal fun notRead(code: String): Boolean = code in NOT_READ || code.startsWith("SIGN_IN_")

    private val NOT_READ = setOf(
        VideoSites.READ_TIMEOUT, VideoSites.NETWORK, VideoSites.READER_FAILED, VideoSites.JS_ENGINE_FAILED, VideoSites.UNAVAILABLE,
        VideoSites.RESTORE_PENDING, VideoSites.OUTDATED, VideoSites.RATE_LIMITED, VideoSites.NEEDS_LOGIN, VideoSites.MAY_NEED_LOGIN,
        VideoSites.SIGN_IN_REFUSED, VideoSites.BLOCKED_WITH_SIGN_IN,
    )

    /**
     * What a `probeUrl` answer leads to. A web page and a refusal without a reason lead to a read for any link. Another
     * error, no answer, and JSON or a script lead there only when [mayBePage]. Only a video or sound really found replaces a
     * file; any other answer is shown when the page holds nothing.
     */
    fun afterCheck(probe: Map<String, Any?>, mayBePage: Boolean): Then {
        if (probe["ok"] == true) return if (mayBePage && DATA_TYPE.containsMatchIn((probe["content_type"] as? String ?: "").trim())) Then.PAGE else Then.FILE
        val status = (probe["http_status"] as? Number)?.toInt() ?: 0
        if (status in SAID_NO) return Then.FINAL
        val code = (probe["code"] as? String)?.uppercase()
        if (code == "NOT_A_FILE" || code == "LINK_REFUSED" || code == "SITE_CHECK") return Then.PAGE
        if (!mayBePage) return Then.FINAL
        // INTERNAL is what the check says when its own time ran out.
        if (code == "NETWORK" || code == "INTERNAL") return Then.PAGE
        return if (code == "HTTP_STATUS" && status != 503) Then.PAGE else Then.FINAL
    }
}
