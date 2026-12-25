package com.maglev.engine.browser.filters

/**
 * What a downloaded text means next to the copy in use, from its rule counts alone. FilterStore's checks ask this after
 * the text passed its shape checks, so the numbers can be tested without a phone.
 */
internal object ListChange {
    /** A list may add or remove at most this share of its rules in one update (more as its copy ages). */
    const val CAP = 0.05
    /** The cap grows by this much for every day the copy in use is old. */
    const val AGE_CAP_PER_DAY = 0.01
    /** Fast-tier hotfix lists may add or remove at least this many rules even when that exceeds [CAP]. */
    const val QUICK_FIX_MIN_DELTA = 40

    /** A held change is taken once the list's own host has served such a change for this long without a break. */
    const val GRACE_MS = 3 * 24 * 60 * 60 * 1000L

    enum class Verdict {
        /** Small enough a change: the text is used. */
        FITS,
        /** A bigger change than the copy's age explains: held back. */
        OVER_CAP,
        /** A fast-tier list that lost half its rules or more, a quarter against the APK's copy: held back like a change over the cap. */
        SHRUNK,
        /** Any other list under half the copy in use: refused. */
        REFUSED,
    }

    /** The copy in use. [fromApk]: it came with the APK, so it is as old as the build. */
    class Copy(val rules: Int, val fromApk: Boolean, val ageDays: Long)

    /**
     * Whether a fast-tier list is about the APK's copy again, after a short one was taken: [added] and [removed] compare
     * it with that copy. The APK's age gives no allowance here, or on an old install any text would pass.
     */
    fun wholeAgain(rules: Int, added: Int, removed: Int, apkRules: Int): Boolean =
        judge(fast = true, rules = rules, added = added, removed = removed, old = Copy(apkRules, fromApk = false, ageDays = 0)) == Verdict.FITS

    /**
     * The most a fallback copy's text can lag behind the list's own host: it is read at the commit the repository had a
     * day ago, and that commit is looked up once a day.
     */
    const val FALLBACK_AGE_MS = 2 * 24 * 60 * 60 * 1000L

    /** Whether a fallback copy can't be older than the copy in use, by the time that one went live ([updatedAt]). */
    fun fallbackFits(now: Long, updatedAt: Long?): Boolean = updatedAt == null || updatedAt > now || now - updatedAt >= FALLBACK_AGE_MS

    /**
     * The longest time between two answers that still counts as served without a break. The lists are asked for once a
     * day, so one missed day is no break.
     */
    const val MAX_GAP_MS = 2 * 24 * 60 * 60 * 1000L

    /** A change being held: what is wrong with it, since when the host has served one like it, and when it last did. */
    class Hold(val verdict: Verdict, val since: Long, val seen: Long)

    /**
     * The hold after the host served a change of this [verdict] again. Another kind of change starts its own wait, and so
     * does a gap over [MAX_GAP_MS], or a start in the future (the phone's clock was ahead), which would never be over.
     */
    fun hold(before: Hold?, verdict: Verdict, now: Long): Hold =
        if (before != null && before.verdict == verdict && before.since <= now && now - before.seen in 0..MAX_GAP_MS) {
            Hold(verdict, before.since, now)
        } else {
            Hold(verdict, now, now)
        }

    fun waitedOut(hold: Hold, now: Long): Boolean = now - hold.since >= GRACE_MS

    fun cap(ageDays: Long): Double = CAP + AGE_CAP_PER_DAY * ageDays

    /** [added] and [removed] compare the new text's [rules] with the copy in use. [fast]: see [FilterList.fastRefresh]. */
    fun judge(fast: Boolean, rules: Int, added: Int, removed: Int, old: Copy?): Verdict {
        if (old == null) return Verdict.FITS
        // One short answer must not take most of the quick fixes away, the copy from the APK included. Its makers may
        // still empty the list one day (its fixes move into their main list), so it is held, not refused for good.
        if (fast && rules * 2 <= old.rules) return Verdict.SHRUNK
        // The APK's copy has no cap below, so a first update could lose nearly half and pass. On an older build the whole
        // list may no longer be close to that copy ([wholeAgain]), and would then be kept out for three days itself.
        if (fast && old.fromApk && rules * 4 < old.rules * 3) return Verdict.SHRUNK
        if (!fast && rules * 2 < old.rules) return Verdict.REFUSED
        // A text from the APK is as old as the build, and lists change every day: its first update is whatever the
        // list became since, so the cap doesn't apply to it.
        if (old.fromApk || old.rules <= 0) return Verdict.FITS
        val delta = added + removed
        if (fast && delta <= QUICK_FIX_MIN_DELTA) return Verdict.FITS
        return if (delta.toDouble() / old.rules > cap(old.ageDays)) Verdict.OVER_CAP else Verdict.FITS
    }
}
