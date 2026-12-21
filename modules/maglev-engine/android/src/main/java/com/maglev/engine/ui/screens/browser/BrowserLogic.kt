package com.maglev.engine.ui.screens.browser

import com.maglev.engine.ui.data.hostFrom
import com.maglev.engine.ui.data.hostOf
import com.maglev.engine.ui.data.normalizeSiteHost

/**
 * The pure decisions behind the Compose browser chrome: what the address bar says, what a
 * screen reader hears on each control, the site summary, the pop-up card's words, and which
 * page state wins. No Compose import, so JUnit runs it (BrowserLogicTest).
 *
 * Each function names the React Native expression it ports in app/browser.tsx or the component
 * it comes from.
 */

/** What the view last reported for the find query. `active` is 0-based. */
internal data class FindResult(val active: Int, val total: Int, val done: Boolean)

/** The site's pop-up choice: Ask (neither list), Allow (allow list), Block (block list). */
internal enum class PopupSiteMode(val wire: String) {
    ASK("ask"),
    ALLOW("allow"),
    BLOCK("block"),
}

internal enum class PopupKind(val wire: String) {
    WINDOW("window"),
    REDIRECT("redirect"),
    APP("app"),
    ;

    companion object {
        fun fromWire(value: String?): PopupKind = entries.firstOrNull { it.wire == value } ?: WINDOW
    }
}

/** One pop-up or redirect a page asked for. */
internal data class PopupRequest(val url: String, val kind: PopupKind, val sourceUrl: String = "")

/** The active tab's waiting requests: the first, and how many more are behind it. */
internal data class TabPrompt(val first: PopupRequest, val more: Int = 0)

/** One redirect the site tried and the lists stopped. */
internal data class BlockedRedirect(val url: String, val sourceUrl: String, val canOpenOnce: Boolean)

/** A noisy page can't grow the list or its scan without bound; the oldest attempts drop first. */
internal const val MAX_BLOCKED_REDIRECTS = 20

/** The identity of one attempt: two repeats of the same redirect keep one row. */
internal fun redirectAttemptKey(attempt: BlockedRedirect): String = listOf(hostOf(attempt.sourceUrl), attempt.url, attempt.canOpenOnce.toString()).joinToString("|")

/** Keeps earlier row positions when a page repeats an attempt. Port of appendBlockedRedirect. */
internal fun appendBlockedRedirect(attempts: List<BlockedRedirect>, attempt: BlockedRedirect): List<BlockedRedirect> {
    val key = redirectAttemptKey(attempt)
    if (attempts.any { redirectAttemptKey(it) == key }) return attempts
    return (attempts + attempt).takeLast(MAX_BLOCKED_REDIRECTS)
}

/** One row of the blocked redirects list. */
internal data class RedirectRow(
    val attempt: BlockedRedirect,
    val key: String,
    val title: String,
    /** The path when the same host appears more than once. */
    val detail: String?,
    /** The source host when the same address appears more than once. */
    val source: String?,
)

/**
 * The blocked redirects rows: the address's host as the title, the path only when it tells rows
 * apart, and the source host only when two attempts share one address. Port of `redirectRows`.
 */
internal fun redirectRows(attempts: List<BlockedRedirect>, appLabel: String): List<RedirectRow> {
    val hostCounts = mutableMapOf<String, Int>()
    val pathCounts = mutableMapOf<String, Int>()
    val urlCounts = mutableMapOf<String, Int>()
    val rows =
        attempts.map { attempt ->
            val host = hostOf(attempt.url)
            val address = if (host.isNotEmpty()) Regex("^https?://(?:[^/?#@]*@)?([^/?#]+)(.*)$", RegexOption.IGNORE_CASE).find(attempt.url.trim()) else null
            val title = address?.groupValues?.get(1)?.lowercase().orEmpty().ifEmpty { host.ifEmpty { appLabel } }
            val suffix = address?.groupValues?.get(2) ?: ""
            val tailIndex = suffix.indexOfFirst { it == '?' || it == '#' }
            val tail = if (tailIndex < 0) "" else suffix.substring(tailIndex)
            val pathname = if (address != null) suffix.dropLast(tail.length).ifEmpty { "/" } else ""
            val pathKey = title + pathname
            hostCounts[title] = (hostCounts[title] ?: 0) + 1
            pathCounts[pathKey] = (pathCounts[pathKey] ?: 0) + 1
            urlCounts[attempt.url] = (urlCounts[attempt.url] ?: 0) + 1
            Triple(attempt, title, pathname to tail)
        }
    return rows.map { (attempt, title, pathBits) ->
        val (pathname, tail) = pathBits
        val sameHost = (hostCounts[title] ?: 0) > 1
        val samePath = (pathCounts[title + pathname] ?: 0) > 1
        RedirectRow(
            attempt = attempt,
            key = redirectAttemptKey(attempt),
            title = title,
            detail = if (pathname.isNotEmpty() && sameHost) pathname + (if (samePath) tail else "") else null,
            source = if ((urlCounts[attempt.url] ?: 0) > 1) hostOf(attempt.sourceUrl) else null,
        )
    }
}

/** What a blocked page is: a whole address on a list, or the first engine never coming. */
internal sealed interface BlockedPageKind {
    data object CouldntStart : BlockedPageKind

    data class Listed(val list: String?) : BlockedPageKind
}

/** The lists of trackers: a page they block is usually a tracking link on the way somewhere else. */
internal val TRACKER_LISTS: Set<String> = setOf("easyprivacy", "ubo-privacy")

internal val SCAM_LISTS: Set<String> = setOf("ubo-badware")

/**
 * The address shown when the bar is idle: the host, never the whole address. Port of
 * `const idleText = page?.url || tab?.url ? pageHost : ''`.
 */
internal fun idleAddressText(pageUrl: String?): String = hostOf(pageUrl)

/** The idle label carries the address: TalkBack does not read a value on a button. */
internal fun addressLabel(idleText: String): String = if (idleText.isNotEmpty()) "Address, $idleText" else "Address, search or type an address"

internal const val addressHint = "Double tap to type an address"

/** The tab button's number: above 99 it shows the face. */
internal fun tabButtonText(count: Int): String = if (count > 99) BrowserTabsCopy.tabButtonMany else count.toString()

/** The padlock's spoken label: what it is, the connection, and a blocked redirect when there is one. */
internal fun padlockLabel(pageUrl: String?, secure: Boolean, hasBlockedRedirect: Boolean): String =
    listOfNotNull(
        SiteSheetCopy.padlockLabel,
        if (pageUrl != null) (if (secure) SiteSheetCopy.secure else SiteSheetCopy.notSecure) else null,
        if (hasBlockedRedirect) SiteSheetCopy.redirectBlocked else null,
    ).joinToString(", ")

/** The padlock glyph: shield with no page, lock on a secure one, warning otherwise. */
internal fun padlockIcon(pageUrl: String?, secure: Boolean): String =
    when {
        pageUrl == null -> "shield"
        secure -> "lock"
        else -> "warning"
    }

/** True when the padlock draws in the warning colour (an insecure page). */
internal fun padlockWarns(pageUrl: String?, secure: Boolean): Boolean = pageUrl != null && !secure

/** The find bar's count text: '' until there is a query and an answer, then n/total or No matches once done. */
internal fun findText(query: String, result: FindResult?): String {
    if (query.isEmpty() || result == null) return ""
    return if (result.total > 0) FindCopy.count(result.active + 1, result.total) else if (result.done) FindCopy.noMatches else ""
}

/** What a screen reader announces for the count: the full sentence when there are matches. */
internal fun findLabel(query: String, result: FindResult?): String =
    if (result != null && result.total > 0) FindCopy.matchLabel(result.active + 1, result.total) else findText(query, result)

/** True when the find bar's previous/next buttons work. */
internal fun findHasMatches(result: FindResult?): Boolean = result != null && result.total > 0

/** The mode the page's pop-up choice shows: a blocked site wins over an allowed one, as in the page menu. */
internal fun popupSiteMode(blockedAtSite: Boolean, allowedHere: Boolean): PopupSiteMode =
    when {
        blockedAtSite -> PopupSiteMode.BLOCK
        allowedHere -> PopupSiteMode.ALLOW
        else -> PopupSiteMode.ASK
    }

/** What a page actually does: a site choice wins over the global policy. */
internal fun effectivePopupMode(siteMode: PopupSiteMode, policy: String): String =
    if (siteMode == PopupSiteMode.ASK) (if (policy in listOf("ask", "block", "allow")) policy else "ask") else siteMode.wire

/** Ask / Allow / Block, the word the summary and the sheet use. */
internal fun popupShort(mode: String): String =
    when (mode) {
        "allow" -> SiteSheetCopy.allow
        "block" -> SiteSheetCopy.block
        else -> SiteSheetCopy.ask
    }

/**
 * The Site settings row's live summary: "Blocking on · Pop-ups: Ask · 3 blocked here".
 * Port of `siteSummary` in app/browser.tsx.
 */
internal fun siteSummary(
    adBlock: Boolean,
    adsAllowed: Boolean,
    visitExempt: Boolean,
    effectivePopupMode: String,
    blockedHereTotal: Int,
): String =
    listOfNotNull(
        if (adBlock) (if (adsAllowed || visitExempt) PageMenuCopy.adsAllowed else PageMenuCopy.adsBlocked) else null,
        PageMenuCopy.popupsSummary(popupShort(effectivePopupMode)),
        if (blockedHereTotal > 0) PageMenuCopy.blockedHere(blockedHereTotal) else null,
    ).joinToString(" · ")

/** The host a pop-up card names: the request's host (as popups.hostFrom reads it), or its scheme for an app address. */
internal fun popupTarget(kind: PopupKind, url: String): String {
    if (kind == PopupKind.APP) {
        val scheme = Regex("^([a-z][a-z0-9+.-]*):", RegexOption.IGNORE_CASE).find(url)?.groupValues?.get(1) ?: ""
        return scheme.lowercase() + ":"
    }
    val host = hostFrom(url)
    return host.ifEmpty { url }
}

/** The card's title for each kind of request. */
internal fun popupTitle(kind: PopupKind): String =
    when (kind) {
        PopupKind.WINDOW -> BrowserTabsCopy.popup.windowTitle
        PopupKind.REDIRECT -> BrowserTabsCopy.popup.redirectTitle
        PopupKind.APP -> BrowserTabsCopy.popup.appTitle
    }

/** The site the card's "Always allow on …" talks about. */
internal fun popupSourceHost(sourceUrl: String): String = normalizeSiteHost(sourceUrl)

/** Which blocked page shape a reason asks for. */
internal fun blockedPageKind(reason: String, list: String?): BlockedPageKind =
    if (reason == "couldntStart") BlockedPageKind.CouldntStart else BlockedPageKind.Listed(list)

/** What kind of list holds the address, for the one plain sentence. */
internal enum class BlockedBodyKind { TRACKER, SCAM, AD, UNKNOWN }

internal fun blockedBodyKind(list: String?): BlockedBodyKind =
    when {
        list == null -> BlockedBodyKind.UNKNOWN
        list in TRACKER_LISTS -> BlockedBodyKind.TRACKER
        list in SCAM_LISTS -> BlockedBodyKind.SCAM
        else -> BlockedBodyKind.AD
    }

/**
 * The blocked page's one sentence. [listName] is filterListName(list) on the React Native side;
 * the filter catalog is not ported, so the caller passes the name it knows. With no name the page
 * says only what it can stand behind (unknownBody), as the RN page does.
 */
internal fun blockedPageBody(list: String?, listName: String?, host: String): String {
    if (listName == null) return BlockedPageCopy.unknownBody(host)
    return when (blockedBodyKind(list)) {
        BlockedBodyKind.TRACKER -> BlockedPageCopy.trackerBody(host, listName)
        BlockedBodyKind.SCAM -> BlockedPageCopy.scamBody(host, listName)
        BlockedBodyKind.AD -> BlockedPageCopy.adBody(host, listName)
        BlockedBodyKind.UNKNOWN -> BlockedPageCopy.unknownBody(host)
    }
}

/** The blocked page's title: a tracking link reads as a link, everything else as a site. */
internal fun blockedPageTitle(list: String?): String = if (blockedBodyKind(list) == BlockedBodyKind.TRACKER) BlockedPageCopy.linkTitle else BlockedPageCopy.siteTitle

/** The host part of an address for display, or the address itself when it has none. */
internal fun blockedHost(url: String): String = Regex("^[a-z][a-z0-9+.-]*://([^/?#]+)", RegexOption.IGNORE_CASE).find(url)?.groupValues?.get(1) ?: url

/** A load error's title and body; an unknown kind reads as `other`, the union's fallback. */
internal fun loadErrorText(kind: String): Pair<String, String> = LoadErrorCopy.kinds[kind] ?: LoadErrorCopy.kinds.getValue("other")

/** The page note's words. An unknown note falls back to the player note. */
internal fun pageNoteMessage(note: String): String =
    when (note) {
        "drm" -> NoticesBrowser.drm
        "blob" -> NoticesBrowser.blob
        "fileBusy" -> NoticesBrowser.fileBusy
        "fileFailed" -> NoticesBrowser.fileFailed
        "fileTooBig" -> NoticesBrowser.fileTooBig
        "fileNoSpace" -> NoticesBrowser.fileNoSpace
        else -> NoticesBrowser.blob
    }

/** The quiet notice for a refused load, or null when that reason says nothing (the error page explains it). */
internal fun quietNotice(reason: String): String? =
    when (reason) {
        "popup" -> NoticesBrowser.popup
        "scheme" -> NoticesBrowser.scheme
        "permission" -> NoticesBrowser.permission
        else -> null
    }

/** How long the found-files hint stays up, in ms. */
internal const val FOUND_HINT_MS = 6000L

internal enum class FoundHintState(val wire: String) {
    IDLE("idle"),
    SHOWN("shown"),
    DONE("done"),
}

/** The hint is due once per page: files found, the tray not opened, not shown yet, and the page done loading. */
internal fun foundHintDue(count: Int, state: FoundHintState, trayOpen: Boolean, loading: Boolean = false): Boolean =
    count > 0 && state == FoundHintState.IDLE && !trayOpen && !loading

internal fun foundHintText(count: Int): String = "Maglev found $count ${if (count == 1) "file" else "files"} on this page"
