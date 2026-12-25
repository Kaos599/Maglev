package com.maglev.engine.share

/**
 * What waits while Android's access to all files is off. Maglev can't open anything yet, so everything handed over is
 * kept in the order it came and opens one after the other once the access is there. These are the rules of that queue;
 * [ShareHandoff] keeps it on disk.
 */
internal object AccessHold {
    const val LIST = "maglev://add-links?file="
    private const val PACKED = "maglev://share?"

    /** The most things that wait. Plain links that join a list count as one. */
    const val MAX = 20

    /** [trusted] is the link the card vouches for, marked as trusted when the entry is taken. */
    data class Item(val link: String, val trusted: String? = null)

    enum class Next {
        /** It already waits, or it hands nothing over (a tap that only shows Transfers, where the app opens anyway). */
        KEEP,
        /** It waits behind the others. */
        APPEND,
        /** It and the link before it become one list for the review page. */
        START_LIST,
        /** It joins the list that waits last. */
        ADD_TO_LIST,
        /** There is no room left: the person is told. */
        FULL,
    }

    private val SHOW_ONLY = Regex("^maglev:/+from/(tile|notification)$", RegexOption.IGNORE_CASE)
    private val LINK = Regex("^(magnet:|https?://)\\S+$", RegexOption.IGNORE_CASE)

    fun next(waiting: List<String>, link: String): Next {
        val last = waiting.lastOrNull()
        return when {
            link in waiting || SHOW_ONLY.matches(link) -> Next.KEEP
            last != null && LINK.matches(link) && LINK.matches(last) -> Next.START_LIST
            last != null && LINK.matches(link) && last.startsWith(LIST) -> Next.ADD_TO_LIST
            waiting.size >= MAX -> Next.FULL
            else -> Next.APPEND
        }
    }

    /**
     * The first one and what stays behind. Files shared together give up one file at a time, so the others are still on
     * disk if Maglev ends before they were shown.
     */
    fun pop(waiting: List<Item>): Pair<Item?, List<Item>> {
        val head = waiting.firstOrNull() ?: return null to waiting
        val rest = waiting.drop(1)
        if (!head.link.startsWith(PACKED)) return head to rest
        val files = head.link.removePrefix(PACKED).split('&')
        if (files.size < 2) return head to rest
        return Item(PACKED + files[0]) to listOf(Item(PACKED + files.drop(1).joinToString("&"))) + rest
    }

    /**
     * What still waits once the page of [shown], the one handed out last, was on the screen. It stays first in line until
     * then, so it opens again if Maglev ends before that.
     */
    fun afterShown(waiting: List<Item>, shown: String?): List<Item> {
        val (head, rest) = pop(waiting)
        return if (shown != null && head?.link == shown) rest else waiting
    }
}
