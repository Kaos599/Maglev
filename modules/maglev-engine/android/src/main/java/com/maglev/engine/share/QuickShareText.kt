package com.maglev.engine.share

import com.maglev.engine.R
import com.maglev.engine.quantity
import com.maglev.engine.text
import com.maglev.engine.textLocale

/** Card copy. Mirrors `quickShareCopy` in constants/copy.ts; scripts/test-quick-share.js keeps the two equal. */
object QuickShareText {
    val GETTING_DETAILS get() = text(R.string.maglev_quick_getting_details)
    val MAGNET_NAME get() = text(R.string.maglev_quick_magnet_name)
    val TORRENT_NAME get() = text(R.string.maglev_quick_torrent_name)
    val LOCAL_TORRENT get() = text(R.string.maglev_quick_local_torrent)
    val ADDING get() = text(R.string.maglev_quick_adding)
    val SIZE_UNKNOWN get() = text(R.string.maglev_quick_size_unknown)
    val DOWNLOAD get() = text(R.string.maglev_quick_download)
    val DOWNLOAD_ANYWAY get() = text(R.string.maglev_quick_download_anyway)
    val OPEN_IN_MAGLEV get() = text(R.string.maglev_quick_open_in_maglev)
    val FREE_UP_SPACE get() = text(R.string.maglev_quick_free_up_space)
    val FIND_VIDEOS get() = text(R.string.maglev_quick_find_videos)
    val CLOSE get() = text(R.string.maglev_quick_close)
    val WEB_PAGE get() = text(R.string.maglev_quick_web_page)
    val CHECKING get() = text(R.string.maglev_quick_checking)
    val SERVER_BUSY get() = text(R.string.maglev_quick_server_busy)
    val COULD_NOT_CHECK get() = text(R.string.maglev_quick_could_not_check)
    val TRY_AGAIN get() = text(R.string.maglev_quick_try_again)
    val PASTE_ANOTHER get() = text(R.string.maglev_quick_paste_another)
    val LINK_EXPIRED get() = text(R.string.maglev_quick_link_expired)
    val LINK_EXPIRED_BODY get() = text(R.string.maglev_quick_link_expired_body)

    /** The card's title over a share link's own words (`SHARE_*`, http_dl/share_link.rs), short enough for one line. */
    fun shareTitle(code: String): String = when (code) {
        "SHARE_PRIVATE" -> text(R.string.maglev_quick_share_private)
        "SHARE_QUOTA" -> text(R.string.maglev_quick_share_quota)
        "SHARE_NOT_A_FILE" -> text(R.string.maglev_quick_share_not_a_file)
        "SHARE_FOLDER" -> text(R.string.maglev_quick_share_folder)
        "SHARE_GONE" -> text(R.string.maglev_quick_share_gone)
        else -> text(R.string.maglev_quick_share_gone)
    }

    /**
     * What a `SHARE_*` card says under its title. The engine writes English only and names the kind of file, so English
     * keeps its words. Another language gets the text for the code, as `engineText` does in the app.
     */
    fun shareBody(code: String, message: String?): String {
        val own = if (textLocale().language == "en") null else when (code) {
            "SHARE_PRIVATE" -> R.string.maglev_quick_share_private_body
            "SHARE_QUOTA" -> R.string.maglev_quick_share_quota_body
            "SHARE_NOT_A_FILE" -> R.string.maglev_quick_share_not_a_file_body
            "SHARE_FOLDER" -> R.string.maglev_quick_share_folder_body
            "SHARE_GONE" -> R.string.maglev_quick_share_gone_body
            "SHARE_CHANGED" -> R.string.maglev_quick_share_changed_body
            else -> null
        }
        return own?.let { text(it) } ?: message?.ifEmpty { null } ?: COULD_NOT_CHECK
    }
    val ALREADY_IN get() = text(R.string.maglev_quick_already_in)
    val NO_LINK get() = text(R.string.maglev_quick_no_link)
    val COPY_DETAILS get() = text(R.string.maglev_quick_copy_details)
    val DETAILS_COPIED get() = text(R.string.maglev_quick_details_copied)
    val ADD_TO_QUEUE get() = text(R.string.maglev_quick_add_to_queue)
    val ADDED_TO_QUEUE get() = text(R.string.maglev_quick_added_to_queue)
    val ADDING_TO_QUEUE get() = text(R.string.maglev_quick_adding_to_queue)
    val ADDED get() = text(R.string.maglev_quick_added)
    val REPAIR get() = text(R.string.maglev_quick_repair)
    val REPAIR_NOTE get() = text(R.string.maglev_quick_repair_note)
    val REPAIRED get() = text(R.string.maglev_quick_repaired)
    val ADDED_SERVICE_LATER get() = text(R.string.maglev_quick_added_service_later)
    val COULD_NOT_ADD get() = text(R.string.maglev_quick_could_not_add)
    /** The queue that waits for the access to all files has no room left ([AccessHold.MAX]). */
    val HELD_FULL get() = text(R.string.maglev_quick_held_full, AccessHold.MAX)
    val ENGINE_FAILED get() = text(R.string.maglev_quick_engine_failed)

    /** A file over 4 GB for a folder on a FAT32 SD card. Same words as the engine's FILE_TOO_LARGE and the app's sheets (CARD_TOO_BIG_TEXT in utils/downloadCopy.ts). */
    val TOO_BIG_FOR_CARD get() = text(R.string.maglev_quick_too_big_for_card)

    /** The low-space line: the space to free, as formatted by the card. Mirrors `quickShareCopy.notEnoughSpace`. */
    fun notEnoughSpace(shortfall: String, othersPending: Boolean) =
        if (othersPending) text(R.string.maglev_quick_not_enough_space_pending, shortfall)
        else text(R.string.maglev_quick_not_enough_space, shortfall)

    /** A magnet sent to the default debrid service; it reaches the service a few seconds later. Mirrors `quickShareCopy.sendingTo`. */
    fun sendingTo(service: String) = text(R.string.maglev_quick_sending_to, service)

    /** Some files of a share were skipped. [total] is how many the user shared. Mirrors `quickShareCopy.someKept`. */
    fun someKept(kept: Int, total: Int) = quantity(R.plurals.maglev_quick_some_kept, total, total, kept)

    // The Quick card for a video link. Mirrors `quickShareCopy.video`.
    val EXPERIMENTAL get() = text(R.string.maglev_quick_experimental)
    val READING_SONG get() = text(R.string.maglev_quick_reading_song)
    val READING_VIDEO get() = text(R.string.maglev_quick_reading_video)
    val LOOKING_FOR_VIDEO get() = text(R.string.maglev_quick_looking_for_video)
    /** Before the read of a post or an unknown page, which can hold photos, a video or sound. */
    val READING_MEDIA get() = text(R.string.maglev_quick_reading_media)
    val LOOKING_FOR_MEDIA get() = text(R.string.maglev_quick_looking_for_media)
    val READING_PLAYLIST get() = text(R.string.maglev_quick_reading_playlist)
    val STILL_READING get() = text(R.string.maglev_quick_still_reading)
    val DOWNLOAD_AFTER_READ get() = text(R.string.maglev_quick_download_after_read)
    val GETTING_READY get() = text(R.string.maglev_quick_getting_ready)
    val MORE_OPTIONS get() = text(R.string.maglev_quick_more_options)
    val PICK_QUALITY get() = text(R.string.maglev_quick_pick_quality)
    val READ_THIS_VIDEO get() = text(R.string.maglev_quick_read_this_video)
    val PAGE_LINK_TITLE get() = text(R.string.maglev_quick_page_link_title)
    val LOOK_FOR_MEDIA get() = text(R.string.maglev_quick_look_for_media)
    val PAGE_MEDIA_TITLE get() = text(R.string.maglev_quick_page_media_title)
    val PART_OF_PLAYLIST get() = text(R.string.maglev_quick_part_of_playlist)
    val GET_PLAYLIST get() = text(R.string.maglev_quick_get_playlist)
    val CHOOSE_VIDEOS get() = text(R.string.maglev_quick_choose_videos)
    val CHOOSE_SONGS get() = text(R.string.maglev_quick_choose_songs)
    val OPEN_IN_BROWSER get() = text(R.string.maglev_quick_open_in_browser)
    val COMPACT_SIGN_IN get() = text(R.string.maglev_quick_compact_sign_in)
    val MAY_NEED_ACCOUNT_BODY get() = text(R.string.maglev_quick_may_need_account_body)

    /** Only a complete existing action set can use the compact presentation. */
    fun compactAccountActions(code: String?, main: String, other: String?, browser: Boolean): Boolean =
        code == "SITE_MAY_NEED_LOGIN" && browser &&
            ((main == "SIGN_IN" && other == "TRY_ACCOUNT") || (main == "TRY_ACCOUNT" && other == "SIGN_IN"))
    val UPDATE_NOW get() = text(R.string.maglev_quick_update_now)
    val ADDING_TO_MAGLEV get() = text(R.string.maglev_quick_adding_to_maglev)
    val SLOW_TITLE get() = text(R.string.maglev_quick_slow_title)
    val SLOW_BODY get() = text(R.string.maglev_quick_slow_body)
    val PLAYLIST_TITLE get() = text(R.string.maglev_quick_playlist_title)
    val PLAYLIST_BODY get() = text(R.string.maglev_quick_playlist_body)
    val TOO_LONG_BODY get() = text(R.string.maglev_quick_too_long_body)
    val NO_SPACE_TITLE get() = text(R.string.maglev_quick_no_space_title)
    val ALREADY_BODY get() = text(R.string.maglev_quick_already_body)
    val SHOW get() = text(R.string.maglev_quick_show)
    // Download right away: the bar, and the lines a card shows when the share opened it anyway. Mirrors
    // `quickShareCopy.bar` and `quickShareCopy.video` in constants/copy.ts.
    val BAR_STARTS_LATER get() = text(R.string.maglev_quick_bar_starts_later)
    val BAR_ALREADY get() = text(R.string.maglev_quick_bar_already)
    val BAR_CANCELLED get() = text(R.string.maglev_quick_bar_cancelled)
    val BAR_UNDO_PENDING get() = text(R.string.maglev_quick_bar_undo_pending)
    val BAR_UNDO_FAILED get() = text(R.string.maglev_quick_bar_undo_failed)
    val UNDO get() = text(R.string.maglev_quick_undo)
    val ASK_HINT get() = text(R.string.maglev_quick_ask_hint)
    val CHANGE get() = text(R.string.maglev_quick_change)
    val NEEDS_NOTIFICATIONS get() = text(R.string.maglev_quick_needs_notifications)
    /** The bar's muted line before anything is read: the site and what will be saved, never a claim about the video. */
    fun barLine(site: String, what: String) = text(R.string.maglev_quick_bar_line, site, what)
    val STORAGE_TITLE get() = text(R.string.maglev_quick_storage_title)
    val STORAGE_BODY get() = text(R.string.maglev_quick_storage_body)
    val ACCESS_TITLE get() = text(R.string.maglev_quick_access_title)
    val ACCESS_BODY get() = text(R.string.maglev_quick_access_body)
    /** Its own text: a card about a permission stays in one language down to its last button. */
    val ACCESS_TRY_AGAIN get() = text(R.string.maglev_quick_access_try_again)
    val OPEN_STORAGE get() = text(R.string.maglev_quick_open_storage)

    // Sign-in for video sites. Mirrors `signInCopy` in constants/copy.ts (the card's words).
    val NEEDS_TITLE_SHORT get() = text(R.string.maglev_quick_needs_title_short)
    val SIGN_IN_CAPTION get() = text(R.string.maglev_quick_sign_in_caption)
    val TRY_WITH_ACCOUNT get() = text(R.string.maglev_quick_try_with_account)
    val ANOTHER_ACCOUNT get() = text(R.string.maglev_quick_another_account)
    val OTHER_WAYS get() = text(R.string.maglev_quick_other_ways)
    val OPEN_COOKIES_FILE get() = text(R.string.maglev_quick_open_cookies_file)
    val OPEN_SETTINGS get() = text(R.string.maglev_quick_open_settings)
    val OPEN get() = text(R.string.maglev_quick_open)
    /** Under the account switch: what turning it on means from now on. */
    val ACCOUNT_NOTE get() = text(R.string.maglev_quick_account_note)
    val YT_RISK get() = text(R.string.maglev_quick_yt_risk)
    val PRIVATE_SIGN_IN_TITLE get() = text(R.string.maglev_quick_private_sign_in_title)
    val PRIVATE_SIGN_IN_BODY get() = text(R.string.maglev_quick_private_sign_in_body)
    fun signInTo(site: String) = text(R.string.maglev_quick_sign_in_to, site)
    fun signedInTo(site: String) = text(R.string.maglev_quick_signed_in_to, site)
    fun useMyAccount(site: String) =
        if (site == "youtube.com") text(R.string.maglev_quick_use_my_youtube_account)
        else text(R.string.maglev_quick_use_my_account, site)

    /** The quality line before the read: the setting, never a claim about the video. */
    fun upTo(quality: String) = text(R.string.maglev_quick_up_to, quality)
    fun videosAndPhotos(quality: String) = text(R.string.maglev_quick_videos_and_photos, quality)

    /** The Video | Audio switch. */
    val SWITCH_LABEL get() = text(R.string.maglev_quick_switch_label)
    val VIDEO get() = text(R.string.maglev_quick_video)
    /** The left half of the switch while a post or an unknown page is read. */
    val MEDIA get() = text(R.string.maglev_quick_media)
    val AUDIO get() = text(R.string.maglev_quick_audio)
    val PHOTO get() = text(R.string.maglev_quick_photo)
    /** On Photo: a single photo with its size, or a count for the selected items. As `photoCopy` in constants/copy.ts. */
    fun youllGetPhoto(width: Int?, height: Int?) =
        if (width != null && height != null) text(R.string.maglev_quick_youll_get_photo_with_size, width, height)
        else text(R.string.maglev_quick_youll_get_photo)
    val SELECT_ALL get() = text(R.string.maglev_quick_select_all)
    val CLEAR_ALL get() = text(R.string.maglev_quick_clear_all)
    /** The button beside Select all: what it changes the pictures to. */
    val SHOW_ALBUM get() = text(R.string.maglev_quick_show_album)
    val SHOW_ONE_BY_ONE get() = text(R.string.maglev_quick_show_one_by_one)
    /** The one button under a picture on the whole screen. */
    val DONT_SAVE_THIS get() = text(R.string.maglev_quick_dont_save_this)
    val PICK_THIS get() = text(R.string.maglev_quick_pick_this)
    val NO_PREVIEW get() = text(R.string.maglev_quick_no_preview)
    val UNKNOWN_VIDEO get() = text(R.string.maglev_quick_unknown_video)
    fun picked(n: Int, total: Int) = text(R.string.maglev_quick_picked, n, total)
    val ENLARGE get() = text(R.string.maglev_quick_enlarge)
    /** What a screen reader says for a picture: "Photo 2 of 4, picked". */
    fun pictureState(name: String, picked: Boolean) =
        if (picked) text(R.string.maglev_quick_picture_picked, name)
        else text(R.string.maglev_quick_picture_not_picked, name)
    /** On the picture itself: its place among everything in the post. */
    fun place(n: Int, total: Int) = text(R.string.maglev_quick_place, n, total)
    fun showItem(name: String) = text(R.string.maglev_quick_show_item, name)
    fun tileName(photo: Boolean, index: Int, total: Int) =
        if (photo) text(R.string.maglev_quick_photo_tile_name, index, total)
        else text(R.string.maglev_quick_video_tile_name, index, total)
    val PHOTOS_ONE_BY_ONE get() = text(R.string.maglev_quick_photos_one_by_one)
    /** All, for a post of photos and videos: every item, photos as photos and videos as video. As `photoCopy` in constants/copy.ts. */
    val ALL get() = text(R.string.maglev_quick_all)
    fun allOneByOne(quality: String) =
        if (quality == "best") text(R.string.maglev_quick_all_one_by_one_best)
        else text(R.string.maglev_quick_all_one_by_one, quality)

    /** The quality line before the read, in Audio: the format, never a claim about the video. */
    val M4A_AUDIO get() = text(R.string.maglev_quick_m4a_audio)
    val MP3_AUDIO get() = text(R.string.maglev_quick_mp3_audio)

    /** The Audio format setting as the line before the read says it: what will be saved, not a claim about the video. */
    fun audioBeforeRead(format: String) = when (format) {
        "best" -> text(R.string.maglev_quick_audio_before_read_best)
        "original" -> text(R.string.maglev_quick_audio_before_read_original)
        "opus" -> text(R.string.maglev_quick_audio_before_read_opus)
        "mp3" -> MP3_AUDIO
        else -> M4A_AUDIO
    }
    val NO_SAVEABLE_VIDEO get() = text(R.string.maglev_quick_no_saveable_video)
    val NO_AUDIO get() = text(R.string.maglev_quick_no_audio)
    /** Video or Audio was tapped while the link was read, and it turned out to be photos. */
    val ONLY_PHOTOS get() = text(R.string.maglev_quick_only_photos)
    val PHOTO_HAS_NO_SOUND get() = text(R.string.maglev_quick_photo_has_no_sound)
    val TALLEST get() = text(R.string.maglev_quick_tallest)
    /** The picked height has no decoder on this phone (every other height is the same, or it was picked by hand). */
    val WONT_PLAY get() = text(R.string.maglev_quick_wont_play)
    /** The Video quality setting reaches a taller height, but this phone can't play it, so a shorter one is picked. */
    val TALLER_WONT_PLAY get() = text(R.string.maglev_quick_taller_wont_play)

    /** For joined tracks [size] already includes the selected audio. Preserve the estimate marker. */
    fun youllGet(what: String, size: String?, joined: Boolean = false): String = when {
        joined && size != null -> text(R.string.maglev_quick_youll_get_joined, what, size)
        joined -> text(R.string.maglev_quick_youll_get_joined_size_unknown, what)
        size != null -> text(R.string.maglev_quick_youll_get, what, size)
        else -> text(R.string.maglev_quick_youll_get_size_unknown, what)
    }
    /** [line] is the Audio plan's own line ("Opus audio, 160 kbps · ~4.1 MB"): the kind, the bitrate and the size in one. */
    fun youllGetLine(line: String) = text(R.string.maglev_quick_youll_get_line, line)
    fun postVideos(n: Int) = quantity(R.plurals.maglev_quick_post_videos, n, n)
    fun playlistMeta(n: Int, music: Boolean = false) =
        quantity(if (music) R.plurals.maglev_quick_playlist_songs else R.plurals.maglev_quick_playlist_videos, n, n)
    fun firstOf(shown: Int, total: Int) = text(R.string.maglev_quick_first_of, shown, total)
    fun unavailableLine(n: Int, songs: Boolean = false): String =
        quantity(if (songs) R.plurals.maglev_quick_unavailable_songs else R.plurals.maglev_quick_unavailable_videos, n, n)
    /** List entries the site gave no address for. The same words as Choose videos (`noLink` in constants/copy.ts). */
    fun noLinkLine(n: Int, songs: Boolean = false): String =
        quantity(if (songs) R.plurals.maglev_quick_no_link_songs else R.plurals.maglev_quick_no_link_videos, n, n)
    fun tooLong(host: String) = text(R.string.maglev_quick_too_long, host)
    fun freeUp(size: String) = text(R.string.maglev_quick_free_up, size)

    /**
     * Error titles (banner style) per read error code. An unknown code is "Couldn't read this video". [source] only
     * matters for a missing sign-in: the cookies file has nothing for the site, or the browser isn't signed in.
     */
    fun errorTitle(code: String?, source: String? = null, post: Boolean = false, song: Boolean = false, page: Boolean = false): String = when (code) {
        "SITE_NOT_SUPPORTED" -> text(R.string.maglev_quick_error_title_site_not_supported)
        "SITE_STREAM_ONLY" -> text(R.string.maglev_quick_error_title_site_stream_only)
        "SITE_NO_FORMAT" -> text(R.string.maglev_quick_error_title_site_no_format)
        "SITE_PROTECTED" -> text(R.string.maglev_quick_error_title_site_protected)
        "SITE_UNAVAILABLE" ->
            if (post) text(R.string.maglev_quick_error_title_site_unavailable_post)
            else text(R.string.maglev_quick_error_title_site_unavailable_video)
        "SITE_NEEDS_LOGIN" -> NEEDS_TITLE_SHORT
        "SITE_SIGN_IN_REFUSED" ->
            if (post) text(R.string.maglev_quick_error_title_site_sign_in_refused_post)
            else text(R.string.maglev_quick_error_title_site_sign_in_refused_video)
        "SITE_MAY_NEED_LOGIN" -> text(R.string.maglev_quick_error_title_site_may_need_login)
        "SITE_BLOCKED_WITH_SIGN_IN" -> text(R.string.maglev_quick_error_title_site_blocked_with_sign_in)
        "SITE_RATE_LIMITED" -> text(R.string.maglev_quick_error_title_site_rate_limited)
        "SIGN_IN_PRIVATE" -> PRIVATE_SIGN_IN_TITLE
        "SIGN_IN_BROWSER_UNSUPPORTED" -> text(R.string.maglev_quick_error_title_sign_in_browser_unsupported)
        "SIGN_IN_MISSING" ->
            if (source == "file") text(R.string.maglev_quick_error_title_sign_in_missing_file)
            else NEEDS_TITLE_SHORT
        "SIGN_IN_FILE_UNREADABLE" -> text(R.string.maglev_quick_error_title_sign_in_file_unreadable)
        "SIGN_IN_UNAVAILABLE" -> text(R.string.maglev_quick_error_title_sign_in_unavailable)
        "SITE_NO_VIDEO" ->
            if (post) text(R.string.maglev_quick_error_title_failed_post)
            else text(R.string.maglev_quick_error_title_site_no_video)
        "SITE_SNAPCHAT_DOWN" -> text(R.string.maglev_quick_error_title_site_snapchat_down)
        "SITE_SNAPCHAT_STORY" -> text(R.string.maglev_quick_error_title_site_snapchat_story)
        "STREAM_LIVE" -> text(R.string.maglev_quick_error_title_stream_live)
        "SITE_UPCOMING" -> text(R.string.maglev_quick_error_title_site_upcoming)
        "NETWORK" -> text(R.string.maglev_quick_error_title_network)
        "READ_TIMEOUT" -> text(R.string.maglev_quick_error_title_read_timeout)
        "VIDEO_SITES_OUTDATED" -> text(R.string.maglev_quick_error_title_video_sites_outdated)
        "SITE_RESTORE_PENDING" -> text(R.string.maglev_quick_error_title_site_restore_pending)
        "SITE_READER_FAILED" -> text(R.string.maglev_quick_error_title_site_reader_failed)
        "SITE_JS_ENGINE_FAILED" -> text(R.string.maglev_quick_error_title_site_js_engine_failed)
        "SITE_BLOCKS_READER" -> text(R.string.maglev_quick_error_title_site_blocks_reader)
        "VIDEO_SITES_UNAVAILABLE" -> text(R.string.maglev_quick_error_title_video_sites_unavailable)
        "PLAYLIST_EMPTY" -> text(R.string.maglev_quick_error_title_playlist_empty)
        "LAN_ADDRESS" -> text(R.string.maglev_quick_error_title_lan_address)
        // A photo post is not a video: the general title names the post instead. As `videoReadErrorTitle` in constants/copy.ts.
        else -> when {
            page -> text(R.string.maglev_quick_error_title_failed_page)
            song -> text(R.string.maglev_quick_error_title_failed_song)
            post -> text(R.string.maglev_quick_error_title_failed_post)
            else -> text(R.string.maglev_quick_error_title_failed_video)
        }
    }

    /**
     * The error's body. An unknown code gets the failed read's. [site] is the site that asked for an account
     * (`details.site`) and [source] where the account would have come from (`details.source`); neither is ever yt-dlp's text.
     */
    fun errorBody(code: String?, site: String? = null, source: String? = null, post: Boolean = false): String = when (code) {
        // [post] is a link to a post site (`VideoHosts.isPostLink`): its words say "post", as `videoSiteErrorMessage` does.
        "SITE_NOT_SUPPORTED" -> text(R.string.maglev_quick_error_body_site_not_supported)
        "SITE_MAY_NEED_LOGIN" ->
            if (site.isNullOrEmpty()) text(R.string.maglev_quick_error_body_may_need_login_unknown_site)
            else text(R.string.maglev_quick_error_body_may_need_login, site)
        "SITE_PHOTOS_REFUSED" -> text(R.string.maglev_quick_error_body_site_photos_refused)
        "SITE_STREAM_ONLY" -> text(R.string.maglev_quick_error_body_site_stream_only)
        "SITE_NO_FORMAT" -> text(R.string.maglev_quick_error_body_site_no_format)
        "SITE_PROTECTED" -> text(R.string.maglev_quick_error_body_site_protected)
        "SITE_UNAVAILABLE" -> text(R.string.maglev_quick_error_body_site_unavailable)
        "SITE_NEEDS_LOGIN" -> needsLoginBody(site, post)
        "SITE_SIGN_IN_REFUSED" ->
            when {
                post && site != null -> text(R.string.maglev_quick_error_body_sign_in_refused_post_named_site, site)
                post -> text(R.string.maglev_quick_error_body_sign_in_refused_post)
                site != null -> text(R.string.maglev_quick_error_body_sign_in_refused_video_named_site, site)
                else -> text(R.string.maglev_quick_error_body_sign_in_refused_video)
            }
        "SITE_BLOCKED_WITH_SIGN_IN" -> text(R.string.maglev_quick_error_body_site_blocked_with_sign_in)
        "SITE_RATE_LIMITED" -> {
            val s = site?.trim()?.ifEmpty { null }
            if (s != null && s != "youtube.com") text(R.string.maglev_quick_error_body_site_rate_limited, s)
            else text(R.string.maglev_quick_error_body_youtube_rate_limited)
        }
        "SIGN_IN_PRIVATE" -> text(R.string.maglev_quick_error_body_sign_in_private)
        "SIGN_IN_BROWSER_UNSUPPORTED" -> text(R.string.maglev_quick_error_body_sign_in_browser_unsupported)
        "SIGN_IN_MISSING" ->
            when {
                source != "file" -> needsLoginBody(site, post)
                site == null -> text(R.string.maglev_quick_error_body_sign_in_missing_file_unknown_site)
                else -> text(R.string.maglev_quick_error_body_sign_in_missing_file, site)
            }
        "SIGN_IN_FILE_UNREADABLE" -> text(R.string.maglev_quick_error_body_sign_in_file_unreadable)
        "SIGN_IN_UNAVAILABLE" -> text(R.string.maglev_quick_error_body_sign_in_unavailable)
        "SITE_NO_VIDEO" ->
            if (post) text(R.string.maglev_quick_error_body_site_no_video_post)
            else text(R.string.maglev_quick_error_body_site_no_video)
        "SITE_SNAPCHAT_DOWN" -> text(R.string.maglev_quick_error_body_site_snapchat_down)
        "SITE_SNAPCHAT_STORY" -> text(R.string.maglev_quick_error_body_site_snapchat_story)
        "STREAM_LIVE" -> text(R.string.maglev_quick_error_body_stream_live)
        "SITE_UPCOMING" -> text(R.string.maglev_quick_error_body_site_upcoming)
        "READ_TIMEOUT" -> text(R.string.maglev_quick_error_body_read_timeout)
        "NETWORK" -> text(R.string.maglev_quick_error_body_network)
        "VIDEO_SITES_OUTDATED" -> text(R.string.maglev_quick_error_body_video_sites_outdated)
        "SITE_RESTORE_PENDING" -> text(R.string.maglev_quick_error_body_site_restore_pending)
        "SITE_READER_FAILED" -> text(R.string.maglev_quick_error_body_site_reader_failed)
        "SITE_JS_ENGINE_FAILED" -> text(R.string.maglev_quick_error_body_site_js_engine_failed)
        "SITE_BLOCKS_READER" -> text(R.string.maglev_quick_error_body_site_blocks_reader)
        "VIDEO_SITES_UNAVAILABLE" -> text(R.string.maglev_quick_error_body_video_sites_unavailable)
        "PLAYLIST_EMPTY" -> text(R.string.maglev_quick_error_body_playlist_empty)
        "LAN_ADDRESS" -> text(R.string.maglev_quick_error_body_lan_address)
        else ->
            if (post) text(R.string.maglev_quick_error_body_failed_post)
            else text(R.string.maglev_quick_error_body_failed_video)
    }

    private fun needsLoginBody(site: String?, post: Boolean): String = when {
        post && !site.isNullOrEmpty() -> text(R.string.maglev_quick_error_body_needs_login_post, site)
        post -> text(R.string.maglev_quick_error_body_needs_login_post_unknown_site)
        !site.isNullOrEmpty() -> text(R.string.maglev_quick_error_body_needs_login_video, site)
        else -> text(R.string.maglev_quick_error_body_needs_login_video_unknown_site)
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
