package com.maglev.engine.ui.screens.add.links

import com.maglev.engine.share.LinkFinder
import com.maglev.engine.share.LinkFinder.FoundKind
import com.maglev.engine.share.LinkFinder.FoundLink

/**
 * The pure decisions of Add Links (`app/add-links.tsx` plus the pure helpers it reads):
 * `utils/linkBatch.ts` (rows, ticks, queue entries, Transfers matching), `utils/alreadyDownloaded.ts`
 * (the finished-download check), `components/browser/saveTo.ts` and `utils/saveChoice.ts`
 * (the Save-to choice a batch can say as one folder), and `utils/videoPlaylist.ts`
 * (which quality a video page starts on).
 *
 * The parsing itself is not here: `LinkFinder` is the one Kotlin twin of linkBatch.ts, and this
 * file only turns its found links into rows. No android.* imports.
 */

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

/** The three filters over the list (add-links.tsx `Filter`). */
internal enum class LinkFilter { ALL, TICKED, NOT_TICKED }

/** One review row: the link, whether Transfers already has it, whether it can be ticked, and its line. */
internal data class LinkRow(
    val link: FoundLink,
    val have: Boolean,
    val canTick: Boolean,
    val line: String,
)

/** Every kind that would join the torrent network: a magnet, a bare hash, and a .torrent link alike. */
internal val TORRENT_KINDS: Set<FoundKind> = setOf(FoundKind.TORRENT, FoundKind.HASH, FoundKind.TORRENT_FILE)

/** Kinds that can never be ticked. */
internal val NEVER_TICKED: Set<FoundKind> = setOf(FoundKind.PLAYLIST, FoundKind.OWN_NETWORK, FoundKind.UNSUPPORTED)

/** The name a row shows: what the link carries, else a plain word for its kind (`nameOf`). */
internal fun nameOf(link: FoundLink): String = when {
    link.name != null -> link.name
    link.kind == FoundKind.HASH -> AddLinksCopy.lineHashName
    link.kind == FoundKind.TORRENT -> AddLinksCopy.lineTorrent
    else -> link.url.replace(Regex("^[a-z]+://(?:www\\.)?", RegexOption.IGNORE_CASE), "")
}

/** The line under a row's name (`lineOf`): where it goes, or why it can't. */
internal fun lineOf(link: FoundLink, have: Boolean, serviceOn: Boolean): String {
    if (have) return AddLinksCopy.lineInTransfers
    if (serviceOn && link.kind in TORRENT_KINDS) return AddLinksCopy.lineServiceOn
    val host = LinkFinder.hostOf(link.url)
    return when (link.kind) {
        FoundKind.TORRENT -> AddLinksCopy.lineTorrent
        FoundKind.HASH -> AddLinksCopy.lineHash
        FoundKind.TORRENT_FILE -> AddLinksCopy.lineTorrentFile(host)
        FoundKind.PLAYLIST -> AddLinksCopy.linePlaylist
        FoundKind.OWN_NETWORK -> AddLinksCopy.lineOwnNetwork
        FoundKind.UNSUPPORTED -> AddLinksCopy.lineUnsupported
        FoundKind.VIDEO -> AddLinksCopy.lineVideo(host)
        FoundKind.STREAM -> AddLinksCopy.lineStream(host)
        FoundKind.FILE -> AddLinksCopy.lineFile(host)
        else -> AddLinksCopy.lineLater
    }
}

/** The rows of the list, in the order found. */
internal fun linkRows(links: List<FoundLink>, haveKeys: Set<String>, serviceOn: Boolean): List<LinkRow> =
    links.map { link ->
        val magnet = link.kind in TORRENT_KINDS
        LinkRow(
            link = link,
            have = link.key in haveKeys,
            canTick = link.kind !in NEVER_TICKED && !(serviceOn && magnet),
            line = lineOf(link, link.key in haveKeys, serviceOn),
        )
    }

/** The first look's ticks: every tickable, plain row, up to the cap (the RN `tickedNow` default). */
internal fun firstTicked(rows: List<LinkRow>, cap: Int = LinkFinder.MAX_LINKS): Set<String> =
    rows.asSequence().filter { it.canTick && it.link.ticked && !it.have }.map { it.link.key }.take(cap).toSet()

/** Select all: every tickable row that isn't already in Transfers and isn't a bare hash, up to the cap. */
internal fun selectAllKeys(rows: List<LinkRow>, cap: Int = LinkFinder.MAX_LINKS): Set<String> =
    rows.asSequence()
        .filter { it.canTick && !it.have && it.link.kind != FoundKind.HASH }
        .map { it.link.key }
        .take(cap)
        .toSet()

/** Adds or removes one tick; a tick past the cap is ignored (the RN `toggle`). */
internal fun toggleTicked(ticked: Set<String>, key: String, on: Boolean, cap: Int = LinkFinder.MAX_LINKS): Set<String> = when {
    on && ticked.size >= cap -> ticked
    on -> ticked + key
    else -> ticked - key
}

/** The rows the filter shows. */
internal fun shownRows(rows: List<LinkRow>, filter: LinkFilter, ticked: Set<String>): List<LinkRow> = rows.filter {
    when (filter) {
        LinkFilter.ALL -> true
        LinkFilter.TICKED -> it.link.key in ticked
        LinkFilter.NOT_TICKED -> it.link.key !in ticked
    }
}

/**
 * The summary line: found, ticked, already in Transfers and can't be added, joined by a middle dot.
 * The last two only when they have something to say (the RN `.filter(Boolean).join(' · ')`).
 */
internal fun countsLine(count: Int, ticked: Int, inTransfers: Int, cantAdd: Int): String =
    listOfNotNull(
        AddLinksCopy.foundCount(count),
        AddLinksCopy.tickedCount(ticked),
        if (inTransfers > 0) AddLinksCopy.inTransfersCount(inTransfers) else null,
        if (cantAdd > 0) AddLinksCopy.cantAddCount(cantAdd) else null,
    ).joinToString(" · ")

/** The title a row shows: its name, then how many copies the text had (`title` in renderItem). */
internal fun rowTitle(link: FoundLink): String {
    val name = nameOf(link)
    return if (link.times > 1) "$name  ${link.times}×" else name
}

/** What a row says to a screen reader: the name and the line, never the count (the RN `label`). */
internal fun rowA11yLabel(link: FoundLink, line: String): String = "${nameOf(link)}, $line"

// ---------------------------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------------------------

/** One entry of a batch as the engine takes it (`QueueEntry`). */
internal data class QueueEntry(val kind: String, val url: String, val title: String? = null)

/** The longest title sent with an entry. */
private const val ENTRY_TITLE_MAX = 200

/**
 * What goes to the engine for the ticked links, in order, at most the cap. A bare hash goes as a magnet and a
 * `.torrent` link as a torrent; kinds that can never be added are left out rather than trusted to the caller.
 */
internal fun buildQueueEntries(links: List<FoundLink>, titleOf: (FoundLink) -> String = ::nameOf, cap: Int = LinkFinder.MAX_LINKS): List<QueueEntry> {
    val out = ArrayList<QueueEntry>()
    for (link in links) {
        if (out.size >= cap) break
        val entry = when (link.kind) {
            FoundKind.HASH -> QueueEntry("torrent", "magnet:?xt=urn:btih:${link.key.removePrefix("btih:")}")
            FoundKind.TORRENT, FoundKind.TORRENT_FILE -> QueueEntry("torrent", link.url)
            FoundKind.VIDEO -> QueueEntry("video", link.url)
            FoundKind.STREAM -> QueueEntry("stream", link.url)
            FoundKind.FILE -> QueueEntry("file", link.url)
            FoundKind.LINK -> QueueEntry("link", link.url)
            else -> continue
        }
        val title = titleOf(link).trim().take(ENTRY_TITLE_MAX)
        out.add(if (title.isNotEmpty()) entry.copy(title = title) else entry)
    }
    return out
}

/**
 * The `linkQueueStart` body: `{title, entries, quality, audio?, folder?, paused}`.
 * The audio snapshot is sent only for an audio quality, as the RN spreads it.
 */
internal fun queueRequest(
    entries: List<QueueEntry>,
    quality: String,
    folder: String?,
    paused: Boolean,
    audioFormat: String? = null,
    audioQuality: String? = null,
    mp3Bitrate: String? = null,
    title: String = AddLinksCopy.detailsTitle,
): Map<String, Any?> {
    val spec = LinkedHashMap<String, Any?>()
    spec["title"] = title
    spec["entries"] = entries.map { e ->
        val m = LinkedHashMap<String, Any?>()
        m["kind"] = e.kind
        m["url"] = e.url
        if (e.title != null) m["title"] = e.title
        m
    }
    spec["quality"] = quality
    if (quality == "audio") {
        spec["audio"] = mapOf("audioFormat" to audioFormat, "audioQuality" to audioQuality, "mp3Bitrate" to mp3Bitrate)
    }
    folder?.takeIf { it.isNotBlank() }?.let { spec["folder"] = it }
    spec["paused"] = paused
    return spec
}

/** A shared list's id is a file name on the phone, so it may only hold letters, digits, `-` and `_`. */
internal fun isSafeShareId(id: String): Boolean = Regex("^[A-Za-z0-9_-]{1,64}$").matches(id)

/** True when an add failed because the native engine is stopped (utils/addErrorNotice.ts isEngineStopped). */
internal fun isEngineStopped(code: String?, engineStopped: Boolean?): Boolean = code == "NOT_INITIALIZED" || engineStopped == true

/**
 * The body for a stopped engine: the real reason, or a plain fallback when the engine gave none.
 * The bare "isn't running" text is what a failed restart replaces, so it is not shown as a reason.
 */
internal fun engineStoppedBody(code: String?, message: String?): String {
    if (message.isNullOrEmpty() || (code == "NOT_INITIALIZED" && message.contains("isn't running"))) return AddLinksCopy.engineStoppedNoReason
    return message
}

// ---------------------------------------------------------------------------------------------
// Already in Transfers
// ---------------------------------------------------------------------------------------------

/** A download as the matching reads it: the fields of DownloadSnapshot it needs. */
internal data class DownloadFact(val state: String, val pageUrl: String?, val urlDisplay: String)

private val TRACKING = Regex("^(utm_.*|si|s|t|feature|ref|ref_src|ref_url|fbclid|igsh|igshid|pp)$", RegexOption.IGNORE_CASE)

/**
 * One key per page for the finished-download check (`linkKey` in alreadyDownloaded.ts): lower-case host
 * without www or m, x.com and twitter.com alike, youtu.be as youtube.com/watch, no tracking.
 */
internal fun linkKey(url: String?): String {
    val m = Regex("^https?://([^/?#]+)([^?#]*)(\\?[^#]*)?", RegexOption.IGNORE_CASE).find((url ?: "").trim()) ?: return ""
    var host = m.groupValues[1].lowercase().replace(Regex("^(www|m|mobile)\\."), "")
    var path = if (m.groupValues[2] == "/") "" else m.groupValues[2].trimEnd('/')
    val params = m.groupValues[3].removePrefix("?").split('&').filter { it.isNotEmpty() }.toMutableList()
    if (host == "twitter.com") host = "x.com"
    if (host == "youtu.be") {
        params.add(0, "v=" + path.removePrefix("/"))
        host = "youtube.com"
        path = "/watch"
    }
    val kept = params.filter { !TRACKING.matches(it.substringBefore('=')) }.sorted()
    return host + path + (if (kept.isEmpty()) "" else "?" + kept.joinToString("&"))
}

/**
 * The finished download that is the link being added, or null (`findFinishedDownload`): its page, or its
 * own link when that has no query.
 */
internal fun findFinishedDownload(link: String, downloads: List<DownloadFact>): DownloadFact? {
    val key = linkKey(link)
    if (key.isEmpty()) return null
    val hasQuery = key.contains("?")
    return downloads.firstOrNull { d ->
        if (d.state != "finished") return@firstOrNull false
        if (d.pageUrl != null && linkKey(d.pageUrl) == key) return@firstOrNull true
        !hasQuery && d.pageUrl == null && linkKey(d.urlDisplay) == key
    }
}

/**
 * Marks links already in Transfers (`matchTransfers`): a torrent whose id is the info hash, a video page
 * whose saved page link has the same key, and any link whose download already finished.
 */
internal fun matchTransfers(found: List<FoundLink>, torrentIds: List<String>, downloads: List<DownloadFact>): Set<String> {
    val ids = torrentIds.map { it.lowercase() }.toSet()
    val pages = downloads.mapNotNull { it.pageUrl }.map { LinkFinder.batchKey(it) }.toSet()
    val have = HashSet<String>()
    for (f in found) {
        when {
            f.kind == FoundKind.TORRENT || f.kind == FoundKind.HASH -> if (f.key.removePrefix("btih:") in ids) have.add(f.key)
            f.kind == FoundKind.VIDEO && f.key in pages -> have.add(f.key)
            findFinishedDownload(f.url, downloads) != null -> have.add(f.key)
        }
    }
    return have
}

// ---------------------------------------------------------------------------------------------
// Save to: the part a batch can say as one folder
// ---------------------------------------------------------------------------------------------

/** Where one download goes, as the Save-to card offers it (`SaveChoice` in saveChoice.ts). */
internal sealed interface SaveChoice {
    data object Default : SaveChoice

    data object Auto : SaveChoice

    data class Type(val id: String) : SaveChoice

    data class Folder(val path: String) : SaveChoice
}

/** The type folder names, in the schema's order (SORT_CATEGORY_IDS). */
internal val SORT_CATEGORY_IDS: List<String> = listOf("videos", "music", "documents", "archives", "apps", "images", "other")

/** What a queue can say about its folder: a plain path, or null for "the engine decides". */
internal data class QueueFolder(val folder: String?)

/** The settings a Save-to decision reads. */
internal data class SaveContext(val root: String?, val sortEnabled: Boolean, val folders: Map<String, String>)

/** A safe folder name: no separators, no `..`, no hidden folder, no reserved characters, at most 64 characters (`subfolderName`). */
internal fun subfolderName(input: String): String {
    var n = input.replace(Regex("[\\u0000-\\u001f\\u007f]"), "").replace(Regex("[\\\\/:*?\"<>|]"), "")
    while (n.contains("..")) n = n.replace("..", "")
    n = n.replace(Regex("\\s+"), " ").trim().replace(Regex("^\\.+"), "").trim()
    n = n.take(64).replace(Regex("[. ]+$"), "")
    return n
}

/** The folder a subfolder goes under: the real download path, or null while the folder is staged (`saveRoot`). */
internal fun saveRoot(storagePath: String?, downloadFolderMode: String?): String? =
    if (downloadFolderMode == "staging") null else storagePath?.ifEmpty { null }

/** `<root>/<name>`, or null when the name is empty after cleaning (`saveFolder`). */
internal fun saveFolder(root: String, name: String): String? {
    val clean = subfolderName(name)
    if (clean.isEmpty()) return null
    return "${root.replace(Regex("/+$"), "")}/$clean"
}

/** `<root>/<name>` with one slash between, or null with no root (`under` in saveChoice.ts). */
private fun under(root: String?, name: String): String? {
    val clean = subfolderName(name)
    if (root == null || clean.isEmpty()) return null
    return "${root.replace(Regex("/+$"), "")}/$clean"
}

/** What is in force: the pick, or the settings' choice; a "by type" pick is void when the setting is off (`effectiveChoice`). */
internal fun effectiveChoice(picked: SaveChoice?, sortEnabled: Boolean): SaveChoice = when {
    picked == null -> if (sortEnabled) SaveChoice.Auto else SaveChoice.Default
    picked == SaveChoice.Auto && !sortEnabled -> SaveChoice.Default
    else -> picked
}

/** The plain path of one type folder, or null while the download folder is staged (`typeFolderPath`). */
internal fun typeFolderPath(root: String?, folders: Map<String, String>, id: String): String? = under(root, folders[id].orEmpty())

/**
 * The folder a queue sends (`queueFolder`): Default is the download folder itself while sorting is on, a type is
 * its folder under it, "by type" and "no folder" need none. Null when the choice can't be said as one folder.
 */
internal fun queueFolder(choice: SaveChoice, ctx: SaveContext): QueueFolder? = when (choice) {
    SaveChoice.Auto -> QueueFolder(null)
    SaveChoice.Default -> if (!ctx.sortEnabled) QueueFolder(null) else ctx.root?.let { QueueFolder(it.replace(Regex("/+$"), "")) }
    is SaveChoice.Type -> typeFolderPath(ctx.root, ctx.folders, choice.id)?.let { QueueFolder(it) }
    is SaveChoice.Folder -> QueueFolder(choice.path)
}

/** The same choice twice, for deciding which chip is selected (`sameChoice`). */
internal fun sameChoice(a: SaveChoice, b: SaveChoice): Boolean = when {
    a is SaveChoice.Type && b is SaveChoice.Type -> a.id == b.id
    a is SaveChoice.Folder && b is SaveChoice.Folder -> a.path == b.path
    else -> a == b
}

/** Strips the Android primary-storage prefix so paths stay readable (`friendlySavePath`). */
internal fun friendlySavePath(path: String): String {
    val short = path.replace(Regex("^/storage/emulated/0/?"), "").replace(Regex("^/sdcard/?"), "")
    return short.ifEmpty { path }
}

/**
 * The destination and note under it on the card (`saveCardPreview`): the batch's plain cases.
 * A type folder keeps the RN wording ("Sorted by type").
 */
internal fun saveCardPreview(choice: SaveChoice, rootDisplay: String, folders: Map<String, String>, batch: Boolean): SavePreview = when (choice) {
    SaveChoice.Default -> SavePreview(friendlySavePath(rootDisplay), AddLinksCopy.noteDefault)
    is SaveChoice.Folder -> SavePreview(friendlySavePath(choice.path), AddLinksCopy.noteOnlyThis)
    is SaveChoice.Type -> {
        val root = friendlySavePath(rootDisplay)
        val name = folders[choice.id].orEmpty()
        val dest = if (name.isEmpty()) root else "${root.replace(Regex("/+$"), "")}/$name"
        SavePreview(dest, AddLinksCopy.sortedByType)
    }
    SaveChoice.Auto -> if (batch) SavePreview(friendlySavePath(rootDisplay), AddLinksCopy.noteBatchByType) else SavePreview(friendlySavePath(rootDisplay), null)
}

/** What the card shows under the title. */
internal data class SavePreview(val destination: String, val note: String?)

// ---------------------------------------------------------------------------------------------
// Video quality
// ---------------------------------------------------------------------------------------------

/**
 * The quality a video page starts on (`defaultPlaylistQuality`): Audio when the type is audio, 720p for
 * "ask" or 720, 480p for 480 or 360, else Best. The music-site rule needs a URL, which this screen
 * never passes.
 */
internal fun defaultPlaylistQuality(setting: String?, type: String?): String = when {
    type == "audio" -> "audio"
    setting == "ask" || setting == "720" -> "720p"
    setting == "480" || setting == "360" -> "480p"
    else -> "best"
}

/** The options row's video part, or null when no ticked row is a video page. */
internal fun videosPart(hasVideo: Boolean, quality: String): String? = if (hasVideo) "Videos ${AddLinksCopy.playlistQuality(quality)}" else null
