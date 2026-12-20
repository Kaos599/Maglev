package com.maglev.engine.storage

/** Temp-file naming for atomic SAF tree copies. Pure JVM so it is unit tested without Android. */
object SafCopyTemp {
    const val SUFFIX = ".maglev.tmp"

    /**
     * Temp document name inside a picked folder while copying [finalName]. The random [tag] keeps two copies of the
     * same name from sharing a document. The name is only a hint for people browsing the folder: Maglev finds its own
     * leftovers by the URIs it recorded, never by this name.
     */
    fun tempName(finalName: String, tag: String): String = "$finalName.$tag$SUFFIX"

    /**
     * True when a document's current display name still carries the temp marker. Providers may append an extension
     * after it, so this is a contains check. It only confirms a URI Maglev recorded; it never selects files by itself.
     */
    fun isTempName(name: String?): Boolean = name != null && name.contains(SUFFIX)

    /** EFBIG and ENOSPC on Linux (`android.system.OsConstants` is Android-only). */
    const val EFBIG = 27
    const val ENOSPC = 28

    /**
     * A copy the folder's drive can never hold: FAT32 stops at 4 GB. The file stays in app storage, where Maglev opens
     * and shares it, until Move to phone storage puts it in Download/Maglev; it is not copied there again.
     */
    const val TOO_BIG = "This file is bigger than the card's format allows (4 GB), so it's kept on the phone in Maglev. Move it to phone storage to put it in Download/Maglev."

    /** A copy that ran out of room on the folder's drive. */
    const val NO_SPACE = "Your SD card is full."

    /**
     * Plain words for a copy that failed because of the drive it writes to, from the exception's [errno] (its
     * `ErrnoException` cause) or its [message] ("write failed: EFBIG (File too large)"); null for any other failure.
     */
    fun driveFailure(message: String?, errno: Int?): String? {
        val m = message.orEmpty()
        return when {
            errno == EFBIG || m.contains("EFBIG") || m.contains("File too large", ignoreCase = true) -> TOO_BIG
            errno == ENOSPC || m.contains("ENOSPC") || m.contains("No space left", ignoreCase = true) -> NO_SPACE
            else -> null
        }
    }
}
