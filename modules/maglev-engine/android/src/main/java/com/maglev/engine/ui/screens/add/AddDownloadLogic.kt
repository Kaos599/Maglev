package com.maglev.engine.ui.screens.add

import com.maglev.engine.share.LinkFinder
import com.maglev.engine.share.ShareHosts
import com.maglev.engine.util.Bytes
import com.maglev.engine.videosites.VideoHosts

/**
 * The pure decisions of the Add a link screen (app/add-download.tsx): what the text in the field
 * is, where it goes, which error view an engine code gets and which of the three buttons can be
 * pressed. No Compose, no engine, no android.*: AddDownloadLogicTest runs every rule on the JVM.
 *
 * The link rules are the ones the RN screen imports, reusing their Kotlin homes: ShareHosts for a
 * cloud share link, VideoHosts for a video or music page, LinkFinder for a bare info hash and
 * Bytes for sizes. Where a rule had no Kotlin home it is ported here, beside the TS source it
 * follows (modules/maglev-engine/src/downloadLink.ts, magnet.ts, utils/linkRecognised.ts,
 * utils/downloadCopy.ts).
 */

/** The phases app/add-download.tsx moves through. */
internal enum class AddPhase { INPUT, PROBING, READING, READY, ADDING, ERROR }

/** What the link field shows about the text in it. */
internal enum class LinkField { EMPTY, TYPING, VALID, INVALID }

/** Where the text would go if Get info were pressed now, in submit's own order. */
internal enum class Incoming { TORRENT, TORRENT_HASH, NOT_A_LINK, CLOUD_SHARE, PLAYLIST, MUSIC, VIDEO, FILE }

/** "movie.final.mp4" splits into "movie.final" and ".mp4". */
internal data class NameParts(val base: String, val ext: String)

internal enum class NameProblem { EMPTY, SLASH }

/** A button's look: can it be pressed, is it spinning, has it morphed into its busy form. */
internal data class ActionState(val enabled: Boolean, val loading: Boolean = false, val morphed: Boolean = false)

/** What an error view offers first. `blocked` and `allowDevice` are the two the screen words itself. */
internal enum class ErrorPrimary { PASTE_ANOTHER, RETRY, BLOCKED, ALLOW_DEVICE }

/** One error view: the line under the title, the first action, and the title when the code has its own. */
internal data class ErrorView(val body: String, val primary: ErrorPrimary, val title: String? = null)

// --- links -----------------------------------------------------------------------------------

private val IGNORE_CASE = RegexOption.IGNORE_CASE
private val HTTP_URL = Regex("^(https?):\\/\\/([^\\s/?#]+)([^\\s?#]*)(\\?[^\\s#]*)?(#\\S*)?$", IGNORE_CASE)
private val HTTP_IN_TEXT = Regex("https?://[^\\s\"'<>]+", IGNORE_CASE)
private val TRAILING_PUNCTUATION = Regex("[.,;:!?)\\]}]+$")
private val TORRENT_TAIL = Regex("\\.torrent$", IGNORE_CASE)
private val SCHEME = Regex("^[a-z][a-z0-9+.-]*://", IGNORE_CASE)
private val HTTP_PREFIX = Regex("^https?://", IGNORE_CASE)
private val HOST_END = Regex("\\.[a-z]{2,}$", IGNORE_CASE)
private val PATH_ONLY = Regex("^https?://[^/?#]+(/[^?#]*)?", IGNORE_CASE)

private fun hostOf(authority: String): String =
    if (authority.contains('@')) authority.substring(authority.lastIndexOf('@') + 1) else authority

/** The one http(s) link with a host in [raw], trimmed, or null: `parseDownloadUrl` in downloadLink.ts. */
internal fun parseDownloadUrl(raw: String): String? {
    val url = raw.trim()
    val m = HTTP_URL.find(url) ?: return null
    val host = hostOf(m.groupValues[2])
    if (host.isEmpty() || host.startsWith(":")) return null
    return url
}

/** True when the link points at a .torrent file: the path (before ? or #) ends in .torrent. */
internal fun isTorrentUrl(url: String): Boolean = TORRENT_TAIL.containsMatchIn(url.trim().split(Regex("[?#]"))[0])

/** A link the download flow handles: http(s), not a .torrent. */
internal fun isDownloadLink(text: String): Boolean = parseDownloadUrl(text) != null && !isTorrentUrl(text)

/** A magnet or a link to a .torrent: those belong to Add torrent. */
internal fun isTorrentSource(text: String): Boolean {
    val t = text.trim()
    if (t.startsWith("magnet:", ignoreCase = true)) return true
    return parseDownloadUrl(t) != null && isTorrentUrl(t)
}

/** The first http(s) link inside shared text, trailing punctuation dropped; null when there is none. */
internal fun extractHttpUrl(text: String): String? {
    val found = HTTP_IN_TEXT.find(text)?.value ?: return null
    val url = TRAILING_PUNCTUATION.replace(found, "")
    return if (parseDownloadUrl(url) != null) url else null
}

/**
 * What pasted or typed text means: a magnet stays whole, otherwise the first web link inside it
 * ("Get it here https://x/a.zip" gives the link), otherwise the trimmed text unchanged.
 */
internal fun normalizeIncoming(text: String): String {
    val t = text.trim()
    if (t.startsWith("magnet:", ignoreCase = true)) return t
    return extractHttpUrl(t) ?: t
}

/** A bare 40 hex or 32 base32 hash as a magnet, or null: `infoHashToMagnet` in magnet.ts. */
internal fun infoHashMagnet(text: String): String? = LinkFinder.bareInfoHash(text)?.let { "magnet:?xt=urn:btih:$it" }

/**
 * Where [text] goes, in submit's order: a torrent (source or bare hash) to Add torrent, a cloud
 * share to the file probe, a playlist to Choose videos, a music page to Download options, a video
 * page to the video read, anything else to the file probe.
 */
internal fun classifyIncoming(text: String, hosts: List<VideoHosts.Host>): Incoming {
    val input = normalizeIncoming(text)
    if (isTorrentSource(input)) return Incoming.TORRENT
    if (infoHashMagnet(input) != null) return Incoming.TORRENT_HASH
    if (parseDownloadUrl(input) == null) return Incoming.NOT_A_LINK
    val cloud = ShareHosts.isShareLink(input)
    if (!cloud) {
        if (VideoHosts.isPlaylist(hosts, input)) return Incoming.PLAYLIST
        if (VideoHosts.isMusic(hosts, input) && VideoHosts.videoPage(hosts, input) != null) return Incoming.MUSIC
        if (VideoHosts.videoPage(hosts, input) != null) return Incoming.VIDEO
    }
    return if (cloud) Incoming.CLOUD_SHARE else Incoming.FILE
}

/** Get info can be pressed once there is text (the RN rule: `text.trim().length > 0`). */
internal fun canSubmit(text: String): Boolean = text.trim().isNotEmpty()

/**
 * The link field's state: the screen's error wins, then empty, then whether the text would be
 * accepted as a link (a magnet, a bare hash or an http(s) link), else typing.
 */
internal fun linkField(text: String, message: String?): LinkField = when {
    message != null -> LinkField.INVALID
    text.isBlank() -> LinkField.EMPTY
    isTorrentSource(text) || infoHashMagnet(text) != null || parseDownloadUrl(text) != null -> LinkField.VALID
    else -> LinkField.TYPING
}

// --- names -----------------------------------------------------------------------------------

/**
 * Splits "movie.final.mp4" into "movie.final" and ".mp4". A leading dot, a tail longer than 8
 * characters or whitespace after the dot is not an extension. The RN rule, character for character.
 */
internal fun splitName(name: String): NameParts {
    val i = name.lastIndexOf('.')
    if (i <= 0 || name.length - i > 9 || name.substring(i).any { it.isWhitespace() }) return NameParts(name, "")
    return NameParts(name.substring(0, i), name.substring(i))
}

/** Why a name can't be used, or null: empty, or it holds a path separator (baseNameProblem in videoSites.ts). */
internal fun baseNameProblem(name: String): NameProblem? {
    if (name.trim().isEmpty()) return NameProblem.EMPTY
    return if (name.contains('/') || name.contains('\\')) NameProblem.SLASH else null
}

/** The line under the name field for [problem]. */
internal fun nameError(problem: NameProblem?): String? = when (problem) {
    NameProblem.EMPTY -> AddDownloadCopy.enterFileName
    NameProblem.SLASH -> AddDownloadCopy.slashFileName
    null -> null
}

// --- buttons ---------------------------------------------------------------------------------

/**
 * Start: disabled when the download wouldn't fit, the name is bad or the folder is blocked,
 * and while a queued add runs; it morphs (its busy form) while a normal add runs.
 */
internal fun startButton(adding: Boolean, queuedAdd: Boolean, doesntFit: Boolean, nameInvalid: Boolean, saveBlocked: Boolean): ActionState =
    ActionState(
        enabled = !(doesntFit || nameInvalid || saveBlocked || (adding && queuedAdd)),
        morphed = adding && !queuedAdd,
    )

/** Add to queue: spins while a queued add runs, and is disabled while a normal add runs or the name is bad. */
internal fun queueButton(adding: Boolean, queuedAdd: Boolean, nameInvalid: Boolean, saveBlocked: Boolean): ActionState =
    ActionState(
        enabled = !((adding && !queuedAdd) || nameInvalid || saveBlocked),
        loading = adding && queuedAdd,
    )

// --- lines -----------------------------------------------------------------------------------

/** `mobileDataLine` in constants/copy.ts: null when not on mobile data or the size is unknown. */
internal fun mobileDataLine(onMetered: Boolean, wifiOnly: Boolean, sizeBytes: Long?, exact: Boolean = true): String? {
    if (!onMetered) return null
    if (wifiOnly) return AddDownloadCopy.waitsForWifi
    if (sizeBytes == null || sizeBytes <= 0L) return null
    return AddDownloadCopy.mobileData(Bytes.sizeLabel(sizeBytes, exact))
}

/** The post sites whose pages are posts, not videos (POST_SITES in utils/linkRecognised.ts). */
private val POST_SITES = setOf("Instagram", "X", "Reddit", "Tumblr", "LinkedIn")

/** Google Docs, Sheets, Slides and Forms have no file behind the link. */
private val GOOGLE_APPS = mapOf(
    "document" to "Google Docs",
    "spreadsheets" to "Google Sheets",
    "presentation" to "Google Slides",
    "forms" to "Google Forms",
)

private data class UrlParts(val host: String, val path: String, val segments: List<String>)

private fun urlParts(url: String): UrlParts? {
    val m = Regex("^(https?):\\/\\/([^/?#]*)([^?#]*)", IGNORE_CASE).find(url.trim()) ?: return null
    val host = hostOf(m.groupValues[2]).replace(Regex(":\\d*$"), "").lowercase().trimEnd('.')
    if (host.isEmpty()) return null
    val path = m.groupValues[3]
    return UrlParts(host, path, path.split('/').filter { it.isNotEmpty() })
}

/** The site a cloud share link is on and whether it is a folder, or null: `shareSite` in linkRecognised.ts. */
private fun shareSite(url: String): Pair<String, Boolean>? {
    val kind = ShareHosts.recognise(url) ?: return null
    val p = urlParts(url) ?: return null
    val folder = kind == ShareHosts.Kind.FOLDER
    if (p.host.contains("google.com")) {
        val first = p.segments.firstOrNull() ?: ""
        if (kind == ShareHosts.Kind.NOT_A_FILE) {
            if (first == "forms") return null
            return (GOOGLE_APPS[first] ?: "Google Drive") to folder
        }
        return "Google Drive" to folder
    }
    return (if (p.host.contains("mediafire")) "MediaFire" else "OneDrive") to folder
}

/** The host as the field shows it: lower case, no www/m/music prefix, no trailing dot. */
private fun displayHost(url: String): String? {
    val m = Regex("^https?://(?:[^/?#@]*@)?([^/?#:]+)", IGNORE_CASE).find(url) ?: return null
    return m.groupValues[1].lowercase().trimEnd('.').replace(Regex("^(?:www|m|music)\\."), "")
}

/**
 * "YouTube video", "Instagram post", "JioSaavn song" or "Link to example.com" for the field's help
 * line; null for anything that isn't a whole web link (empty, a magnet, half-typed text).
 * `recognisedLink` in utils/linkRecognised.ts, over the same Kotlin host list.
 */
internal fun recognisedLine(text: String, hosts: List<VideoHosts.Host>): String? =
    recognisedWhat(text, hosts)?.let { AddDownloadCopy.recognised(it) }

/** The "what" half: "YouTube video", "Google Drive file", "Link to example.com". */
private fun recognisedWhat(text: String, hosts: List<VideoHosts.Host>): String? {
    var u = text.trim()
    if (u.isEmpty() || u.any { it.isWhitespace() } || u.startsWith("magnet:", ignoreCase = true)) return null
    if (!SCHEME.containsMatchIn(u)) u = "https://$u"
    if (!HTTP_PREFIX.containsMatchIn(u)) return null
    val host = displayHost(u) ?: return null
    if (!HOST_END.containsMatchIn(host)) return null
    shareSite(u)?.let { (site, folder) -> return AddDownloadCopy.recognisedShare(site, folder) }
    val videoSite = VideoHosts.videoPage(hosts, u)
    if (videoSite != null) {
        val site = videoSite.name
        if (VideoHosts.isMusic(hosts, u)) {
            val path = PATH_ONLY.find(u)?.groupValues?.getOrNull(1).orEmpty().ifEmpty { "/" }
            if (site == "JioSaavn") {
                if (VideoHosts.isPlaylist(hosts, u)) {
                    if (path.startsWith("/artist/")) return AddDownloadCopy.recognisedArtist(site)
                    if (path.startsWith("/featured/")) return AddDownloadCopy.recognisedFeatured(site)
                    return AddDownloadCopy.recognisedSongs(site)
                }
                return if (Regex("^/(?:s/)?song/").containsMatchIn(path)) AddDownloadCopy.recognisedSong(site) else AddDownloadCopy.recognisedOther(host)
            }
            return if (VideoHosts.isPlaylist(hosts, u)) AddDownloadCopy.recognisedSongs(site) else AddDownloadCopy.recognisedSong(site)
        }
        if (site.isNotEmpty()) {
            return if (site in POST_SITES) AddDownloadCopy.recognisedPost(site) else AddDownloadCopy.recognisedVideo(site)
        }
    }
    return AddDownloadCopy.recognisedOther(host)
}

// --- errors ----------------------------------------------------------------------------------

/** A 4xx a second try will not change (not a timeout or too many requests). */
private fun isFinal4xx(status: Int?): Boolean = status != null && status in 400..499 && status != 408 && status != 429

/**
 * The error view for a failed probe: `probeErrorView` in utils/downloadCopy.ts, for the Add screen
 * (there is a field to paste into). The engine's own words show for the codes that have none.
 */
internal fun probeErrorView(code: String?, message: String?, httpStatus: Int?): ErrorView {
    val k = code.orEmpty().uppercase()
    if (k == "NETWORK") return ErrorView(AddDownloadCopy.noConnectionBody, ErrorPrimary.RETRY, AddDownloadCopy.noConnection)
    if (k == "LAN_ADDRESS") return ErrorView(AddDownloadCopy.lanText + " " + AddDownloadCopy.lanBody, ErrorPrimary.ALLOW_DEVICE)
    if (k == "BLOCKED") return ErrorView(AddDownloadCopy.blockedBody, ErrorPrimary.BLOCKED)
    if (k == "NOT_A_FILE") return ErrorView(AddDownloadCopy.notAFileBody, ErrorPrimary.PASTE_ANOTHER)
    if (k == "AUTH_REQUIRED") return ErrorView(AddDownloadCopy.authBody, ErrorPrimary.PASTE_ANOTHER)
    if (k == "LINK_REFUSED") return ErrorView(AddDownloadCopy.refusedBody, ErrorPrimary.PASTE_ANOTHER)
    val body = message?.takeIf { it.isNotEmpty() } ?: AddDownloadCopy.somethingWentWrong
    if (k == "SHARE_PRIVATE" || k == "SHARE_NOT_A_FILE" || k == "SHARE_FOLDER" || k == "SHARE_GONE") return ErrorView(body, ErrorPrimary.PASTE_ANOTHER)
    if (k == "HTTP_STATUS" && isFinal4xx(httpStatus)) return ErrorView(body, ErrorPrimary.PASTE_ANOTHER)
    return ErrorView(body, ErrorPrimary.RETRY)
}

/** True when an add failed because the engine is stopped (isEngineStopped in utils/addErrorNotice.ts). */
internal fun isEngineStopped(answer: AddAnswer): Boolean = answer.code == "NOT_INITIALIZED"

/** The reason an add to a stopped engine gives: the engine's words, or the plain fallback. */
internal fun engineStoppedBody(answer: AddAnswer): String {
    val m = answer.message
    if (m.isNullOrEmpty() || (answer.code == "NOT_INITIALIZED" && m.contains("isn't running"))) return AddDownloadCopy.stoppedNoReason
    return m
}

/** The line an add failure shows when the engine did not stop (the RN maps sign-in codes; that copy is not ported yet). */
internal fun startFailureText(answer: AddAnswer): String = AddDownloadCopy.startDownloadFailed

/**
 * The line a video-read code shows. Only the messages this slice needs are ported from
 * VIDEO_SITE_MESSAGES (utils/videoSites.ts); any other code reads as a failed read, which is the
 * RN fallback too.
 */
internal fun siteMessage(code: String?): String = when (code?.uppercase()) {
    "SITE_NO_VIDEO" -> AddDownloadCopy.siteNoVideo
    "SITE_NO_FORMAT" -> AddDownloadCopy.siteNoFormat
    "NETWORK" -> AddDownloadCopy.siteNetwork
    "SITE_NOT_SUPPORTED" -> AddDownloadCopy.siteNotSupported
    "SITE_NEEDS_LOGIN", "SIGN_IN_MISSING" -> AddDownloadCopy.siteNeedsLogin
    else -> AddDownloadCopy.siteFailed
}
