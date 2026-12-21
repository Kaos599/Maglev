package com.maglev.engine.ui.screens.debrid

/**
 * The debrid words, ported from utils/debridCopy.ts: the service names, the error table, the row
 * lines and the detail screen's copy. Pure, no Compose: scripts/test-compose-debrid.js compares
 * every string with the React Native source.
 *
 * A service arrives as its wire string ("torbox"). A name it does not know reads as the wire
 * string itself: the engine's own value, never an invented name.
 */

/** DEBRID_NAMES: the four services' labels. */
internal val DEBRID_NAMES: Map<String, String> =
    mapOf(
        "torbox" to "TorBox",
        "alldebrid" to "AllDebrid",
        "realdebrid" to "Real-Debrid",
        "offcloud" to "Offcloud",
    )

/** The service's label, or the wire string when the app does not know it. */
internal fun debridName(service: String): String = DEBRID_NAMES[service] ?: service

/** DEBRID_SITES: plain pages the detail screen can open, no account data. */
internal val DEBRID_SITES: Map<String, String> =
    mapOf(
        "torbox" to "https://torbox.app",
        "alldebrid" to "https://alldebrid.com",
        "realdebrid" to "https://real-debrid.com",
        "offcloud" to "https://offcloud.com",
    )

/** Every debrid code the app knows: anything else reads as DEBRID_UNKNOWN. */
internal val DEBRID_CODES: Set<String> =
    setOf(
        "DEBRID_SIGN_IN",
        "DEBRID_CONFIRM",
        "DEBRID_ACCOUNT_CLOSED",
        "DEBRID_PLAN",
        "DEBRID_PLAN_NO_APPS",
        "DEBRID_TOO_LARGE",
        "DEBRID_LIMIT",
        "DEBRID_QUOTA",
        "DEBRID_UNAVAILABLE",
        "DEBRID_FAILED",
        "DEBRID_REFUSED",
        "DEBRID_NETWORK_REFUSED",
        "DEBRID_GONE",
        "DEBRID_OTHER_ACCOUNT",
        "DEBRID_UNKNOWN",
    )

internal fun isDebridCode(code: String): Boolean = code in DEBRID_CODES

/** The error table's action names. */
internal enum class DebridErrorAction {
    SignInAgain,
    TryAgain,
    DownloadWithMaglev,
    Remove,
    Disconnect,
    SendAgain,
}

/** A stopped job's banner: what happened and the ways out, in order. */
internal data class DebridErrorCopy(
    val title: String,
    val body: String,
    val actions: List<DebridErrorAction>,
)

/**
 * What a stopped job says and offers, per error code (utils/debridCopy.ts `debridErrorCopy`).
 * `vpnOnly` changes what a refused network should try; `freePlan` is when the size cap is named.
 */
internal fun debridErrorCopy(
    code: String,
    service: String,
    vpnOnly: Boolean = false,
    freePlan: Boolean = false,
): DebridErrorCopy {
    val n = debridName(service)
    val c = if (isDebridCode(code)) code else "DEBRID_UNKNOWN"
    return when (c) {
        "DEBRID_SIGN_IN" -> DebridErrorCopy("$n signed you out", "Sign in again to keep going.", listOf(DebridErrorAction.SignInAgain, DebridErrorAction.DownloadWithMaglev))
        "DEBRID_CONFIRM" ->
            DebridErrorCopy(
                "$n wants to confirm this sign-in",
                "Open the email $n sent you, then try again.",
                listOf(DebridErrorAction.TryAgain, DebridErrorAction.DownloadWithMaglev),
            )
        "DEBRID_ACCOUNT_CLOSED" ->
            DebridErrorCopy("$n has closed this account", "Disconnect it, or download it directly instead.", listOf(DebridErrorAction.Disconnect, DebridErrorAction.DownloadWithMaglev))
        "DEBRID_PLAN" -> DebridErrorCopy("Your $n plan doesn't allow this", "Download it directly instead.", listOf(DebridErrorAction.DownloadWithMaglev, DebridErrorAction.Remove))
        "DEBRID_PLAN_NO_APPS" ->
            DebridErrorCopy(
                "Your $n plan can't be used from apps",
                "Download it directly, or switch to a paid $n plan.",
                listOf(DebridErrorAction.DownloadWithMaglev, DebridErrorAction.Remove),
            )
        "DEBRID_TOO_LARGE" ->
            DebridErrorCopy(
                "Too big for your $n plan",
                if (freePlan) {
                    "$n Free accounts take torrents up to 10 GB. Download it directly, or use a paid $n plan."
                } else {
                    "This torrent is over your $n plan's size limit. Download it directly instead."
                },
                listOf(DebridErrorAction.DownloadWithMaglev, DebridErrorAction.Remove),
            )
        "DEBRID_LIMIT" ->
            DebridErrorCopy(
                "Your $n account is full",
                "All its active downloads are in use. Try again when one finishes.",
                listOf(DebridErrorAction.TryAgain, DebridErrorAction.DownloadWithMaglev),
            )
        "DEBRID_QUOTA" ->
            DebridErrorCopy("You've used today's $n download allowance", "Try again later, or download it directly.", listOf(DebridErrorAction.TryAgain, DebridErrorAction.DownloadWithMaglev))
        "DEBRID_UNAVAILABLE" -> DebridErrorCopy("$n isn't answering", "Maglev will try again by itself.", listOf(DebridErrorAction.DownloadWithMaglev))
        "DEBRID_FAILED" -> DebridErrorCopy("$n couldn't fetch this torrent", "It may have no one sharing it.", listOf(DebridErrorAction.DownloadWithMaglev, DebridErrorAction.Remove))
        "DEBRID_REFUSED" -> DebridErrorCopy("$n refused this torrent", "Download it directly instead.", listOf(DebridErrorAction.DownloadWithMaglev, DebridErrorAction.Remove))
        "DEBRID_NETWORK_REFUSED" ->
            DebridErrorCopy(
                "$n doesn't allow this network",
                if (vpnOnly) "Maglev's VPN only setting keeps you on a VPN. Download it directly instead." else "Turn off your VPN or try another network.",
                listOf(DebridErrorAction.TryAgain, DebridErrorAction.DownloadWithMaglev),
            )
        "DEBRID_GONE" ->
            DebridErrorCopy("This torrent is no longer on $n", "It was removed there.", listOf(DebridErrorAction.SendAgain, DebridErrorAction.DownloadWithMaglev, DebridErrorAction.Remove))
        "DEBRID_OTHER_ACCOUNT" ->
            DebridErrorCopy("This was sent with another $n account", "Send it again with the account you use now.", listOf(DebridErrorAction.SendAgain, DebridErrorAction.Remove))
        else -> DebridErrorCopy("$n had a problem", "Something went wrong. Try again, or download it directly.", listOf(DebridErrorAction.TryAgain, DebridErrorAction.DownloadWithMaglev))
    }
}

/** What a debrid row or the detail screen can offer. The label is [debridActionLabel]. */
internal enum class DebridActionKind(
    val wire: String,
) {
    Fetch("fetch"),
    Maglev("maglev"),
    Remove("remove"),
    Retry("retry"),
    ChooseFiles("chooseFiles"),
    DownloadAll("downloadAll"),
    Pause("pause"),
    Resume("resume"),
    SignIn("signIn"),
    Resend("resend"),
    Disconnect("disconnect"),
    Open("open"),
    OpenFolder("openFolder"),
    Share("share"),
    ;

    companion object {
        fun fromWire(wire: String): DebridActionKind? = values().firstOrNull { it.wire == wire }
    }
}

/** The error table's action names, as row actions. */
internal fun DebridErrorAction.toActionKind(): DebridActionKind =
    when (this) {
        DebridErrorAction.SignInAgain -> DebridActionKind.SignIn
        DebridErrorAction.TryAgain -> DebridActionKind.Retry
        DebridErrorAction.DownloadWithMaglev -> DebridActionKind.Maglev
        DebridErrorAction.Remove -> DebridActionKind.Remove
        DebridErrorAction.Disconnect -> DebridActionKind.Disconnect
        DebridErrorAction.SendAgain -> DebridActionKind.Resend
    }

internal fun debridActionLabel(
    kind: DebridActionKind,
    service: String,
): String {
    val n = debridName(service)
    return when (kind) {
        DebridActionKind.Fetch -> "Fetch it on $n"
        DebridActionKind.Maglev -> "Download directly"
        DebridActionKind.Remove -> "Remove"
        DebridActionKind.Retry -> "Try again"
        DebridActionKind.ChooseFiles -> "Choose files"
        DebridActionKind.DownloadAll -> "Download all"
        DebridActionKind.Pause -> "Pause"
        DebridActionKind.Resume -> "Resume"
        DebridActionKind.SignIn -> "Sign in again"
        DebridActionKind.Resend -> "Send again"
        DebridActionKind.Disconnect -> "Disconnect"
        DebridActionKind.Open -> "Open"
        DebridActionKind.OpenFolder -> "Open folder"
        DebridActionKind.Share -> "Share"
    }
}

/** The status line of a row, one phrase per phase (the error table has the rest). */
internal object DebridRowCopy {
    fun via(service: String): String = "via ${debridName(service)}"

    fun checking(service: String): String = "Checking ${debridName(service)}"

    fun adding(service: String): String = "Sending to ${debridName(service)}"

    fun ask(service: String): String = "${debridName(service)} doesn't have this yet"

    fun limit(service: String): String = "Your ${debridName(service)} account is full"

    fun fetching(service: String): String = "${debridName(service)} is fetching it"

    fun noPeers(service: String): String = "${debridName(service)} can't find anyone sharing this yet"

    /** A torrent already on the account waits for its owner to pick the files there. Maglev doesn't pick for them. */
    fun chooseOnService(service: String): String = "Choose the files on ${debridName(service)} first"

    fun choose(service: String): String = "Ready on ${debridName(service)} · Choose files"

    fun ready(service: String): String = "Getting a link from ${debridName(service)}"

    fun freshLink(service: String?): String = if (service != null) "Getting a fresh link from ${debridName(service)}" else "Getting a fresh link"

    fun signIn(service: String): String = "Sign in to ${debridName(service)} again"

    fun failed(service: String): String = "${debridName(service)} couldn't fetch this"

    fun removing(service: String): String = "Removing from ${debridName(service)}"

    const val done = "Downloaded"
    const val paused = "Paused"

    /** The phone is offline: the transfer waits for its link to come back, nothing is wrong. */
    const val offline = "Waiting for a connection"

    /** "TorBox isn't answering. Trying again in 2 min." `retryAtMs` is the next try; whole minutes, at least 1. */
    fun notAnswering(
        service: String,
        retryAtMs: Long?,
        nowMs: Long,
    ): String {
        val n = debridName(service)
        if (retryAtMs == null) return "$n isn't answering"
        // Math.ceil, like the TypeScript: a part minute counts as a whole one.
        val mins = maxOf(1L, kotlin.math.ceil((retryAtMs - nowMs).toDouble() / 60_000.0).toLong())
        return "$n isn't answering. Trying again in $mins min."
    }
}

/** The detail screen. */
internal object DebridDetailCopy {
    /** Before the engine's first list after a cold start (a notification tap): the job may well be there. */
    const val loading = "Loading…"
    const val missingTitle = "This transfer is gone"
    const val missingBody = "It may have been removed."
    const val back = "Back to transfers"
    const val filesHeading = "Files"
    const val noFiles = "The file list shows up once the service has the torrent."

    fun askBody(service: String): String =
        "${debridName(service)} can fetch it for you, which uses one of your active downloads there. Or download it directly from people sharing it."

    const val chooseTitle = "Choose files"
    const val chooseHint = "Pick what to download. The rest stays on the service."

    fun chooseStart(
        count: Int,
        bytes: String,
    ): String = if (count == 0) "Select a file to start" else "Start download · $bytes"

    const val copyMagnet = "Copy magnet link"
    const val magnetCopied = "Magnet link copied"
    const val magnetFailed = "Couldn't copy the magnet link"
    const val removeTitle = "Remove this transfer?"

    fun removeAlso(service: String): String = "It's also removed from ${debridName(service)}."

    /** The torrent was already on the service before Maglev sent it, so Remove leaves that copy alone. */
    fun removeStays(service: String): String = "It stays on ${debridName(service)}, because it was there before you sent it."

    const val removeKeep = "Remove (keep files)"
    const val removeDelete = "Remove and delete files"

    fun stillOnService(service: String): String = "It's still on ${debridName(service)}."

    fun openService(service: String): String = "Open ${debridName(service)}"

    fun archives(
        n: Int,
        ext: String,
    ): String = "Saved as they came: $n $ext ${if (n == 1) "file" else "files"}."

    const val fileSkipped = "Not downloading"
    const val fileWaiting = "Waiting for a link"
    const val handedToMaglev = "Downloading directly."
    const val actionFailed = "Couldn't do that. Try again."
    const val moreOptions = "More options"
    const val transferTitle = "Transfer"
    const val torrentFallback = "Torrent"

    fun viaLine(service: String): String = "via ${debridName(service)}"
}

/**
 * The line on the Remove sheet about the service's copy: a torrent Maglev put there comes off again
 * (until the job is over); one that was already there stays. Null when an older engine did not say.
 */
internal fun debridRemoveNote(
    service: String,
    phase: String,
    addedByMaglev: Boolean?,
): String? =
    when (addedByMaglev) {
        true -> if (phase != "done") DebridDetailCopy.removeAlso(service) else null
        false -> DebridDetailCopy.removeStays(service)
        null -> null
    }

/** What a failed call says: the error table's title for a debrid code, else the plain line. Never the engine's own text. */
internal fun debridFailText(
    code: String?,
    service: String,
): String = if (code != null && isDebridCode(code)) debridErrorCopy(code, service).title else DebridDetailCopy.actionFailed

/** The words of the bar over the progress card (the RN screen's `barLabel`). */
internal const val DEBRID_BAR_LABEL = "Transfer progress"

/** The Remove sheet's words, from components/transfers/DeleteSheet.tsx (the branches this page uses). */
internal object DebridRemoveCopy {
    fun noun(count: Int): String = if (count == 1) "1 transfer" else "$count transfers"

    fun title(count: Int): String = "Remove ${noun(count)}?"

    fun body(note: String?): String =
        if (note != null) {
            "Downloaded files can stay on your device or be deleted too. $note"
        } else {
            "Downloaded files can stay on your device or be deleted too."
        }

    const val deleteFiles = "Delete files"
    const val keepFiles = "Keep files"
    const val cancel = "Cancel"

    fun deleteTitle(count: Int): String = "Delete ${noun(count)} and files?"

    fun deleteBody(size: String?): String =
        if (size != null) "This permanently deletes $size from your device." else "This permanently deletes the downloaded files."

    fun deleteSize(size: String?): String = if (size != null) "Delete $size" else "Delete files"
}

/** The long name's toggle (constants/copy.ts `longNameCopy`). */
internal object DebridLongNameCopy {
    const val more = "Show more"
    const val less = "Show less"
}

/** The folder browser's words (constants/copy.ts `folderViewCopy`), only the ones this screen reads. */
internal object DebridFolderCopy {
    fun files(n: Int): String = "$n ${if (n == 1) "file" else "files"}"

    fun filesOf(
        k: Int,
        n: Int,
    ): String = "$k of $n files"

    const val skipped = "Skipped"

    /** A file the service gave no size for: the row says so instead of a made-up 0 B. */
    const val sizeUnknown = "Size unknown"
    const val upTitle = ".."
    const val backToAll = "Back to all files"

    fun backTo(name: String): String = "Back to $name"

    fun upLabel(to: String): String = "Up one folder, back to $to"

    const val openFolder = "Opens the folder"
    const val folderWord = "folder"

    const val tickedAll = "all ticked"
    const val tickedNone = "none ticked"

    fun tickedSome(
        k: Int,
        n: Int,
    ): String = "$k of $n ticked"

    fun tickFolder(name: String): String = "Include all files in $name"

    fun selectAllIn(name: String): String = "Select all files in $name"

    fun deselectAllIn(name: String): String = "Deselect all files in $name"

    const val search = "Search files"
    const val closeSearch = "Close search"
    const val sort = "Sort files"
    const val sortTitle = "Sort by"
    const val ascending = "Ascending"
    const val descending = "Descending"

    fun sortKey(key: FileSortKey): String =
        when (key) {
            FileSortKey.Name -> "Name"
            FileSortKey.Size -> "Size"
            FileSortKey.Type -> "Type"
        }

    const val show = "Show"
    const val all = "All"

    fun kind(kind: ShowKind): String =
        when (kind) {
            ShowKind.Video -> "Videos"
            ShowKind.Audio -> "Audio"
            ShowKind.Subtitles -> "Subtitles"
            ShowKind.Image -> "Images"
            ShowKind.Other -> "Other"
        }

    /** What a folder row counts while one Show kind is on: "9 of 10 videos". */
    fun kindNoun(kind: ShowKind): String =
        when (kind) {
            ShowKind.Video -> "videos"
            ShowKind.Audio -> "audio files"
            ShowKind.Subtitles -> "subtitle files"
            ShowKind.Image -> "images"
            ShowKind.Other -> "other files"
        }

    fun matches(n: Int): String = "$n ${if (n == 1) "match" else "matches"}"

    fun only(kind: String): String = "$kind only"

    const val clear = "Clear"
    const val clearLabel = "Clear search and filter"

    fun selectedOf(
        a: String,
        b: String,
    ): String = "$a of $b selected"
}

/** The filter field and select-all words (constants/copy.ts `addTorrentFilterCopy`). */
internal object DebridFilterCopy {
    const val placeholder = "Filter files"
    const val label = "Filter files by name"
    const val selectAllMatching = "Select all matching files"
    const val selectAll = "Select all files"
    const val deselectAllMatching = "Deselect all matching files"
    const val deselectAll = "Deselect all files"
}

/** The selection line (constants/copy.ts `addTorrentSpaceCopy.selected`). */
internal fun debridSelectedOf(
    n: Int,
    of: Int,
): String = "$n of $of selected"
