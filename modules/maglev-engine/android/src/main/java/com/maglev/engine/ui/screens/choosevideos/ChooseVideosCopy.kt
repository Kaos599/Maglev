package com.maglev.engine.ui.screens.choosevideos

/**
 * Every word Choose Videos shows, from constants/copy.ts: PLAYLIST_COPY and its song variant,
 * the linkBatchCopy lines a batch queue uses, and the signInCopy block. The functions are the
 * same templates as the TS constants, and the parity check compares them string by string.
 *
 * A music site's album is songs: only the words that name the items differ (playlistCopy).
 */

internal data class PlaylistQualities(
    val best: String,
    val p720: String,
    val p480: String,
    val audio: String,
)

internal data class PlaylistResults(
    val added: String,
    val duplicate: String,
    val timeout: String,
    val noSpace: String,
    val stopped: String,
    val listStopped: String,
    val waiting: String,
    val reading: String,
    val adding: String,
)

internal data class PlaylistSummary(
    val done: (added: Int, total: Int, notAdded: Int, already: Int) -> String,
    val full: (added: Int, total: Int, already: Int) -> String,
    val stopped: (added: Int, total: Int, already: Int) -> String,
)

internal data class PlaylistCopy(
    val title: String,
    val reading: String,
    val readFailedTitle: String,
    val tryAgain: String,
    val tryAgainFailed: (n: Int) -> String,
    val back: String,
    val picked: (n: Int, total: Int) -> String,
    val showingFirst: (shown: Int, total: Int) -> String,
    val selectAll: String,
    val clear: String,
    val pickRange: String,
    val rangeTitle: String,
    val from: String,
    val to: String,
    val pickThese: String,
    val rangeHelper: String,
    val rangeError: (total: Int) -> String,
    val loadMore: String,
    val loadingMore: String,
    val qualityLabel: String,
    val qualities: PlaylistQualities,
    val unavailable: String,
    val pickAtLeastOne: String,
    val download: (n: Int) -> String,
    val addLimit: Int,
    val capNote: (limit: Int, picked: Int) -> String,
    val startFailed: String,
    val adding: (at: Int, total: Int) -> String,
    val stopAdding: String,
    val stopping: String,
    val done: String,
    val gone: String,
    val results: PlaylistResults,
    val summary: PlaylistSummary,
)

private val PLAYLIST_COPY =
    PlaylistCopy(
        title = "Choose videos",
        reading = "Reading the playlist…",
        readFailedTitle = "Couldn't read this playlist",
        tryAgain = "Try again",
        tryAgainFailed = { n -> "Try again for $n failed" },
        back = "Back",
        picked = { n, total -> "$n of $total picked" },
        showingFirst = { shown, total -> "Showing the first $shown of $total" },
        selectAll = "Select all",
        clear = "Clear",
        pickRange = "Pick a range",
        rangeTitle = "Pick a range",
        from = "From",
        to = "To",
        pickThese = "Pick these",
        rangeHelper = "Adds to what's already picked.",
        rangeError = { total -> "Use numbers from 1 to $total, with From first." },
        loadMore = "Load 100 more",
        loadingMore = "Loading…",
        qualityLabel = "Quality for all",
        qualities = PlaylistQualities(best = "Best", p720 = "720p", p480 = "480p", audio = "Audio only"),
        unavailable = "Can't be downloaded",
        pickAtLeastOne = "Pick at least one video",
        download = { n -> "Download $n ${if (n == 1) "video" else "videos"}" },
        addLimit = 500,
        capNote = { limit, picked ->
            "Only the first ${thousands(limit)} of ${thousands(picked)} videos are added at once. Pick the rest again afterwards."
        },
        startFailed = "Couldn't start the list. Try again.",
        adding = { at, total -> "Adding $at of $total…" },
        stopAdding = "Stop adding",
        stopping = "Stopping…",
        done = "Done",
        gone = "This list isn't here any more.",
        results =
            PlaylistResults(
                added = "Added",
                duplicate = "Already in Maglev",
                timeout = "Took too long",
                noSpace = "Not added: storage full",
                stopped = "Not added: you stopped",
                listStopped = "The list stopped",
                waiting = "Waiting",
                reading = "Reading…",
                adding = "Adding…",
            ),
        summary =
            PlaylistSummary(
                done = { added, total, notAdded, already ->
                    "Added $added of $total." +
                        (if (already > 0) " $already already in Maglev." else "") +
                        (if (notAdded > 0) " $notAdded couldn't be downloaded." else "")
                },
                full = { added, total, already ->
                    "Storage full. Added $added of $total." + (if (already > 0) " $already already in Maglev." else "")
                },
                stopped = { added, total, already ->
                    "Stopped. Added $added of $total." + (if (already > 0) " $already already in Maglev." else "")
                },
            ),
    )

/** The same screen on a music site's album or set: songs, not videos. Only the words that name the items differ. */
internal fun playlistCopy(music: Boolean): PlaylistCopy =
    if (!music) {
        PLAYLIST_COPY
    } else {
        PLAYLIST_COPY.copy(
            title = "Choose songs",
            reading = "Reading the list…",
            readFailedTitle = "Couldn't read this list",
            pickAtLeastOne = "Pick at least one song",
            download = { n -> "Download $n ${if (n == 1) "song" else "songs"}" },
            capNote = { limit, picked ->
                "Only the first ${thousands(limit)} of ${thousands(picked)} songs are added at once. Pick the rest again afterwards."
            },
        )
    }

/**
 * `n.toLocaleString('en-US')`: a comma every three digits. Done by hand so the string is the
 * same whatever the phone's locale (the RN code pins en-US for this line).
 */
internal fun thousands(n: Int): String {
    val digits = n.toString()
    val negative = digits.startsWith("-")
    val body = if (negative) digits.substring(1) else digits
    val grouped = body.reversed().chunked(3).joinToString(",").reversed()
    return if (negative) "-$grouped" else grouped
}

internal data class LinkBatchCopy(
    val detailsTitle: String,
    val summary: (added: Int, total: Int, failed: Int) -> String,
    val summaryUndone: String,
    val removing: String,
    val adding: (at: Int, total: Int) -> String,
    val results: Map<String, String>,
    val failedByKind: Map<String, String>,
    val failures: Map<String, String>,
    val siteStopped: (site: String) -> String,
    val notAFile: String,
)

internal val linkBatchCopy =
    LinkBatchCopy(
        detailsTitle = "Links",
        summary = { added, total, failed ->
            if (failed > 0) "Added $added of $total. $failed couldn't be added." else "Added $added of $total."
        },
        summaryUndone = "Removed the links you added.",
        removing = "Removing the links you added",
        adding = { at, total -> "Adding links: $at of $total" },
        results =
            mapOf(
                "added" to "Added",
                "duplicate" to "Already in Transfers",
                "no_space" to "Not added: storage full",
                "stopped" to "Not added: you stopped",
                "listStopped" to "Not added: the site stopped these",
                "timeout" to "Took too long",
                "removed" to "Removed",
                "waiting" to "Waiting",
                "reading" to "Reading…",
                "adding" to "Adding…",
            ),
        failedByKind =
            mapOf(
                "file" to "Couldn't download this file. Try again.",
                "stream" to "Couldn't download this file. Try again.",
                "torrent" to "Couldn't add this torrent. Try again.",
                "link" to "Couldn't use this link. Try again.",
            ),
        failures =
            mapOf(
                "NETWORK" to "Can't reach this site. Check the address.",
                "HTTP_404" to "This page doesn't exist (404).",
                "HTTP_STATUS" to "The server returned an error.",
                "AUTH_REQUIRED" to "This link needs a sign in.",
                "LINK_REFUSED" to "The site refused this link.",
            ),
        siteStopped = { site -> "$site stopped these. The rest carried on." },
        notAFile = "Not a file, and no video on the page.",
    )

/** The signInCopy fields Choose Videos shows, with the same templates. */
internal data class SignInCopy(
    val needsTitle: String,
    val titles: Map<String, String>,
    val tryAgain: String,
    val close: String,
    val openSettings: String,
    val signInTo: (site: String) -> String,
    val signInToCaption: String,
    val tryWithAccount: String,
    val signedInTo: (site: String) -> String,
    val anotherAccount: String,
    val otherWays: String,
    val otherWaysCaption: String,
    val openCookiesFile: String,
    val privateSignInTitle: String,
    val privateSignInBody: String,
    val notInCookiesFile: String,
    val queueUseAccount: (n: Int) -> String,
    val queueNextTime: (site: String) -> String,
    val ytRisk: String,
    val queueTryWithAccount: String,
    val queueListStopped: String,
    val queueListStoppedLine: (reason: String) -> String,
    val queueNeedAccount: (n: Int) -> String,
    val queueRetryFailed: String,
    val queueStopAccount: String,
    val listStoppedReasons: Map<String, String>,
    val listStoppedRateLimited: (site: String?) -> String,
    val listStoppedNotSignedIn: (site: String) -> String,
)

internal val signInCopy =
    SignInCopy(
        needsTitle = "This video needs your account",
        titles =
            mapOf(
                "SITE_NEEDS_LOGIN" to "This video needs your account",
                "SITE_SIGN_IN_REFUSED" to "Your account can't watch this",
                "SITE_BLOCKED_WITH_SIGN_IN" to "YouTube blocked it",
                "SITE_RATE_LIMITED" to "Too many videos for now",
                "SIGN_IN_PRIVATE" to "Private browsing is on",
                "SIGN_IN_BROWSER_UNSUPPORTED" to "Can't use Maglev's browser",
                "SIGN_IN_MISSING" to "This video needs your account",
                "SIGN_IN_FILE_UNREADABLE" to "Import your cookies file again",
                "SIGN_IN_UNAVAILABLE" to "Couldn't use your account",
            ),
        tryAgain = "Try again",
        close = "Close",
        openSettings = "Open settings",
        signInTo = { site -> "Sign in to $site" },
        signInToCaption = "Opens Maglev's browser. Come back here when you're done.",
        tryWithAccount = "Try again with my account",
        signedInTo = { site -> "Signed in to $site" },
        anotherAccount = "Sign in with another account",
        otherWays = "Use a cookies file",
        otherWaysCaption = "For sites that won't sign in here",
        openCookiesFile = "Open cookies file",
        privateSignInTitle = "Private browsing is on",
        privateSignInBody = "On this phone, signing in only lasts until you leave the browser.",
        notInCookiesFile = "Not in your cookies file",
        queueUseAccount = { n -> "Use my account for these $n videos" },
        queueNextTime = { site -> "Also use it on $site next time" },
        ytRisk = "Using your account for lots of downloads can get it limited or banned by YouTube.",
        queueTryWithAccount = "Try these with my account",
        queueListStopped = "The list stopped",
        queueListStoppedLine = { reason -> "The list stopped. $reason" },
        queueNeedAccount = { n -> "$n need your account" },
        queueRetryFailed = "Couldn't run these again.",
        queueStopAccount = "Stop using my account",
        listStoppedReasons =
            mapOf(
                "SITE_RATE_LIMITED" to "YouTube is limiting your account for up to an hour.",
                "SIGN_IN_PRIVATE" to "Private browsing is on.",
                "SIGN_IN_FILE_UNREADABLE" to "Import your cookies file again.",
                "SIGN_IN_BROWSER_UNSUPPORTED" to "Maglev's browser can't share its sign-in on this phone.",
            ),
        listStoppedRateLimited = { site ->
            if (site != null && site != "youtube.com") {
                "$site is limiting your account or connection for now."
            } else {
                "YouTube is limiting your account for up to an hour."
            }
        },
        listStoppedNotSignedIn = { site -> "Maglev isn't signed in to $site." },
    )

/**
 * The plain-English body of each video-site error code (VIDEO_SITE_MESSAGES in
 * utils/videoSites.ts). A code Maglev has no copy for reads as the general failure.
 */internal val VIDEO_SITE_MESSAGES: Map<String, String> =
    mapOf(
        "SITE_NOT_SUPPORTED" to "No video Maglev can read here. Open it in Maglev's browser to find the video.",
        "SITE_NEEDS_LOGIN" to "This site only shows this video to people who are signed in.",
        "SITE_FAILED" to "Couldn't read this video. Try again.",
        "SITE_NO_VIDEO" to "There's no video in this post. Open it in Maglev's browser to see it.",
        "SITE_NO_FORMAT" to "The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy.",
        "VIDEO_SITES_UNAVAILABLE" to "Video sites aren't available in this build.",
        "VIDEO_SITES_OUTDATED" to
            "Video support still runs the version that came with the app, and sites refuse it. Maglev gets the new one by itself on Wi-Fi, or tap Update now.",
        "SITE_STREAM_ONLY" to "This site sends the video in small pieces. Open it in Maglev's browser, play it, then tap the video in Find videos.",
        "SITE_PROTECTED" to "The site locks this video, so Maglev can't save it.",
        "SITE_UNAVAILABLE" to "It may be private, removed or blocked where you are.",
        "SITE_UPCOMING" to "Try again once it's out.",
        "STREAM_LIVE" to "Maglev can save it once the stream has ended.",
        "PLAYLIST_EMPTY" to "It's empty, or every video in it is private or removed.",
        "READ_TIMEOUT" to "The site didn't answer in time. Try again.",
        "LAN_ADDRESS" to "Maglev doesn't read video from addresses on your own network.",
        "SITE_SNAPCHAT_DOWN" to "Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later.",
        "SITE_SNAPCHAT_STORY" to "Snapchat stories and profiles can't be saved.",
        "SITE_SIGN_IN_REFUSED" to "Your account can't watch this video. It may be for members only or private.",
        "SITE_BLOCKED_WITH_SIGN_IN" to "YouTube blocked this video even with your account. Signing in again won't help. Try again later.",
        "SITE_RATE_LIMITED" to "YouTube is limiting your account or connection for up to an hour. Try again later.",
        "SIGN_IN_PRIVATE" to
            "Turn off private browsing to use your account. On this phone, turning it off also signs you out of every site in Maglev's browser.",
        "SIGN_IN_BROWSER_UNSUPPORTED" to "Maglev's browser can't share its sign-in on this phone.",
        "SIGN_IN_MISSING" to "This site only shows this video to people who are signed in.",
        "SIGN_IN_FILE_UNREADABLE" to "Maglev can't open the cookies file you imported any more.",
        "SIGN_IN_UNAVAILABLE" to "Maglev couldn't use your account just now. Try again.",
        "NETWORK" to "Connect to the internet, then try again.",
        "SITE_JS_ENGINE_FAILED" to "YouTube needs a part of Maglev that doesn't run on this phone. Reinstalling Maglev may fix it.",
        "SITE_BLOCKS_READER" to "This site isn't letting Maglev read this page right now. Open it in Maglev's browser instead.",
    )

/** snapchatCopy.downTitle and storyTitle: the error card's own titles for those two codes. */
internal const val SNAPCHAT_DOWN_TITLE = "Try Snapchat again later"
internal const val SNAPCHAT_STORY_TITLE = "Maglev can't save this from Snapchat"
