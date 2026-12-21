package com.maglev.engine.ui.screens.download.options

/**
 * Every word the Download options screen shows, copied from the React Native sources:
 * utils/downloadOptions.ts (OPTIONS_COPY), constants/copy.ts (audioCopy, photoCopy,
 * queueCopy, signInCopy, saveToCard, spaceCheckCopy, empty, notices, banners) and
 * utils/videoSites.ts (the error titles and bodies).
 *
 * The Kotlin and the RN copy are compared string by string by
 * scripts/test-compose-download-options.js, so this file is the one Kotlin source for them.
 */
internal object DownloadOptionsCopy {
    const val title = "Download options"
    const val reading = "Reading the video…"
    const val readAgain = "Checking the video again…"
    const val readThis = "Read this video"
    const val readThisBody = "Maglev reads the page to find the sizes you can pick."
    const val pickLanguage = "Pick a subtitle language, or turn Save subtitles off."
    const val updated = "Updated. Tap Download again."
    const val video = "Video"
    const val audio = "Audio"
    const val wontPlay = "This phone's player can't play this format."
    const val youllGet = "You'll get"
    const val saves = "Save as"
    const val sound = "Sound"
    const val soundLanguage = "Sound language"
    const val soundQuality = "Sound quality"
    const val subtitles = "Subtitles"
    const val saveSubtitles = "Save subtitles"
    const val saveSubtitlesBody = "Saved as a separate file next to the video."
    const val languages = "Languages"
    const val subtitleLanguages = "Subtitle languages"
    const val subtitleLanguagesBody = "Each one is saved as its own file."
    const val madeAutomatically = "Made automatically"
    const val madeAutomaticallyBody = "Made by the site, may have mistakes"
    const val done = "Done"
    const val saveTo = "Save to"
    const val download = "Download"
    const val tryAgain = "Try again"
    const val close = "Close"
    const val cancel = "Cancel"
    const val openInBrowser = "Open in Maglev's browser"
    const val fileName = "File name"
    const val nameEmpty = "Enter a file name."
    const val nameSlash = "A file name can't contain a slash."
    const val updateNow = "Update now"

    /** The site's address is on the card, so the one tap reads a link you have seen. */
    fun readThisFrom(host: String): String = "Read this video from $host"
}

/** The Save as switch's words, one per kind. */
internal object DownloadModeCopy {
    const val all = "All"
    const val video = "Video"
    const val audio = "Audio"
    const val photo = "Photo"

    fun label(mode: DownloadMode): String =
        when (mode) {
            DownloadMode.All -> all
            DownloadMode.Video -> video
            DownloadMode.Audio -> audio
            DownloadMode.Photo -> photo
        }
}

/** constants/copy.ts audioCopy, the parts the screen shows. */
internal object DownloadAudioCopy {
    const val soundQuality = "Sound quality"
    const val format = "Format"
    const val mp3Bitrate = "MP3 bitrate"
    const val opusNote = "Some car stereos and older players can't play Opus."

    val formats: Map<String, String> =
        mapOf("best" to "Best quality", "original" to "Original", "opus" to "Opus", "m4a" to "M4A", "mp3" to "MP3")

    val mp3Rates: Map<String, String> =
        mapOf("variable" to "Variable", "320" to "320 kbps", "256" to "256 kbps", "192" to "192 kbps", "128" to "128 kbps", "96" to "96 kbps")

    fun mp3Above(kbps: Int): String = "Higher than the source ($kbps kbps): bigger, not better"

    fun fallbackNote(pref: String, used: String): String? {
        if (pref == used || (pref != "opus" && pref != "m4a")) return null
        return "No ${formats[pref]} sound here, so ${formats[used]} is picked."
    }
}

/** constants/copy.ts photoCopy, every line the item list uses. */
internal object DownloadPhotoCopy {
    const val label = "Photo"
    const val listLabel = "Photos"
    const val itemsLabel = "Photos and videos"
    const val oneByOne = "Full size, saved one after another."
    const val pickAll = "Pick all"
    const val clearAll = "Clear all"
    const val pickOne = "Pick at least one photo."
    const val pickOneItem = "Pick at least one photo or video."
    const val itemNamesHint = "Each photo and video gets its place in the post as its number."

    fun row(position: Int): String = "Photo $position"

    fun videoRow(position: Int): String = "Video $position"

    fun size(width: Int?, height: Int?): String = if (width != null && height != null) "$width × $height" else "Full size"

    fun one(width: Int?, height: Int?): String = if (width != null && height != null) "Photo · $width × $height" else "Photo"

    fun youllGetOne(width: Int?, height: Int?): String =
        if (width != null && height != null) "You'll get the photo · $width × $height" else "You'll get the photo"

    fun youllGetSome(n: Int): String = if (n == 1) "You'll get 1 photo" else "You'll get $n photos"

    fun picked(k: Int, n: Int): String = "$k of $n picked"

    fun namesHint(ext: String): String = "Each photo gets its number: 2.$ext, 3.$ext…"

    fun youllGetItems(photos: Int, videos: Int): String =
        when {
            photos == 0 -> if (videos == 1) "You'll get 1 video" else "You'll get $videos videos"
            videos == 0 -> if (photos == 1) "You'll get 1 photo" else "You'll get $photos photos"
            else -> "You'll get ${if (photos == 1) "1 photo" else "$photos photos"} and ${if (videos == 1) "1 video" else "$videos videos"}"
        }

    fun allOneByOne(quality: String): String =
        if (quality == "best") {
            "Photos full size, videos at their best, saved one after another."
        } else {
            "Photos full size, videos up to $quality, saved one after another."
        }

    fun countPhotos(n: Int): String = "$n ${if (n == 1) "photo" else "photos"}"

    fun countVideos(n: Int): String = "$n ${if (n == 1) "video" else "videos"}"
}

/** constants/copy.ts signInCopy, the parts the screen shows. */
internal object DownloadSignInCopy {
    const val needsTitle = "This video needs your account"
    const val optionsRow = "Your account"
    const val optionsDontUse = "Don't use"
    const val optionsUse = "Use my account"
    const val checkingAgain = "Checking the video again…"
}

/** constants/copy.ts saveToCard, the parts the Save to card shows. */
internal object DownloadSaveCopy {
    const val title = "Save to"
    const val chipDefault = "Default"
    const val chipByType = "By type"
    const val chipMore = "More"
    const val noteDefault = "Straight into your download folder"
    const val noteOnlyThis = "Only for this download"
    const val noteBatchByType = "Each file goes in its type folder"
    const val sheetSubtitle = "Only for this download."
    const val defaultFolder = "Default folder"
    const val typeFolders = "Type folders"
    const val yourFolders = "Your folders"
    const val newFolder = "New folder"
    const val choosePhone = "Choose from phone"
    const val nameTitle = "New folder"
    const val nameLabel = "Folder name"
    const val useFolder = "Use folder"
    const val cancel = "Cancel"
    const val pickAgain = "Pick again"
    const val groupLabel = "Choose where to save"

    fun newFolderHint(root: String): String = "Made inside $root"

    fun missingTitle(name: String): String = "Maglev can't save to $name"

    const val missingBody = "The folder was moved or deleted, or access was removed."
    const val neverWorkedBody = "Pick another one."
}

/** constants/copy.ts queueCopy and the notices the add raises. */
internal object DownloadQueueCopy {
    const val addToQueue = "Add to queue"
    const val added = "Added to queue"
    const val view = "View"
    const val duplicate = "This link is already in Transfers."
    const val startEngine = "Start the downloader"
    const val engineStoppedTitle = "The downloader stopped"
    const val engineStoppedNoReason = "It couldn't be started again."
    const val startFailed = "Couldn't start this download."
}

/** constants/copy.ts spaceCheckCopy and the not-enough-space banner. */
internal object DownloadSpaceCopy {
    const val notEnoughTitle = "Not enough space"
    const val checkAgain = "Check again"
    const val freeUp = "Free up space"
    const val openHolder = "Open it"

    fun holder(name: String, more: String, others: Int, othersMore: String): String =
        "$name needs $more more" +
            (if (others > 0) ", and ${if (others == 1) "1 other download needs" else "$others other downloads need"} $othersMore" else "") +
            "."

    const val pauseToFit = "Pause it to download this first."

    fun freeUpLine(shortfall: String): String = "Free up $shortfall to download this."

    fun freeUpLineWithPending(shortfall: String): String = "Free up $shortfall to download this. Your other downloads are using the rest."
}

/** The video read errors: titles (constants/copy.ts videoReadErrorTitle) and bodies (utils/videoSites.ts videoSiteErrorMessage). */
internal object DownloadErrorCopy {
    private const val POST_FAILED = "Couldn't read this post. Try again."

    /** The title for a failed read, by code. */
    fun title(code: String?, post: Boolean = false): String =
        when (code) {
            "NETWORK" -> "You're offline"
            "READ_TIMEOUT" -> "The site took too long"
            "SITE_UNAVAILABLE" -> "This video isn't available"
            "SITE_NEEDS_LOGIN", "SIGN_IN_MISSING" -> DownloadSignInCopy.needsTitle
            "SITE_SIGN_IN_REFUSED" -> "Your account can't watch this"
            "SITE_BLOCKED_WITH_SIGN_IN" -> "YouTube blocked it"
            "SITE_RATE_LIMITED" -> "Too many videos for now"
            "SIGN_IN_PRIVATE" -> "Private browsing is on"
            "SIGN_IN_BROWSER_UNSUPPORTED" -> "Can't use Maglev's browser"
            "SIGN_IN_FILE_UNREADABLE" -> "Import your cookies file again"
            "SIGN_IN_UNAVAILABLE" -> "Couldn't use your account"
            "SITE_PROTECTED" -> "Maglev can't save this video"
            "SITE_UPCOMING", "STREAM_LIVE" -> "This video isn't ready yet"
            "SITE_NO_VIDEO" -> "No video here"
            "SITE_SNAPCHAT_DOWN" -> "Try Snapchat again later"
            "SITE_SNAPCHAT_STORY" -> "Maglev can't save this from Snapchat"
            "SITE_NO_FORMAT", "SITE_STREAM_ONLY", "SITE_NOT_SUPPORTED" -> "Maglev can't save this one yet"
            "VIDEO_SITES_OUTDATED", "OUTDATED" -> "Video support needs an update"
            "VIDEO_SITES_UNAVAILABLE" -> "Video sites aren't available"
            "SITE_JS_ENGINE_FAILED" -> "Can't read YouTube on this phone"
            "SITE_BLOCKS_READER" -> "This site is blocking Maglev"
            "LAN_ADDRESS" -> "Couldn't use this link"
            else -> if (post) "Couldn't read this post" else "Couldn't read this video"
        }

    /** The body for a failed read, by code. Never the engine's own text. */
    fun body(code: String?, details: DownloadErrorDetails? = null, post: Boolean = false): String {
        val site = details?.site?.trim()?.takeIf { it.isNotEmpty() }
        val kind = if (post) "post" else "video"
        return when (code) {
            "SITE_NEEDS_LOGIN" -> "${site ?: "This site"} only shows this $kind to people who are signed in."
            "SITE_SIGN_IN_REFUSED" ->
                if (post) {
                    "Your ${site?.let { "$it " } ?: ""}account can't see this post. It may be for members only or private."
                } else {
                    "Your ${site?.let { "$it " } ?: ""}account can't watch this video. It may be for members only or private."
                }
            "SIGN_IN_MISSING" ->
                if (details?.source == "file") {
                    "The cookies file you imported has nothing for ${site ?: "this site"}."
                } else {
                    "${site ?: "This site"} only shows this $kind to people who are signed in."
                }
            "SITE_RATE_LIMITED" ->
                if (site != null && site != "youtube.com") {
                    "$site is limiting your account or connection for now. Try again later."
                } else {
                    "YouTube is limiting your account or connection for up to an hour. Try again later."
                }
            else -> {
                val text = bodyForKnown(code)
                if (post && text == MESSAGES.getValue("SITE_FAILED")) POST_FAILED else text
            }
        }
    }

    private fun bodyForKnown(code: String?): String = MESSAGES[code] ?: MESSAGES.getValue("SITE_FAILED")

    /** VIDEO_SITE_MESSAGES, with Snapchat's two shared with its own copy. */
    private val MESSAGES: Map<String, String> =
        mapOf(
            "SITE_NOT_SUPPORTED" to "No video Maglev can read here. Open it in Maglev's browser to find the video.",
            "SITE_NEEDS_LOGIN" to "This site only shows this video to people who are signed in.",
            "SITE_FAILED" to "Couldn't read this video. Try again.",
            "SITE_NO_VIDEO" to "There's no video in this post. Open it in Maglev's browser to see it.",
            "SITE_NO_FORMAT" to "The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy.",
            "VIDEO_SITES_UNAVAILABLE" to "Video sites aren't available in this build.",
            "VIDEO_SITES_OUTDATED" to
                "Video support still runs the version that came with the app, and sites refuse it. Maglev gets the new one by itself on Wi-Fi, or tap Update now.",
            "SITE_STREAM_ONLY" to
                "This site sends the video in small pieces. Open it in Maglev's browser, play it, then tap the video in Find videos.",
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

    /** The codes that mean "your account": the block, the card and the notification take their rules from this list. */
    val SIGN_IN_CODES: Set<String> =
        setOf(
            "SITE_NEEDS_LOGIN",
            "SITE_SIGN_IN_REFUSED",
            "SITE_BLOCKED_WITH_SIGN_IN",
            "SITE_RATE_LIMITED",
            "SIGN_IN_PRIVATE",
            "SIGN_IN_BROWSER_UNSUPPORTED",
            "SIGN_IN_MISSING",
            "SIGN_IN_FILE_UNREADABLE",
            "SIGN_IN_UNAVAILABLE",
        )

    fun isSignInCode(code: String?): Boolean = code != null && code in SIGN_IN_CODES

    /** What the error card offers first, and second: the browser, a retry, closing, or the account block. */
    fun actions(code: String?): Pair<String, String?> =
        when (code) {
            "SITE_NEEDS_LOGIN", "SITE_SIGN_IN_REFUSED", "SITE_BLOCKED_WITH_SIGN_IN", "SIGN_IN_PRIVATE",
            "SIGN_IN_MISSING", "SIGN_IN_FILE_UNREADABLE", "SIGN_IN_BROWSER_UNSUPPORTED", "SIGN_IN_UNAVAILABLE",
            -> "open" to "close"
            "SITE_RATE_LIMITED" -> "close" to null
            "SITE_NOT_SUPPORTED", "SITE_NO_FORMAT", "SITE_STREAM_ONLY", "SITE_UNAVAILABLE", "SITE_NO_VIDEO", "PLAYLIST_EMPTY" -> "browser" to "close"
            "SITE_PROTECTED", "SITE_UPCOMING", "SITE_SNAPCHAT_DOWN", "SITE_SNAPCHAT_STORY", "LAN_ADDRESS", "VIDEO_SITES_UNAVAILABLE" -> "close" to null
            "STREAM_LIVE", "SITE_JS_ENGINE_FAILED", "SITE_BLOCKS_READER" -> "close" to "browser"
            "VIDEO_SITES_OUTDATED" -> "update" to "close"
            "NETWORK" -> "retry" to "close"
            else -> "retry" to "browser"
        }
}
