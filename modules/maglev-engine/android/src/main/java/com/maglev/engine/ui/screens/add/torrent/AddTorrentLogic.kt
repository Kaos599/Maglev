package com.maglev.engine.ui.screens.add.torrent

import com.maglev.engine.storage.Admission
import com.maglev.engine.service.StorageGuard
import com.maglev.engine.ui.data.DownloadRow
import com.maglev.engine.ui.data.TorrentRow
import java.net.URLDecoder
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * The Add Torrent decisions, pure JVM: what a piece of text is, the labels the screen puts on
 * its buttons, the file-list lines, and the space maths. Ports, in order:
 *
 * - `parseSource`, `parseMagnet`, `infoHashToMagnet`, `normalizeInfoHash` from
 *   `modules/maglev-engine/src/magnet.ts`;
 * - `isDownloadLink` from `modules/maglev-engine/src/downloadLink.ts`;
 * - `formatBytes` from `constants/format.ts`;
 * - `magnetName` from `utils/debridAdd.ts`;
 * - `folderLine`, `folderSpoken` from `components/files/FolderRow.tsx`;
 * - `roomBytes`, `overBytes`, `untickBiggestUntilFits`, `fitsWithoutFile` from
 *   `utils/addSpace.ts`;
 * - `admissionFree` from `utils/admission.ts` (the admission itself is the engine's
 *   `Admission.kt`, already shared: this port does not add a second judge);
 * - the `Phase` union and the action-bar labels from `app/add-torrent.tsx`.
 *
 * `AddTorrentLogicTest` proves each rule; `scripts/test-compose-add-torrent.js` keeps the copy
 * and the keys in step with the React Native source.
 */

// ---------------------------------------------------------------------------------------------
// What a piece of text is
// ---------------------------------------------------------------------------------------------

internal enum class ParsedKind { Magnet, Torrent }

/** A source the engine can read: a magnet (or bare hash) or a .torrent address or path. */
internal data class ParsedSource(
    val kind: ParsedKind,
    /** 40-character lowercase hex. For a .torrent without a known hash this is a stable placeholder. */
    val infoHash: String,
    val name: String?,
    val trackers: List<String>,
    val exactLength: Long?,
)

private const val BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

/** RFC 4648 base32 to lowercase hex. Throws on characters outside the alphabet, as the TS does. */
internal fun base32ToHex(base32: String): String {
    val bits = StringBuilder()
    val upper = base32.uppercase()
    for ((i, ch) in upper.withIndex()) {
        val v = BASE32.indexOf(ch)
        require(v >= 0) { "Invalid Base32 character at index $i: $ch" }
        bits.append(v.toString(2).padStart(5, '0'))
    }
    val hex = StringBuilder()
    var i = 0
    while (i + 4 <= bits.length) {
        hex.append(bits.substring(i, i + 4).toInt(2).toString(16))
        i += 4
    }
    return hex.toString().lowercase()
}

/** The 40-character lowercase hex info-hash for 40 hex or 32 base32 characters, or null. */
internal fun normalizeInfoHash(raw: String): String? {
    val h = raw.trim()
    if (Regex("^[0-9a-fA-F]{40}$").matches(h)) return h.lowercase()
    if (Regex("^[2-7a-zA-Z]{32}$").matches(h)) {
        return try {
            base32ToHex(h)
        } catch (_: IllegalArgumentException) {
            null
        }
    }
    return null
}

private fun safeDecode(s: String): String =
    try {
        URLDecoder.decode(s.replace("+", " "), "UTF-8")
    } catch (_: IllegalArgumentException) {
        s
    }

/** Parses a magnet URI. Null unless it carries a valid btih (40 hex or 32 base32). */
internal fun parseMagnet(uri: String): ParsedSource? {
    val clean = uri.trim()
    if (!Regex("^magnet:\\?", RegexOption.IGNORE_CASE).containsMatchIn(clean)) return null
    var infoHash: String? = null
    var name: String? = null
    var exactLength: Long? = null
    val trackers = mutableListOf<String>()
    for (pair in clean.substring(clean.indexOf('?') + 1).split('&')) {
        val eq = pair.indexOf('=')
        if (eq < 0) continue
        val key = pair.substring(0, eq).lowercase()
        val value = safeDecode(pair.substring(eq + 1))
        when {
            key == "xt" && infoHash == null -> {
                val m = Regex("^urn:btih:([a-zA-Z0-9]+)$", RegexOption.IGNORE_CASE).find(value)
                if (m != null) infoHash = normalizeInfoHash(m.groupValues[1])
            }
            key == "dn" && name == null -> name = value
            key == "xl" && Regex("^\\d+$").matches(value) -> exactLength = value.toLongOrNull()
            key == "tr" && value.isNotEmpty() && value !in trackers -> trackers += value
        }
    }
    val hash = infoHash ?: return null
    return ParsedSource(ParsedKind.Magnet, hash, name, trackers, exactLength)
}

/** True when the whole text is a bare info hash: exactly 40 hex or 32 base32 characters. */
private fun isBareInfoHash(text: String): Boolean {
    val t = text.trim()
    return Regex("^[0-9a-fA-F]{40}$").matches(t) || Regex("^[2-7a-zA-Z]{32}$").matches(t)
}

/** Turns a bare info hash into `magnet:?xt=urn:btih:<hex>`. Null for any other text. */
internal fun infoHashToMagnet(text: String): String? {
    if (!isBareInfoHash(text)) return null
    val hash = normalizeInfoHash(text) ?: return null
    return "magnet:?xt=urn:btih:$hash"
}

/**
 * Deterministic 40-hex stand-in hash for a .torrent source, the same FNV-1a mixing as
 * `pseudoHash` in magnet.ts: only the UI uses it (the engine reads the file's real hash).
 */
internal fun pseudoHash(input: String): String {
    val out = StringBuilder()
    for (seed in 0 until 5) {
        var h = 0x811c9dc5.toInt() xor (seed * 0x9e3779b1.toInt())
        for (ch in input) {
            h = h xor ch.code
            h *= 0x01000193
        }
        out.append(h.toUInt().toString(16).padStart(8, '0'))
    }
    return out.toString()
}

/**
 * Accepts a magnet URI, a bare info hash, an http(s) URL to a .torrent, or an absolute,
 * file or content path to a .torrent.
 */
internal fun parseSource(source: String): ParsedSource? {
    val clean = source.trim()
    if (clean.isEmpty()) return null
    if (Regex("^magnet:", RegexOption.IGNORE_CASE).containsMatchIn(clean)) return parseMagnet(clean)
    infoHashToMagnet(clean)?.let { return parseMagnet(it) }

    val isUrl = Regex("^https?://[^\\s/]+\\S*$", RegexOption.IGNORE_CASE).matches(clean)
    val isFile = Regex("^file://\\S+$", RegexOption.IGNORE_CASE).matches(clean) || (clean.startsWith("/") && !clean.contains('\u0000') && !clean.startsWith("//"))
    val isContent = Regex("^content://\\S+$", RegexOption.IGNORE_CASE).matches(clean)
    if (!isUrl && !isFile && !isContent) return null

    val pathPart = clean.split(Regex("[?#]"))[0]
    if (!isContent && !Regex("\\.torrent$", RegexOption.IGNORE_CASE).containsMatchIn(pathPart)) return null

    val base = safeDecode(pathPart.split('/').lastOrNull() ?: "").replace(Regex("\\.torrent$", RegexOption.IGNORE_CASE), "")
    return ParsedSource(ParsedKind.Torrent, pseudoHash(clean), base.ifEmpty { null }, emptyList(), null)
}

private val HTTP_URL = Regex("^(https?):\\/\\/([^\\s/?#]+)([^\\s?#]*)(\\?[^\\s#]*)?(#\\S*)?$", RegexOption.IGNORE_CASE)

private fun hostOf(authority: String): String = if ('@' in authority) authority.substring(authority.lastIndexOf('@') + 1) else authority

/** True when the link is one the download flow handles: http(s) and not a .torrent. */
internal fun isDownloadLink(text: String): Boolean {
    val t = text.trim()
    val m = HTTP_URL.find(t) ?: return false
    val host = hostOf(m.groupValues[2])
    if (host.isEmpty() || host.startsWith(":")) return false
    return !Regex("\\.torrent$", RegexOption.IGNORE_CASE).containsMatchIn(t.split(Regex("[?#]"))[0])
}

// ---------------------------------------------------------------------------------------------
// Sizes and time
// ---------------------------------------------------------------------------------------------

private val BYTE_UNITS = listOf("B", "KB", "MB", "GB", "TB")

/**
 * `formatBytes` from constants/format.ts: "0 B" for anything not positive, one decimal below
 * 100, none from 100 up, and 1023.5 of a unit rolls into the next ("1.0 GB", not "1024 MB").
 */
internal fun formatBytes(bytes: Long): String {
    if (bytes < 1) return "0 B"
    var i = floor(ln(bytes.toDouble()) / ln(1024.0)).toInt().coerceIn(0, BYTE_UNITS.lastIndex)
    var v = bytes / 1024.0.pow(i)
    if (v >= 1023.5 && i < BYTE_UNITS.lastIndex) {
        i += 1
        v /= 1024
    }
    val digits = if (i == 0 || v >= 99.95) 0 else 1
    return String.format(java.util.Locale.US, "%.${digits}f %s", v, BYTE_UNITS[i])
}

/** The resolve timer: minutes and seconds, two digits each ("02:05"). */
internal fun clock(ms: Long): String {
    val s = ms / 1000
    return "${(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}"
}

/** The secondary action appears after this long, as ResolveProgress does. */
internal const val START_NOW_AFTER_MS: Long = 5_000

internal fun startNowVisible(elapsedMs: Long): Boolean = elapsedMs >= START_NOW_AFTER_MS

/** What the resolve block says about the engine's activity, or null while there is nothing to say. */
internal fun resolveActivityLine(dht: Boolean, peersFound: Int): String =
    if (dht) {
        AddTorrentCopy.lookingForPeople + if (peersFound > 0) AddTorrentCopy.tryingAddresses(peersFound) else ""
    } else {
        AddTorrentCopy.askingTrackers
    }

// ---------------------------------------------------------------------------------------------
// The phases
// ---------------------------------------------------------------------------------------------

/** The add flow states, the same names as the `Phase` union in app/add-torrent.tsx. */
internal enum class AddTorrentPhase(val wire: String) {
    Input("input"),
    Validating("validating"),
    Invalid("invalid"),
    Resolving("resolving"),
    Timeout("timeout"),
    Error("error"),
    Duplicate("duplicate"),
    Preview("preview"),
    Adding("adding"),
    Added("added"),
    Debrid("debrid"),
    ;

    /** The preview and the adding state draw the file list. */
    val showsFiles: Boolean get() = this == Preview || this == Adding

    /** The resolve block: a magnet being read. */
    val resolving: Boolean get() = this == Resolving || this == Validating

    companion object {
        fun fromWire(wire: String): AddTorrentPhase? = entries.firstOrNull { it.wire == wire }
    }
}

// ---------------------------------------------------------------------------------------------
// The file list lines
// ---------------------------------------------------------------------------------------------

internal data class FolderLine(val line: String, val skipped: Boolean)

/**
 * "42.0 GB · 18 files", "37.8 of 42.0 GB · 17 of 18 files" or "Skipped · 27.4 GB · 3 files".
 * [noun] is what a Show kind counts ("videos") instead of "files".
 */
internal fun folderLine(totalBytes: Long, ticked: TickTotals, fileCount: Int, sizesKnown: Boolean = true, noun: String? = null): FolderLine {
    val total = formatBytes(totalBytes)
    fun files(n: Int) = if (noun != null) "$n $noun" else AddTorrentCopy.files(n)
    fun filesOf(k: Int, n: Int) = if (noun != null) "$k of $n $noun" else AddTorrentCopy.filesOf(k, n)
    fun size(s: String) = if (sizesKnown) listOf(s) else emptyList()
    if (ticked.count == 0) return FolderLine((listOf(AddTorrentCopy.skipped) + size(total) + files(fileCount)).joinToString(" · "), true)
    if (ticked.count == fileCount) return FolderLine((size(total) + files(fileCount)).joinToString(" · "), false)
    val part = if (sizesKnown) listOf("${formatBytes(ticked.bytes)} of $total") else emptyList()
    return FolderLine((part + filesOf(ticked.count, fileCount)).joinToString(" · "), false)
}

/** What a screen reader says for a folder: "Season 1, folder, 18 files, all ticked". */
internal fun folderSpoken(name: String, fileCount: Int, ticked: Int, extra: String? = null, noun: String? = null): String {
    val state = when {
        ticked == fileCount -> AddTorrentCopy.tickedAll
        ticked == 0 -> AddTorrentCopy.tickedNone
        else -> AddTorrentCopy.tickedSome(ticked, fileCount)
    }
    val count = if (noun != null) "$fileCount $noun" else AddTorrentCopy.files(fileCount)
    return listOfNotNull(name, AddTorrentCopy.folderWord, count, state, extra).joinToString(", ")
}

/** "3.2 MB · 12 files", the line under the torrent's name. */
internal fun metaLine(totalBytes: Long, fileCount: Int): String = "${formatBytes(totalBytes)} · ${AddTorrentCopy.files(fileCount)}"

/** The action bar's main label before a service is involved. */
internal fun startLabel(selectedCount: Int, selectedBytes: Long): String =
    if (selectedCount == 0) AddTorrentCopy.selectFileToStart else AddTorrentCopy.startDownload(formatBytes(selectedBytes))

// ---------------------------------------------------------------------------------------------
// Space
// ---------------------------------------------------------------------------------------------

/**
 * The free space to hand to `Admission.admit`: the smaller of the folder and the SAF target,
 * less the part of the storage reserve Admission does not already keep. Port of `admissionFree`.
 */
internal fun admissionFree(freeBytes: Long, totalBytes: Long?, targetFreeBytes: Long?): Long {
    val free = min(freeBytes, targetFreeBytes ?: freeBytes)
    val extra = max(0L, StorageGuard.reserve(totalBytes ?: 0L) - Admission.RESERVE_BYTES)
    return max(0L, free - extra)
}

/** The most torrent bytes the budget lets in: staging writes every byte twice, so the room is half the budget. */
internal fun roomBytes(budget: Long, stagingFactor: Int): Long = max(0L, budget / max(1, stagingFactor))

/** How far over the room the selection is, rounded up to a whole MB so unticking that much is always enough. */
internal fun overBytes(selectedBytes: Long, room: Long): Long {
    val mb = 1024L * 1024L
    return ceil(max(1L, selectedBytes - room).toDouble() / mb).toLong() * mb
}

/**
 * "Biggest first": untick the largest ticked files until the selection fits. Stops at one file
 * left; a tie goes to the lower index, so the answer is the same every time.
 */
internal fun untickBiggestUntilFits(files: List<TreeFile>, selected: Set<Int>, room: Long): Set<Int> {
    val next = selected.toMutableSet()
    var bytes = files.filter { it.index in selected }.sumOf { it.length }
    val ticked = files.filter { it.index in selected }.sortedWith(compareByDescending<TreeFile> { it.length }.thenBy { it.index })
    for (f in ticked) {
        if (bytes <= room || next.size <= 1) break
        next.remove(f.index)
        bytes -= f.length
    }
    return next
}

/** Would unticking this one file alone let the selection fit? Only asked while it does not fit. */
internal fun fitsWithoutFile(selectedBytes: Long, fileBytes: Long, room: Long, tickedCount: Int): Boolean =
    tickedCount > 1 && selectedBytes - fileBytes <= room

/**
 * What unfinished work on this phone still has to write, for the admission check: every row of the
 * one telemetry state, through the engine's own Admission rules.
 */
internal fun pendingNeedOf(torrents: List<TorrentRow>, downloads: List<DownloadRow>): Long {
    var need = 0L
    for (t in torrents) need += Admission.torrentNeed(t.finished, t.includedBytes, t.downloadedBytes, t.pausedBy)
    for (d in downloads) need += Admission.downloadNeed(d.state, d.size, d.downloaded, d.errorCode, null, d.pausedBy)
    return need
}

/** Free space of the folder a torrent would be saved into, as EngineHost.freeSpace answers it. */
internal data class FreeSpace(
    val freeBytes: Long,
    val totalBytes: Long?,
    val mode: String,
    val targetFreeBytes: Long?,
    val path: String?,
)

/** What reading a picked text file gave: its text, over the cap, or neither (unreadable). */
internal data class TextRead(val text: String? = null, val tooBig: Boolean = false)

internal fun freeSpaceOf(raw: Map<String, Any?>): FreeSpace? {
    if (raw["ok"] != true) return null
    val free = (raw["freeBytes"] as? Number)?.toLong() ?: return null
    return FreeSpace(
        freeBytes = free,
        totalBytes = (raw["totalBytes"] as? Number)?.toLong(),
        mode = raw["mode"] as? String ?: "direct",
        targetFreeBytes = (raw["targetFreeBytes"] as? Number)?.toLong(),
        path = raw["path"] as? String,
    )
}

/**
 * One-time handoff of the text being reviewed to the Add Links screen, the Kotlin twin of
 * utils/linkBatchHandoff.ts. It carries the raw text, not a parsed list: Add Links owns the full
 * link parser (kinds, names, ticked), and a second parser here would be a second source of truth.
 */
internal object AddLinksHandoff {
    private var nextId = 1
    private val held = linkedMapOf<String, String>()

    /** Keeps the text under a new id. Only the latest few are kept, so a forgotten one can't pile up. */
    fun put(text: String): String {
        val id = (nextId++).toString()
        held[id] = text
        while (held.size > 4) held.remove(held.keys.first())
        return id
    }

    /** The text for [id], or null when it was already taken or never existed. */
    fun take(id: String): String? = held.remove(id)
}

// ---------------------------------------------------------------------------------------------
// The engine's answers
// ---------------------------------------------------------------------------------------------

/** A torrent's file list, as the preview shows it. Port of the `Metadata` type. */
internal data class TorrentMeta(
    val infoHash: String,
    val name: String,
    val totalBytes: Long,
    val files: List<TorrentFile>,
)

/** One file of a torrent: the engine's `MetadataFile`, `TreeFile` for the list. */
internal data class TorrentFile(
    override val index: Int,
    override val path: String,
    override val length: Long,
) : TreeFile

/**
 * Reads a `resolveMetadata` answer (raw snake_case keys, as EngineHost returns them). Null
 * when it is not an ok answer or names no file list: never a half-made preview.
 */
internal fun metadataOf(raw: Map<String, Any?>): TorrentMeta? {
    if (raw["ok"] != true) return null
    val hash = (raw["info_hash"] as? String)?.lowercase() ?: return null
    val filesRaw = raw["files"] as? List<*> ?: return null
    val files =
        filesRaw.mapNotNull { entry ->
            @Suppress("UNCHECKED_CAST")
            val f = entry as? Map<String, Any?> ?: return@mapNotNull null
            TorrentFile(
                index = (f["index"] as? Number)?.toInt() ?: return@mapNotNull null,
                path = f["path"] as? String ?: return@mapNotNull null,
                length = (f["length"] as? Number)?.toLong() ?: 0L,
            )
        }
    val name = raw["name"] as? String ?: ""
    val total = (raw["total_bytes"] as? Number)?.toLong() ?: files.sumOf { it.length }
    return TorrentMeta(hash, name, total, files)
}

/** The failure code of an engine answer, or null when it succeeded or said no code. */
internal fun failureCode(raw: Map<String, Any?>): String? = if (raw["ok"] == true) null else raw["code"] as? String

/** The engine's own reason for a failure, for the plain-English line the screen shows. */
internal fun failureMessage(raw: Map<String, Any?>): String? =
    (raw["debug_message"] as? String) ?: (raw["message"] as? String)

/** True when an add failed because the engine is stopped and the automatic restart did not work. */
internal fun isEngineStopped(raw: Map<String, Any?>): Boolean =
    raw["code"] == "NOT_INITIALIZED" || raw["engine_stopped"] == true

/** The reason to show for a stopped engine, or the plain fallback when the engine gave none. */
internal fun engineStoppedBody(raw: Map<String, Any?>): String {
    val m = failureMessage(raw)
    if (m.isNullOrBlank() || (raw["code"] == "NOT_INITIALIZED" && "isn't running" in m)) return AddTorrentCopy.engineStoppedNoReason
    return m
}
