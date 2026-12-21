package com.maglev.engine.ui.screens.add

/**
 * Every string the Add a link screen shows, in the order app/add-download.tsx uses it, with
 * the copy constants it reads from constants/copy.ts, utils/downloadCopy.ts and
 * utils/linkRecognised.ts. No logic: which string a state shows is in [AddDownloadLogic].
 *
 * scripts/test-compose-add.js reads the React Native source and this file together: every const
 * here must be a string the RN screen (or a source it reads) has, and every string of the ported
 * phases there must be here. American "Recognized" is the RN spelling, kept.
 */
internal object AddDownloadCopy {
    // --- the header, every phase ---
    const val title = "Add a link"
    const val goBack = "Go back"

    // --- input ---
    const val link = "Link"
    const val pasteALink = "Paste a link"
    const val paste = "Paste"
    const val getInfo = "Get info"
    const val invalidLink = "That isn't a link. Use a link that starts with http or https."
    const val clipboardEmpty = "Your clipboard is empty."

    // --- probing and reading ---
    const val checkingLink = "Checking the link…"
    const val readingVideo = "Reading the video…"
    const val lookingForVideo = "Looking for a video on this page…"
    const val cancel = "Cancel"

    // --- ready (a file, or a video page) ---
    const val fileName = "File name"
    const val sizeUnknown = "Size unknown"
    const val resumable = "You can pause and resume this one."
    const val notResumable = "This server can't resume. It starts over if it stops."
    const val start = "Start"
    const val addToQueue = "Add to queue"
    const val enterFileName = "Enter a file name."
    const val slashFileName = "A file name can't contain a slash."
    const val quality = "Quality"
    const val wontPlay = "This phone's player can't play this format."

    // --- add failures ---
    const val startDownloadFailed = "Couldn't start this download."
    const val alreadyInTransfers = "This link is already in Transfers."
    const val downloaderStopped = "The downloader stopped"
    const val stoppedNoReason = "It couldn't be started again."
    const val startDownloader = "Start the downloader"
    const val updateFailed = "Couldn't update video support. Check your connection and try again."
    const val notEnoughSpace = "Not enough space"
    const val notEnoughSpaceBody = "Free up some storage, then try again."

    // --- the video-site messages this slice shows (VIDEO_SITE_MESSAGES in utils/videoSites.ts) ---
    const val siteNoVideo = "There's no video in this post. Open it in Maglev's browser to see it."
    const val siteNoFormat = "The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy."
    const val siteFailed = "Couldn't read this video. Try again."
    const val siteNetwork = "Connect to the internet, then try again."
    const val siteNotSupported = "No video Maglev can read here. Open it in Maglev's browser to find the video."
    const val siteNeedsLogin = "This site only shows this video to people who are signed in."

    // --- errors ---
    const val badLink = "Couldn't use this link"
    const val blockedTitle = "Blocked by your network settings"
    const val waitingForNetwork = "Waiting for Wi-Fi"
    const val deviceOnNetwork = "A device on your network"
    const val noConnection = "No connection"
    const val noConnectionBody = "Check your connection, then try again."
    const val blockedBody =
        "Your network settings block downloads right now. Open settings to change that, or add it anyway and it starts when downloads are allowed."
    const val lanText = "This address points to a device on your network."
    const val lanBody = "If it's your own server, allow this device. Only do this for devices you trust."
    const val notAFileBody =
        "This is a web page, not a file. On the page, long-press the download button, tap Copy link address, then paste it here."
    const val authBody =
        "This site wants you to sign in. Sign in on the site in your browser, copy the download link again, and paste it here."
    const val refusedBody =
        "The site refused this link. Open the page in Maglev's browser and start the download from there, or paste a fresh link."
    const val somethingWentWrong = "Something went wrong."
    const val openSettings = "Open settings"
    const val addAnyway = "Add anyway"
    const val allowDevice = "Allow this device"
    const val back = "Back"
    const val tryAgain = "Try again"
    const val pasteAnother = "Paste another link"
    const val openInBrowser = "Open in browser"
    const val openInMaglevBrowser = "Open in Maglev's browser"
    const val updateNow = "Update now"

    // --- lines built from values ---
    const val waitsForWifi = "This waits for Wi-Fi."

    /** `mobileDataLine` in constants/copy.ts: null when off mobile data, or when there is no size to warn about. */
    fun mobileData(sizeText: String): String = "You're on mobile data. This is $sizeText."

    fun fileExtension(ext: String): String = "File extension: $ext"

    /** `recognisedCopy` in constants/copy.ts. */
    fun recognised(what: String): String = "Recognized: $what"

    fun recognisedVideo(site: String): String = "$site video"
    fun recognisedPost(site: String): String = "$site post"
    fun recognisedSong(site: String): String = "$site song"
    fun recognisedShare(site: String, folder: Boolean): String = "$site " + (if (folder) "folder" else "file")
    fun recognisedSongs(site: String): String = "$site album or playlist"
    fun recognisedArtist(site: String): String = "$site artist"
    fun recognisedFeatured(site: String): String = "$site playlist"
    fun recognisedOther(host: String): String = "Link to $host"
}
