package com.maglev.engine.ui.screens.feeds

import com.maglev.engine.ui.data.Feed
import com.maglev.engine.ui.data.FeedItem
import com.maglev.engine.ui.data.FeedState
import com.maglev.engine.ui.data.FeedStatus
import java.net.URI
import java.util.Locale
import kotlin.math.log
import kotlin.math.pow
import kotlin.math.roundToLong

/**
 * The Feeds tab's pure decisions, a 1:1 port of the helpers app/(tabs)/feeds.tsx and its rows
 * use: utils/feeds.ts (normalizeFeedUrl, hostOf, relativeTime), utils/feedsBadge.ts
 * (countNewFromStored), constants/format.ts (formatBytes), utils/addChecks.ts (the mobile-data
 * line) and utils/addErrorNotice.ts (an add failure as plain copy).
 *
 * Nothing here touches storage or the network; the screen and FeedsStore do that.
 */
internal const val ALL_FEEDS = "all"

/** One add's answer, as the screen shows it. */
internal sealed interface AddOutcome {
    data object Added : AddOutcome

    data object Duplicate : AddOutcome

    /** [stopped]: the engine is not running; the screen offers to start it and retry. */
    data class Failed(val title: String, val body: String?, val stopped: Boolean = false) : AddOutcome
}

internal object FeedsLogic {
    private val BYTE_UNITS = listOf("B", "KB", "MB", "GB", "TB")

    /** constants/format.ts formatBytes: binary units, one decimal below 100, whole from 100 up. */
    fun formatBytes(bytes: Long): String {
        if (bytes < 1) return "0 B"
        var i = (log(bytes.toDouble(), 1024.0).toInt()).coerceIn(0, BYTE_UNITS.lastIndex)
        var value = bytes / 1024.0.pow(i)
        // A value that would print as 1024 of a unit reads as 1.0 of the next one ("1.0 GB", not "1024 MB").
        if (value >= 1023.5 && i < BYTE_UNITS.lastIndex) {
            i += 1
            value /= 1024
        }
        // One decimal below 100 ("3.2 MB"); whole numbers from 100 up ("412 MB"), where a decimal is noise.
        val decimals = if (i == 0 || value >= 99.95) 0 else 1
        return String.format(Locale.US, "%.${decimals}f %s", value, BYTE_UNITS[i])
    }

    /** utils/feeds.ts relativeTime: the largest whole unit, rounded, never negative. */
    fun relativeTime(ts: Long?, now: Long): String {
        if (ts == null) return ""
        val s = ((now - ts) / 1000.0).roundToLong().coerceAtLeast(0)
        if (s < 60) return "just now"
        val m = s / 60
        if (m < 60) return "$m min ago"
        val h = m / 60
        if (h < 24) return "$h h ago"
        val d = h / 24
        if (d < 30) return "$d d ago"
        val mo = d / 30
        if (mo < 12) return "$mo mo ago"
        return "${mo / 12} y ago"
    }

    /** FeedItemRow's meta line: size, age, feed name, and the no-link warning last. */
    fun metaLine(sizeBytes: Long?, publishedAt: Long?, feedName: String, hasSource: Boolean, now: Long): String {
        val parts = listOfNotNull(
            sizeBytes?.takeIf { it > 0 }?.let(::formatBytes),
            relativeTime(publishedAt, now).ifEmpty { null },
            feedName.ifEmpty { null },
        )
        val meta = parts.joinToString(FeedsCopy.metaSeparator)
        return if (hasSource) meta else meta + FeedsCopy.metaSeparator + FeedsCopy.noTorrentLink
    }

    /** utils/feeds.ts normalizeFeedUrl: an http(s) address with a host, or null. */
    fun normalizeFeedUrl(input: String): String? {
        val t = input.trim()
        if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(t)) return null
        val uri = try {
            URI(t)
        } catch (_: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase() ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = uri.host?.lowercase() ?: return null
        if (host.isEmpty()) return null
        val defaultPort = (scheme == "http" && uri.port == 80) || (scheme == "https" && uri.port == 443)
        val port = if (uri.port in 1..65535 && !defaultPort) ":${uri.port}" else ""
        val user = uri.rawUserInfo?.let { "$it@" } ?: ""
        val path = uri.rawPath?.ifEmpty { "/" } ?: "/"
        val query = uri.rawQuery?.let { "?$it" } ?: ""
        val fragment = uri.rawFragment?.let { "#$it" } ?: ""
        return "$scheme://$user$host$port$path$query$fragment"
    }

    /** The feeds a chip selection shows: all of them, or the one selected. */
    fun visibleFeeds(feeds: List<Feed>, selected: String): List<Feed> =
        if (selected == ALL_FEEDS) feeds else feeds.filter { it.id == selected }

    /** Every loaded item of the visible feeds, newest first; ties keep the feeds' order. */
    fun visibleItems(feeds: List<Feed>, selected: String, states: Map<String, FeedState>): List<FeedItem> {
        val all = ArrayList<FeedItem>()
        for (feed in visibleFeeds(feeds, selected)) all.addAll(states[feed.id]?.items ?: emptyList())
        return all.sortedWith(compareByDescending { it.publishedAt ?: 0L })
    }

    /** The visible feeds whose last load failed, in list order. */
    fun erroredFeeds(feeds: List<Feed>, selected: String, states: Map<String, FeedState>): List<Feed> =
        visibleFeeds(feeds, selected).filter { states[it.id]?.status == FeedStatus.ERROR }

    /** True while a visible feed never loaded or is loading: the list shows skeletons. */
    fun loadingAny(feeds: List<Feed>, selected: String, states: Map<String, FeedState>): Boolean =
        visibleFeeds(feeds, selected).any { states[it.id] == null || states[it.id]?.status == FeedStatus.LOADING }

    /** A row's add control already shows done: added in this visit, or the torrent is in the list. */
    fun isAdded(sessionAdded: Set<String>, inList: Set<String>, item: FeedItem): Boolean =
        "${item.feedId}:${item.id}" in sessionAdded || (item.infoHash != null && item.infoHash in inList)

    /** constants/copy.ts mobileDataLine, for the one-tap add's confirm. */
    fun mobileDataLine(onMetered: Boolean, wifiOnly: Boolean, sizeBytes: Long?): String? {
        if (!onMetered) return null
        if (wifiOnly) return FeedsCopy.waitsForWifi
        if (sizeBytes == null || sizeBytes <= 0) return null
        return FeedsCopy.onMobileData(formatBytes(sizeBytes))
    }

    /** utils/addErrorNotice.ts: the engine's add answer as the notice the screen shows. */
    fun addOutcome(result: Map<String, Any?>): AddOutcome {
        if (result["ok"] == true) return AddOutcome.Added
        val code = result["code"] as? String
        val message = (result["debugMessage"] as? String) ?: (result["message"] as? String)
        return when (code) {
            "DUPLICATE" -> AddOutcome.Duplicate
            "INVALID_SOURCE" -> AddOutcome.Failed(FeedsCopy.invalidTorrent, null)
            "NOT_INITIALIZED" ->
                AddOutcome.Failed(
                    FeedsCopy.downloaderStopped,
                    // The bare "isn't running yet" text is what a failed restart replaces; do not show it as the reason.
                    message?.takeIf { it.isNotBlank() && !it.contains("isn't running") } ?: FeedsCopy.stoppedNoReason,
                    stopped = true,
                )
            else -> AddOutcome.Failed(FeedsCopy.addFailed, message?.takeIf { it.isNotBlank() } ?: FeedsCopy.tryAgain)
        }
    }
}
