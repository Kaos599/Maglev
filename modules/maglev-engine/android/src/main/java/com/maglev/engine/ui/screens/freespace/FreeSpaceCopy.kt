// Ported from constants/copy.ts (storageCopy), components/transfers/DeleteSheet.tsx and
// components/ui/Screen.tsx for the Compose port (US18). Keep the two in step until the React
// Native screen is removed.
package com.maglev.engine.ui.screens.freespace

import com.maglev.engine.service.StorageGuard

/** Every word the Free up space screen and its delete sheet say, in the RN order. */
internal object FreeSpaceCopy {
    const val goBack = "Go back"
    const val screenTitle = "Free up space"
    const val freeLabel = "Free now"
    const val reserveLabel = "Kept free for your phone"

    /** Unknown is shown as unknown, never a made-up number. */
    const val unknown = "—"

    /** Same words as the storage guard's notification. */
    val pausedTitle: String = StorageGuard.PAUSED_TITLE

    const val listTitle = "Finished downloads, largest first"
    const val emptyTitle = "Nothing finished to remove"
    const val emptyBody = "Finished torrents and downloads show up here, largest first."
    const val removeAction = "Remove and delete files"
    const val selectAll = "Select all"
    const val selectNone = "Select none"

    fun removeSelected(n: Int): String = "Remove and delete $n ${itemNoun(n)}"

    fun removed(n: Int): String = "Removed $n ${itemNoun(n)}."

    const val removeFailed = "Couldn't remove everything. Try again."

    /** The noun both the button and the notice use: "1 item", "3 items". */
    fun itemNoun(n: Int): String = if (n == 1) "item" else "items"

    // DeleteSheet.tsx. The sheet counts transfers, not items, exactly as the RN one does.
    fun transferCount(n: Int): String = if (n == 1) "1 transfer" else "$n transfers"

    fun removeTitle(n: Int): String = "Remove ${transferCount(n)}?"

    fun deleteTitle(n: Int): String = "Delete ${transferCount(n)} and files?"

    const val removeSubtitle = "Downloaded files can stay on your device or be deleted too."

    /** The size is only named when there is one: zero bytes is not proof of no file. */
    fun deleteSubtitle(size: String?): String =
        if (size != null) "This permanently deletes $size from your device." else "This permanently deletes the downloaded files."

    const val deleteFiles = "Delete files"
    const val keepFiles = "Keep files"
    const val cancel = "Cancel"

    fun deleteSize(size: String): String = "Delete $size"
}
