package com.maglev.engine.share

/** Card copy. Mirrors `quickShareCopy` in constants/copy.ts; scripts/test-quick-share.js keeps the two equal. */
object QuickShareText {
    const val GETTING_DETAILS = "Getting details…"
    const val MAGNET_NAME = "Magnet link"
    const val TORRENT_NAME = "Torrent file"
    const val LOCAL_TORRENT = "Local device blocked. Use a trusted IP address or .local name."
    const val ADDING = "Adding…"
    const val SIZE_UNKNOWN = "Size unknown"
    const val SAVES_TO = "Saves to"
    const val DOWNLOAD = "Download"
    const val DOWNLOAD_ANYWAY = "Add anyway"
    const val OPEN_IN_MAGLEV = "Open in Maglev"
    const val FREE_UP_SPACE = "Free up space"
    const val FIND_VIDEOS = "Find media on this page"
    const val CLOSE = "Close"
    const val WEB_PAGE = "This is a web page, not a file"
    const val CHECKING = "Checking the link…"
    const val SERVER_BUSY = "The server is busy"
    const val COULD_NOT_CHECK = "Couldn't check this link"
    const val TRY_AGAIN = "Try again"
    const val PASTE_ANOTHER = "Paste another link"
    const val LINK_EXPIRED = "Link expired"
    const val LINK_EXPIRED_BODY = "This link has stopped working. Open the page it came from and copy a new link."

    /** The card's title over a share link's own words (`SHARE_*`, http_dl/share_link.rs), short enough for one line. */
    fun shareTitle(code: String): String = when (code) {
        "SHARE_PRIVATE" -> "Private file"
        "SHARE_QUOTA" -> "Too many downloads today"
        "SHARE_NOT_A_FILE" -> "Not a download"
        "SHARE_FOLDER" -> "A folder, not a file"
        "SHARE_GONE" -> "Couldn't find the file"
        else -> "Couldn't find the file"
    }
    const val NO_LINK = "No link in what you shared"
    const val COPY_DETAILS = "Copy details"
    const val DETAILS_COPIED = "Copied. Paste it into your bug report."
    const val ALREADY_IN = "Already in Maglev"
    const val ADD_TO_QUEUE = "Add to queue"
    const val ADDED_TO_QUEUE = "Added to queue"
    const val ADDING_TO_QUEUE = "Adding to queue"
    const val ADDED = "Added to Maglev"
    const val REPAIR = "Restore torrent details"
    const val REPAIR_NOTE = "Your folder and file choices stay the same."
    const val REPAIRED = "Torrent details restored."
    const val ADDED_SERVICE_LATER = "Added to Maglev. It starts when you open the app."
    const val COULD_NOT_ADD = "Couldn't add that. Try again."
    /** The queue that waits for the access to all files has no room left ([AccessHold.MAX]). */
    val HELD_FULL = "Maglev is already holding ${AccessHold.MAX} things. Give it access to all files, then share this again."
    const val ENGINE_FAILED = "Maglev couldn't start. Open the app and try again."

    /** The low-space line: the space to free, as formatted by the card. Mirrors `quickShareCopy.notEnoughSpace`. */
    /** A file over 4 GB for a folder on a FAT32 SD card. Same words as the engine's FILE_TOO_LARGE and the app's sheets (CARD_TOO_BIG_TEXT in utils/downloadCopy.ts). */
    const val TOO_BIG_FOR_CARD = "This file is bigger than the card's format allows (4 GB). Use phone storage."

    fun notEnoughSpace(shortfall: String, othersPending: Boolean) =
        "Not enough space. Free up $shortfall to download this." + if (othersPending) " Your other downloads are using the rest." else ""

    /** A magnet sent to the default debrid service; it reaches the service a few seconds later. Mirrors `quickShareCopy.sendingTo`. */
    fun sendingTo(service: String) = "Sending to $service"

    /** Some files of a share were skipped. [total] is how many the user shared. Mirrors `quickShareCopy.someKept`. */
    fun someKept(kept: Int, total: Int) = "Added $kept of $total files. The rest couldn't be read."

    // The Quick card for a video link. Mirrors `quickShareCopy.video`.
    const val EXPERIMENTAL = "Experimental"
    const val READING_SONG = "Reading the song…"
    const val READING_VIDEO = "Reading the video…"
    const val LOOKING_FOR_VIDEO = "Looking for a video on this page…"
    /** Before the read of a post or an unknown page, which can hold photos, a video or sound. */
    const val READING_MEDIA = "Reading the media…"
    const val LOOKING_FOR_MEDIA = "Looking for media on this page…"
    const val READING_PLAYLIST = "Reading the playlist…"
    const val STILL_READING = "Still reading. Some sites take a while."
    const val DOWNLOAD_AFTER_READ = "Download saves it as soon as it's read."
    const val GETTING_READY = "Getting video support ready…"
    const val MORE_OPTIONS = "More options"
    const val PICK_QUALITY = "Pick a quality"
    const val READ_THIS_VIDEO = "Read this video"
    const val PAGE_LINK_TITLE = "A link to a video page"
    const val LOOK_FOR_MEDIA = "Look for media"
    const val PAGE_MEDIA_TITLE = "A page that may have media"
    const val PART_OF_PLAYLIST = "Part of a playlist"
    const val GET_PLAYLIST = "Get the playlist"
    const val CHOOSE_VIDEOS = "Choose videos"
    const val CHOOSE_SONGS = "Choose songs"
    const val OPEN_IN_BROWSER = "Browser"
    const val COMPACT_SIGN_IN = "Sign in"
    const val MAY_NEED_ACCOUNT_BODY = "This post may need a sign-in, or it may have been removed."

    /** Only a complete existing action set can use the compact presentation. */
    fun compactAccountActions(code: String?, main: String, other: String?, browser: Boolean): Boolean =
        code == "SITE_MAY_NEED_LOGIN" && browser &&
            ((main == "SIGN_IN" && other == "TRY_ACCOUNT") || (main == "TRY_ACCOUNT" && other == "SIGN_IN"))
    const val UPDATE_NOW = "Update now"
    const val ADDING_TO_MAGLEV = "Adding to Maglev"
    const val SLOW_TITLE = "This site is taking too long"
    const val SLOW_BODY = "Maglev keeps trying for a little longer. You can also open it in Maglev's browser."
    const val PLAYLIST_TITLE = "This link is a playlist"
    const val PLAYLIST_BODY = "Choose which videos to download."
    const val TOO_LONG_BODY = "Try again, or open it in Maglev's browser."
    const val NO_SPACE_TITLE = "Not enough space for this download"
    const val ALREADY_BODY = "It's in Transfers."
    const val SHOW = "Show"
    // Download right away: the bar, and the lines a card shows when the share opened it anyway. Mirrors
    // `quickShareCopy.bar` and `quickShareCopy.video` in constants/copy.ts.
    const val BAR_STARTS_LATER = "It starts when you open the app."
    const val BAR_ALREADY = "Already adding this link"
    const val BAR_CANCELLED = "Canceled"
    const val BAR_UNDO_PENDING = "Removing…"
    const val BAR_UNDO_FAILED = "Couldn't finish Undo"
    const val UNDO = "Undo"
    const val ASK_HINT = "You chose Ask each time for video quality. To download without this card, pick a quality in Settings › Video sites."
    const val CHANGE = "Change"
    const val NEEDS_NOTIFICATIONS = "Download right away needs notifications. Turn them on in Settings."
    /** The bar's muted line before anything is read: the site and what will be saved, never a claim about the video. */
    fun barLine(site: String, what: String) = "$site · $what"
    const val STORAGE_TITLE = "Maglev can't save to your download folder"
    const val STORAGE_BODY = "Pick the folder again in Storage settings."
    const val ACCESS_TITLE = "Maglev needs access to all files"
    const val ACCESS_BODY = "Allow it, then try again."
    const val OPEN_STORAGE = "Storage settings"

    // Sign-in for video sites. Mirrors `signInCopy` in constants/copy.ts (the card's words).
    const val NEEDS_TITLE_SHORT = "Needs your account"
    const val SIGN_IN_CAPTION = "Opens Maglev's browser. Come back here when you're done."
    const val TRY_WITH_ACCOUNT = "Try again with my account"
    const val ANOTHER_ACCOUNT = "Sign in with another account"
    const val OTHER_WAYS = "Use a cookies file"
    const val OPEN_COOKIES_FILE = "Open cookies file"
    const val OPEN_SETTINGS = "Open settings"
    const val OPEN = "Open"
    /** Under the account switch: what turning it on means from now on. */
    const val ACCOUNT_NOTE = "When a video needs it, without asking."
    const val YT_RISK = "Using your account for lots of downloads can get it limited or banned by YouTube."
    const val PRIVATE_SIGN_IN_TITLE = "Private browsing is on"
    const val PRIVATE_SIGN_IN_BODY = "On this phone, signing in only lasts until you leave the browser."
    fun signInTo(site: String) = "Sign in to $site"
    fun signedInTo(site: String) = "Signed in to $site"
    fun useMyAccount(site: String) = "Use my ${if (site == "youtube.com") "YouTube" else site} account"

    /** The site's name in a sentence, or "This site" when the read didn't name one. */
    private fun siteOr(site: String?) = site?.takeIf { it.isNotEmpty() } ?: "This site"

    /** The quality line before the read: the setting, never a claim about the video. */
    fun upTo(quality: String) = "Up to $quality"
    fun videosAndPhotos(quality: String) = "Videos up to $quality, photos full size"

    /** The Video | Audio switch. */
    const val SWITCH_LABEL = "Save as"
    const val VIDEO = "Video"
    /** The left half of the switch while a post or an unknown page is read. */
    const val MEDIA = "Media"
    const val AUDIO = "Audio"
    const val PHOTO = "Photo"
    /** On Photo: a single photo with its size, or a count for the selected items. As `photoCopy` in constants/copy.ts. */
    fun youllGetPhoto(width: Int?, height: Int?) = if (width != null && height != null) "You'll get the photo · $width × $height" else "You'll get the photo"
    const val SELECT_ALL = "Select all"
    const val CLEAR_ALL = "Clear all"
    /** The button beside Select all: what it changes the pictures to. */
    const val SHOW_ALBUM = "Show as an album"
    const val SHOW_ONE_BY_ONE = "Show one at a time"
    /** The one button under a picture on the whole screen. */
    const val DONT_SAVE_THIS = "Don't save this one"
    const val PICK_THIS = "Pick this one"
    const val NO_PREVIEW = "No preview"
    const val UNKNOWN_VIDEO = "This video is unavailable."
    fun picked(n: Int, total: Int) = "$n of $total picked"
    const val ENLARGE = "Enlarge"
    /** What a screen reader says for a picture: "Photo 2 of 4, picked". */
    fun pictureState(name: String, picked: Boolean) = "$name, ${if (picked) "picked" else "not picked"}"
    /** On the picture itself: its place among everything in the post. */
    fun place(n: Int, total: Int) = "$n / $total"
    fun showItem(name: String) = "$SHOW $name"
    fun tileName(photo: Boolean, index: Int, total: Int) = "${if (photo) PHOTO else VIDEO} $index of $total"
    const val PHOTOS_ONE_BY_ONE = "Full size, saved one after another."
    /** All, for a post of photos and videos: every item, photos as photos and videos as video. As `photoCopy` in constants/copy.ts. */
    const val ALL = "All"
    fun allOneByOne(quality: String) =
        if (quality == "best") "Photos full size, videos at their best, saved one after another." else "Photos full size, videos up to $quality, saved one after another."

    /** The quality line before the read, in Audio: the format, never a claim about the video. */
    const val M4A_AUDIO = "M4A audio"
    const val MP3_AUDIO = "MP3 audio"

    /** The Audio format setting as the line before the read says it: what will be saved, not a claim about the video. */
    fun audioBeforeRead(format: String) = when (format) {
        "best" -> "Best quality audio"
        "original" -> "Original audio"
        "opus" -> "Opus audio"
        "mp3" -> MP3_AUDIO
        else -> M4A_AUDIO
    }
    const val NO_SAVEABLE_VIDEO = "Maglev couldn't find a video it can save here."
    const val NO_AUDIO = "This video has no sound Maglev can save."
    /** Video or Audio was tapped while the link was read, and it turned out to be photos. */
    const val ONLY_PHOTOS = "This post has only photos."
    const val PHOTO_HAS_NO_SOUND = "A photo has no sound to save."
    const val TALLEST = "The tallest this video has"
    /** The picked height has no decoder on this phone (every other height is the same, or it was picked by hand). */
    const val WONT_PLAY = "This phone's player can't play this format."
    /** The Video quality setting reaches a taller height, but this phone can't play it, so a shorter one is picked. */
    const val TALLER_WONT_PLAY = "Taller sizes won't play on this phone"

    /** For joined tracks [size] already includes the selected audio. Preserve the estimate marker. */
    fun youllGet(what: String, size: String?, joined: Boolean = false): String {
        if (!joined) return "You'll get $what · ${size ?: "size unknown"}"
        val total = if (size == null) "total size unknown" else "$size total"
        return "$what · $total"
    }
    /** [line] is the Audio plan's own line ("Opus audio, 160 kbps · ~4.1 MB"): the kind, the bitrate and the size in one. */
    fun youllGetLine(line: String) = "You'll get $line"
    fun postVideos(n: Int) = "This post has $n videos. Maglev saves the first."
    fun playlistMeta(n: Int, music: Boolean = false) =
        if (music) (if (n == 1) "Playlist · 1 song" else "Playlist · $n songs")
        else if (n == 1) "Playlist · 1 video" else "Playlist · $n videos"
    fun firstOf(shown: Int, total: Int) = "Showing the first $shown of $total"
    fun unavailableLine(n: Int, songs: Boolean = false): String {
        val one = if (songs) "song" else "video"
        return if (n == 1) "1 $one can't be downloaded. It's private or removed." else "$n ${one}s can't be downloaded. They're private or removed."
    }
    /** List entries the site gave no address for. The same words as Choose videos (`noLink` in constants/copy.ts). */
    fun noLinkLine(n: Int, songs: Boolean = false): String {
        val one = if (songs) "song" else "video"
        return if (n == 1) "1 $one left out. The site gave no link to it." else "$n ${one}s left out. The site gave no links to them."
    }
    fun tooLong(host: String) = "$host took too long to answer"
    fun freeUp(size: String) = "Free up $size to download it."

    /**
     * Error titles (banner style) per read error code. An unknown code is "Couldn't read this video". [source] only
     * matters for a missing sign-in: the cookies file has nothing for the site, or the browser isn't signed in.
     */
    fun errorTitle(code: String?, source: String? = null, post: Boolean = false, song: Boolean = false, page: Boolean = false): String = when (code) {
        "SITE_NOT_SUPPORTED" -> "No media Maglev can save here"
        "SITE_STREAM_ONLY" -> "Save this one from Maglev's browser"
        "SITE_NO_FORMAT" -> "Maglev can't save this video"
        "SITE_PROTECTED" -> "This video is locked"
        "SITE_UNAVAILABLE" -> if (post) "This post isn't available" else "This video isn't available"
        "SITE_NEEDS_LOGIN" -> "Needs your account"
        "SITE_SIGN_IN_REFUSED" -> if (post) "Your account can't see this" else "Your account can't watch this"
        "SITE_MAY_NEED_LOGIN" -> "May need your account"
        "SITE_BLOCKED_WITH_SIGN_IN" -> "YouTube blocked it"
        "SITE_RATE_LIMITED" -> "Too many downloads for now"
        "SIGN_IN_PRIVATE" -> "Private browsing is on"
        "SIGN_IN_BROWSER_UNSUPPORTED" -> "Can't use Maglev's browser"
        "SIGN_IN_MISSING" -> if (source == "file") "Not in your cookies file" else "Needs your account"
        "SIGN_IN_FILE_UNREADABLE" -> "Import your cookies file again"
        "SIGN_IN_UNAVAILABLE" -> "Couldn't use your account"
        "SITE_NO_VIDEO" -> if (post) "Couldn't read this post" else "No media here"
        "SITE_SNAPCHAT_DOWN" -> "Try Snapchat again later"
        "SITE_SNAPCHAT_STORY" -> "Maglev can't save this from Snapchat"
        "STREAM_LIVE" -> "This is a live stream"
        "SITE_UPCOMING" -> "This video hasn't started yet"
        "NETWORK" -> "You're offline"
        "READ_TIMEOUT" -> "The site took too long"
        "VIDEO_SITES_OUTDATED" -> "Video support needs an update"
        "SITE_RESTORE_PENDING" -> "Restart Maglev"
        "SITE_READER_FAILED" -> "Video reader couldn't start"
        "SITE_JS_ENGINE_FAILED" -> "Can't read YouTube on this phone"
        "SITE_BLOCKS_READER" -> "This site is blocking Maglev"
        "VIDEO_SITES_UNAVAILABLE" -> "Video sites aren't available"
        "PLAYLIST_EMPTY" -> "Nothing to download in this playlist"
        "LAN_ADDRESS" -> "This address is on your own network"
        // A photo post is not a video: the general title names the post instead. As `videoReadErrorTitle` in constants/copy.ts.
        else -> when {
            page -> "Couldn't read this link"
            song -> "Couldn't read this song"
            post -> "Couldn't read this post"
            else -> "Couldn't read this video"
        }
    }

    /**
     * The error's body. An unknown code gets the failed read's. [site] is the site that asked for an account
     * (`details.site`) and [source] where the account would have come from (`details.source`); neither is ever yt-dlp's text.
     */
    fun errorBody(code: String?, site: String? = null, source: String? = null, post: Boolean = false): String = when (code) {
        // [post] is a link to a post site (`VideoHosts.isPostLink`): its words say "post", as `videoSiteErrorMessage` does.
        "SITE_NOT_SUPPORTED" -> "Open it in Maglev's browser to look there."
        "SITE_MAY_NEED_LOGIN" -> "${siteOr(site)} didn't show this post. It may need an account, or it was removed."
        "SITE_PHOTOS_REFUSED" -> "There's no video in this post. If it has photos, X doesn't let Maglev read them. Open it in Maglev's browser to see them."
        "SITE_STREAM_ONLY" -> "This site sends the video in small pieces. Open it in Maglev's browser, play it, then tap the video in Found."
        "SITE_NO_FORMAT" -> "The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy."
        "SITE_PROTECTED" -> "The site locks this video, so Maglev can't save it."
        "SITE_UNAVAILABLE" -> "It may be private, removed or blocked where you are."
        "SITE_NEEDS_LOGIN" -> "${siteOr(site)} only shows this ${if (post) "post" else "video"} to people who are signed in."
        "SITE_SIGN_IN_REFUSED" ->
            if (post) "Your ${if (site != null) "$site " else ""}account can't see this post. It may be for members only or private."
            else "Your ${if (site != null) "$site " else ""}account can't watch this video. It may be for members only or private."
        "SITE_BLOCKED_WITH_SIGN_IN" -> "YouTube blocked this video even with your account. Signing in again won't help. Try again later."
        "SITE_RATE_LIMITED" -> {
            val s = site?.trim()?.ifEmpty { null }
            if (s != null && s != "youtube.com") "$s is limiting your account or connection for now. Try again later."
            else "YouTube is limiting your account or connection for up to an hour. Try again later."
        }
        "SIGN_IN_PRIVATE" -> "Turn off private browsing to use your account. On this phone, turning it off also signs you out of every site in Maglev's browser."
        "SIGN_IN_BROWSER_UNSUPPORTED" -> "Maglev's browser can't share its sign-in on this phone."
        "SIGN_IN_MISSING" ->
            if (source == "file") "The cookies file you imported has nothing for ${site ?: "this site"}." else "${siteOr(site)} only shows this ${if (post) "post" else "video"} to people who are signed in."
        "SIGN_IN_FILE_UNREADABLE" -> "Maglev can't open the cookies file you imported any more."
        "SIGN_IN_UNAVAILABLE" -> "Maglev couldn't use your account just now. Try again."
        "SITE_NO_VIDEO" -> if (post) "Maglev couldn't find any photos or videos to save. Open the post in Maglev's browser."
            else "There's no media Maglev can save here. Open it in Maglev's browser to see it."
        "SITE_SNAPCHAT_DOWN" -> "Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later."
        "SITE_SNAPCHAT_STORY" -> "Snapchat stories and profiles can't be saved."
        "STREAM_LIVE" -> "Maglev can save it once the stream has ended."
        "SITE_UPCOMING" -> "Try again once it's out."
        "READ_TIMEOUT" -> "The site didn't answer in time. Try again."
        "NETWORK" -> "Connect to the internet, then try again."
        "VIDEO_SITES_OUTDATED" -> "Video support still runs the version that came with the app, and sites refuse it. Maglev gets the new one by itself on Wi-Fi, or tap Update now."
        "SITE_RESTORE_PENDING" -> "Restart Maglev to restore the previous video reader. Then open the link again."
        "SITE_READER_FAILED" -> "The video reader couldn't start. In Android Settings, open Apps → Maglev → Storage. If Maglev is on an SD card, move the app to internal storage. Leave your download folder as it is. Then try again."
        "SITE_JS_ENGINE_FAILED" -> "The YouTube helper failed its check. If Maglev is on an SD card, move the app to internal storage and try again. Leave your download folder as it is."
        "SITE_BLOCKS_READER" -> "This site isn't letting Maglev read this page right now. Open it in Maglev's browser instead."
        "VIDEO_SITES_UNAVAILABLE" -> "Video sites aren't available in this build."
        "PLAYLIST_EMPTY" -> "It's empty, or every video in it is private or removed."
        "LAN_ADDRESS" -> "Maglev doesn't read media from addresses on your own network."
        else -> if (post) "Couldn't read this post. Try again." else "Something went wrong on the site's side. Try again."
    }
}

/**
 * What a read error offers: Maglev's browser, a new read, Close, the video support update, or Open (Download options for
 * the link, where the sign-in block is).
 */
enum class ErrorStep { BROWSER, RETRY, CLOSE, UPDATE, OPEN }

/**
 * The main and second action for each read error. Mirrors `videoSiteErrorAction` in utils/videoSites.ts: Try again
 * only where a second read can work, Maglev's browser where it can still save the video, Close where neither helps.
 * Any code not listed is a failed read.
 */
object VideoErrorSteps {
    fun of(code: String?): Pair<ErrorStep, ErrorStep?> = when (code) {
        // A sign-in code opens Download options, which reads again and shows the code's block (RATE_LIMITED has no way on).
        "SITE_NEEDS_LOGIN", "SITE_SIGN_IN_REFUSED", "SITE_BLOCKED_WITH_SIGN_IN", "SIGN_IN_PRIVATE", "SIGN_IN_MISSING",
        "SIGN_IN_FILE_UNREADABLE", "SIGN_IN_BROWSER_UNSUPPORTED", "SIGN_IN_UNAVAILABLE", "SITE_MAY_NEED_LOGIN" -> ErrorStep.OPEN to ErrorStep.CLOSE
        "SITE_RATE_LIMITED" -> ErrorStep.CLOSE to null
        "SITE_NOT_SUPPORTED", "SITE_NO_FORMAT", "SITE_STREAM_ONLY", "SITE_UNAVAILABLE", "SITE_NO_VIDEO", "PLAYLIST_EMPTY", "SITE_PHOTOS_REFUSED" ->
            ErrorStep.BROWSER to ErrorStep.CLOSE
        "SITE_PROTECTED", "SITE_UPCOMING", "SITE_SNAPCHAT_DOWN", "SITE_SNAPCHAT_STORY", "LAN_ADDRESS", "SITE_RESTORE_PENDING", "VIDEO_SITES_UNAVAILABLE" -> ErrorStep.CLOSE to null
        "STREAM_LIVE", "SITE_JS_ENGINE_FAILED", "SITE_BLOCKS_READER" -> ErrorStep.CLOSE to ErrorStep.BROWSER
        "VIDEO_SITES_OUTDATED" -> ErrorStep.UPDATE to ErrorStep.CLOSE
        "NETWORK", "SITE_READER_FAILED" -> ErrorStep.RETRY to ErrorStep.CLOSE
        else -> ErrorStep.RETRY to ErrorStep.BROWSER
    }

    /**
     * The one action a background job's notification and its Transfers line offer, as `VideoJob.action` names it.
     * Mirrors `videoJobAction` in utils/videoSites.ts. Every code has one: where the card would only close, a job that
     * may be out by now offers Try again, a post with nothing to save opens it in Maglev's browser, and the rest Show
     * (Transfers, where the line explains and can be dismissed). A full or lost download folder opens Storage settings.
     */
    fun jobAction(code: String?): String = when (code) {
        "SITE_UPCOMING" -> "try_again"
        "SITE_PROTECTED", "LAN_ADDRESS", "SITE_RESTORE_PENDING", "VIDEO_SITES_UNAVAILABLE", "SITE_RATE_LIMITED" -> "show"
        "PERMISSION", "DISK_FULL", "FILE_TOO_LARGE" -> "storage"
        else -> {
            val (main, second) = of(code)
            when (if (main != ErrorStep.CLOSE) main else second ?: ErrorStep.CLOSE) {
                ErrorStep.BROWSER -> "open_browser"
                ErrorStep.RETRY -> "try_again"
                ErrorStep.UPDATE -> "update"
                ErrorStep.OPEN -> "open"
                ErrorStep.CLOSE -> "show"
            }
        }
    }
}
