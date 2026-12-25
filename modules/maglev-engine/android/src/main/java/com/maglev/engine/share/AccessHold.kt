package com.maglev.engine.share

/**
 * What the one-shot store does with a second link while Android's access to all files is off. Maglev can't open anything
 * yet, so the link that waits has not been seen, and the newest one must not simply take its place.
 */
internal object AccessHold {
    const val LIST = "maglev://add-links?file="

    enum class Next {
        /** What waits stays, and the new one is dropped: it is only a page of Maglev, with nothing handed over in it. */
        KEEP,
        /** The new one takes its place. */
        REPLACE,
        /** Both are links: they become one list for the review page. */
        START_LIST,
        /** The new link joins the list that waits. */
        ADD_TO_LIST,
    }

    /** Routes that only open a page. Those with a query (add-torrent?source=, browser?url=, ...) carry something. */
    private val PAGES = Regex("^maglev:/+(settings/.*|[^?]*)$", RegexOption.IGNORE_CASE)
    private val LINK = Regex("^(magnet:|https?://)\\S+$", RegexOption.IGNORE_CASE)

    fun next(waiting: String?, link: String): Next = when {
        waiting == null || waiting == link -> Next.REPLACE
        PAGES.matches(link) -> Next.KEEP
        !LINK.matches(link) -> Next.REPLACE
        LINK.matches(waiting) -> Next.START_LIST
        waiting.startsWith(LIST) -> Next.ADD_TO_LIST
        else -> Next.REPLACE
    }
}
