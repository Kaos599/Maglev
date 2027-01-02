package com.maglev.engine.service

import com.maglev.engine.R
import com.maglev.engine.quantity
import com.maglev.engine.text

/**
 * Every word the download notifications show, with no Android types so JVM tests can check them (the twin of
 * `QueueText` for the video queue). The model decides which line applies; this object only spells it.
 */
object DownloadNoticeText {
    /** U+00B7 with a space each side, the separator in every line. */
    const val SEP = " · "
    private const val ELLIPSIS = "…"

    /** Longest name shown in a row before it is cut in the middle. */
    const val NAME_MAX = 40

    val STOP_MAGLEV get() = text(R.string.maglev_notice_stop_maglev)
    /** While Android's access to all files is off. A tap opens Maglev, which asks for it. */
    val NEEDS_ACCESS get() = text(R.string.maglev_notice_needs_access)
    val OPEN get() = text(R.string.maglev_notice_open)
    val PAUSE_ALL get() = text(R.string.maglev_notice_pause_all)
    val RESUME_ALL get() = text(R.string.maglev_notice_resume_all)
    val STOP_BOOST get() = text(R.string.maglev_notice_stop_boost)
    val UNLOCK_TO_SEE_MORE get() = text(R.string.maglev_notice_unlock_to_see_more)
    val EACH_HAS_OWN get() = text(R.string.maglev_notice_each_has_own)

    /** The same text the app shows (`SpeedText`, twin of `formatSpeed`). */
    fun speed(bps: Long): String = SpeedText.format(bps)

    internal fun percent(pct: Int): String = text(R.string.maglev_notice_percent, pct)

    /** "12 min" style, without the word "left". Null when unknown. */
    fun eta(secs: Long): String? = when {
        secs < 0 -> null
        secs < 60 -> text(R.string.maglev_notice_eta_under_minute)
        secs < 3600 -> text(R.string.maglev_notice_eta_minutes, (secs + 59) / 60)
        secs < 86_400 -> {
            val h = secs / 3600
            val m = (secs % 3600) / 60
            if (m == 0L) text(R.string.maglev_notice_eta_hours, h)
            else text(R.string.maglev_notice_eta_hours_minutes, h, m)
        }
        else -> text(R.string.maglev_notice_eta_days_hours, secs / 86_400, (secs % 86_400) / 3600)
    }

    /** "about 4 min left"; "under 1 min left" is already approximate, so it takes no "about". Null when unknown. */
    fun etaAbout(secs: Long): String? {
        val e = eta(secs) ?: return null
        val id = if (secs < 60) R.string.maglev_notice_eta_left else R.string.maglev_notice_eta_about_left
        return text(id, e)
    }

    /**
     * A name longer than [NAME_MAX] is cut in the middle so the extension stays: the result is exactly [NAME_MAX]
     * characters. A surrogate pair is never split.
     */
    fun cutName(name: String, max: Int = NAME_MAX): String {
        if (name.length <= max) return name
        val keep = max - 1
        var head = (keep + 1) / 2
        var tail = keep - head
        if (head > 0 && Character.isHighSurrogate(name[head - 1])) head--
        if (tail > 0 && Character.isLowSurrogate(name[name.length - tail])) tail--
        return name.substring(0, head) + ELLIPSIS + name.substring(name.length - tail)
    }

    // region summary

    /** One download: the name is the title. */
    fun oneText(pct: Int, bps: Long, etaSecs: Long): String = listOfNotNull(
        if (pct >= 0) percent(pct) else null,
        speed(bps),
        eta(etaSecs)?.let { text(R.string.maglev_notice_eta_left, it) },
    ).joinToString(SEP)

    /** "3 on the way · 12.4 MB/s · about 4 min left". */
    fun severalTitle(count: Int, bps: Long, etaSecs: Long): String =
        listOfNotNull(everyOwnTitle(count), speed(bps), etaAbout(etaSecs)).joinToString(SEP)

    /** "2 on the way · 1 saved". */
    fun savedTitle(onWay: Int, saved: Int): String = everyOwnTitle(onWay) + SEP + savedCount(saved)

    private fun savedCount(count: Int): String = quantity(R.plurals.maglev_notice_saved_count, count, count)

    /** "9.1 MB/s · about 3 min left". */
    fun speedEtaText(bps: Long, etaSecs: Long): String =
        listOfNotNull(speed(bps), etaAbout(etaSecs)).joinToString(SEP)

    /** "1 on the way · 1 seeding · 1 reading", with any 0 part left out and a saved count last. */
    fun mixedTitle(onWay: Int, seeding: Int, reading: Int, saved: Int): String = listOfNotNull(
        if (onWay > 0) everyOwnTitle(onWay) else null,
        if (seeding > 0) quantity(R.plurals.maglev_notice_seeding_count, seeding, seeding) else null,
        if (reading > 0) quantity(R.plurals.maglev_notice_reading_count, reading, reading) else null,
        if (saved > 0) savedCount(saved) else null,
    ).joinToString(SEP)

    /** "2.1 MB/s down · 180 KB/s up"; empty when nothing moves. */
    fun mixedText(downBps: Long, upBps: Long): String = listOfNotNull(
        if (downBps > 0) text(R.string.maglev_notice_speed_down, speed(downBps)) else null,
        if (upBps > 0) text(R.string.maglev_notice_speed_up, speed(upBps)) else null,
    ).joinToString(SEP)

    fun everyOwnTitle(count: Int): String = quantity(R.plurals.maglev_notice_on_the_way, count, count)

    // endregion

    // region rows

    fun rowDownloading(name: String, pct: Int, bytesSoFar: Long): String =
        text(R.string.maglev_notice_row_downloading, cutName(name), if (pct >= 0) percent(pct) else CompletionPolicy.size(bytesSoFar))

    fun rowSeeding(name: String, upBps: Long): String = text(R.string.maglev_notice_row_seeding, cutName(name), speed(upBps))
    fun rowReading(host: String): String = text(R.string.maglev_notice_row_reading, cutName(host))
    fun rowQueued(name: String): String = text(R.string.maglev_notice_row_queued, cutName(name))
    fun rowChecking(name: String): String = text(R.string.maglev_notice_row_checking, cutName(name))
    fun rowLooking(name: String): String = text(R.string.maglev_notice_row_looking, cutName(name))
    fun moreRow(count: Int): String = quantity(R.plurals.maglev_notice_more_rows, count, count)

    // endregion

    // region states with no downloads on the way

    /**
     * Nothing runs and something waits on a rule. It wins over a pause by you: those downloads go on by themselves, which
     * is the news, and a download you paused by hand stays paused whatever this notification says.
     */
    private fun rulesOnly(s: TransferSummary) = s.busy == 0 && s.pausedByRules > 0

    private fun pausedForRule(reason: String?): String = text(when (reason) {
        "battery" -> R.string.maglev_notice_state_paused_battery
        "charging_only" -> R.string.maglev_notice_state_paused_charging
        "storage_unavailable" -> R.string.maglev_notice_state_paused_card
        "offline", "network_unvalidated" -> R.string.maglev_notice_state_paused_internet
        "wifi_only" -> R.string.maglev_notice_state_paused_wifi
        "vpn_required" -> R.string.maglev_notice_state_paused_vpn
        else -> R.string.maglev_notice_paused
    })

    /**
     * The title for every state the new lines above don't cover: seeding only, paused, waiting on a rule, the schedule,
     * checking, looking for info, waiting for a slot. The same words as before the summary was redone.
     */
    fun stateTitle(s: TransferSummary): String {
        if (s.downloading > 0) {
            val name = s.primaryName?.takeIf { it.isNotBlank() } ?: text(R.string.maglev_notice_download_fallback)
            if (s.downloading == 1) return name
            val more = s.downloading - 1
            return quantity(R.plurals.maglev_notice_primary_and_more, more, name, more)
        }
        return when {
            s.seeding > 0 -> quantity(R.plurals.maglev_notice_state_seeding_torrents, s.seeding, s.seeding)
            rulesOnly(s) && s.ruleReason == "seed_metered" -> text(R.string.maglev_notice_state_seeding_wifi)
            rulesOnly(s) && s.ruleReason == "storage_full" -> StorageGuard.PAUSED_TITLE
            rulesOnly(s) && s.ruleReason == StorageHealth.ACCESS_OFF -> NEEDS_ACCESS
            rulesOnly(s) -> pausedForRule(s.ruleReason)
            s.busy == 0 && s.pausedBySchedule > 0 -> text(R.string.maglev_notice_scheduled_pause)
            s.busy == 0 && s.pausedByUser > 0 -> quantity(R.plurals.maglev_notice_state_paused_count, s.pausedByUser, s.pausedByUser)
            else -> text(R.string.maglev_notice_brand)
        }
    }

    /** The line that asks for the access in a notice with this [title], or null when nothing is to be asked or the title does it. */
    fun accessLine(title: String, off: Boolean): String? = NEEDS_ACCESS.takeIf { off && title != it }

    /** "3 downloads will go on by themselves". */
    fun goOnByThemselves(count: Int): String =
        quantity(R.plurals.maglev_notice_auto_resume, count, count)

    /** Empty string means no content text. */
    fun stateText(s: TransferSummary): String = when {
        s.downloading == 1 -> oneText(s.downloadingPct, s.downBps, s.primaryEtaSecs)
        s.downloading > 1 -> quantity(R.plurals.maglev_notice_state_downloading, s.downloading, s.downloading, speed(s.downBps))
        s.seeding > 0 -> text(R.string.maglev_notice_state_upload_speed, speed(s.upBps))
        rulesOnly(s) && s.ruleReason == "storage_full" -> StorageGuard.PAUSED_TEXT
        rulesOnly(s) && s.ruleReason == "vpn_required" -> text(R.string.maglev_notice_state_turn_on_vpn)
        rulesOnly(s) -> goOnByThemselves(s.pausedByRules)
        s.busy == 0 && s.pausedBySchedule > 0 -> s.scheduleResumeAt?.let { text(R.string.maglev_notice_state_resumes_at, it) } ?: ""
        s.lookingForInfo -> text(R.string.maglev_notice_state_looking_for_torrent_info)
        s.checking > 0 -> CHILD_CHECKING
        s.queued > 0 -> CHILD_QUEUED
        // Resume all starts only what Pause all stopped, so it is offered (and named) only when Pause all stopped something.
        s.pausedByAll > 0 -> text(R.string.maglev_notice_state_continue_with_resume)
        else -> ""
    }

    // endregion

    // region followed items' own notices

    val PAUSE get() = text(R.string.maglev_notice_pause)
    val RESUME get() = text(R.string.maglev_notice_resume)
    val CANCEL get() = text(R.string.maglev_notice_cancel)
    val CHILD_QUEUED get() = text(R.string.maglev_notice_waiting_for_slot)
    val CHILD_CHECKING get() = text(R.string.maglev_notice_state_checking)
    val CHILD_LOOKING get() = text(R.string.maglev_notice_child_looking)
    val CHILD_FINISHING get() = text(R.string.maglev_notice_child_finishing)

    /** "Paused · 45%"; just "Paused" when the size is unknown. */
    fun childPaused(pct: Int): String =
        if (pct >= 0) text(R.string.maglev_notice_child_paused_progress, percent(pct)) else text(R.string.maglev_notice_paused)

    /** "Waiting for Wi-Fi · 45%": a rule holds it and it goes on by itself. */
    fun childWaitingRule(reason: String?, pct: Int): String {
        val id = when (reason) {
            "battery" -> R.string.maglev_notice_child_waiting_battery
            "charging_only" -> R.string.maglev_notice_child_waiting_charging
            "storage_full" -> R.string.maglev_notice_child_waiting_storage
            "storage_unavailable" -> R.string.maglev_notice_child_waiting_card
            StorageHealth.ACCESS_OFF -> R.string.maglev_notice_child_waiting_access
            "offline", "network_unvalidated" -> R.string.maglev_notice_child_waiting_internet
            "wifi_only", "seed_metered" -> R.string.maglev_notice_child_waiting_wifi
            "vpn_required" -> R.string.maglev_notice_child_waiting_vpn
            else -> return childPaused(pct)
        }
        val waiting = text(id)
        return if (pct >= 0) text(R.string.maglev_notice_child_waiting_progress, waiting, percent(pct)) else waiting
    }

    // endregion

    // region lock screen (public versions)

    /** "3 on the way · 12.4 MB/s": no names. */
    fun publicOnWay(count: Int, bps: Long): String = quantity(R.plurals.maglev_notice_public_on_the_way, count, count, speed(bps))

    /** A followed or child notification. */
    fun publicChild(pct: Int): String =
        if (pct >= 0) quantity(R.plurals.maglev_notice_public_download_progress, 1, 1, percent(pct))
        else quantity(R.plurals.maglev_notice_public_download_count, 1, 1)

    // endregion

    // region batch done

    /** The sound line. [stopped] and [paused] are the batch's items that didn't make it. */
    fun batchTitle(saved: List<String>, stopped: Int, paused: Int): String = when {
        stopped == 0 && paused == 0 && saved.size == 1 -> saved[0]
        stopped == 0 && paused == 0 -> quantity(R.plurals.maglev_notice_all_saved, saved.size, saved.size)
        else -> listOfNotNull(
            savedCount(saved.size),
            if (stopped > 0) quantity(R.plurals.maglev_notice_stopped_count, stopped, stopped) else null,
            if (paused > 0) quantity(R.plurals.maglev_notice_paused_count, paused, paused) else null,
        ).joinToString(SEP)
    }

    /** "a.mkv, b.mkv". The text adds one more name, so each language sets its own comma. */
    fun nameList(names: List<String>): String =
        names.reduceOrNull { list, name -> text(R.string.maglev_notice_next_name, list, name) }.orEmpty()

    /** "Saved · 1.4 GB" for one file, else the names, comma-separated. */
    fun batchText(saved: List<String>, sizeBytes: Long, single: Boolean): String = when {
        !single -> nameList(saved)
        sizeBytes > 0 -> text(R.string.maglev_notice_saved_size, CompletionPolicy.size(sizeBytes))
        else -> text(R.string.maglev_notice_saved)
    }

    /** The notice for a finished file that could not be moved into the person's folder. Same words as the row. */
    val COPY_FAILED get() = text(R.string.maglev_notice_copy_failed)
    val STORAGE_SETTINGS get() = text(R.string.maglev_notice_storage_settings)
    /** The copy failed because the file is over 4 GB and the card's format (FAT32) can't hold it. Same words as the app's row. */
    val COPY_TOO_BIG get() = text(R.string.maglev_notice_copy_too_big)
    /** The copy failed because the SD card is full. It is tried again. Same words as the app's row. */
    val COPY_CARD_FULL get() = text(R.string.maglev_notice_copy_card_full)

    /** Names in the expanded view: up to 5. */
    const val BATCH_LINES = 5

    fun batchPublic(savedCount: Int, allSaved: Boolean): String = when {
        savedCount != 1 && allSaved -> quantity(R.plurals.maglev_notice_all_saved, savedCount, savedCount)
        else -> quantity(R.plurals.maglev_notice_files_saved, savedCount, savedCount)
    }

    // endregion
}
