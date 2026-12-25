package com.maglev.engine.browser.passwords.file

/** What Maglev already has for the account of a sign-in in the file. */
internal enum class Saved { NOTHING, SAME, OTHER_PASSWORD }

/**
 * Asks the password store. It answers from its keyed fingerprint of each password, so looking at a file needs no unlock.
 * An entry whose password is lost counts as [Saved.NOTHING]: there is nothing to overwrite, and the file brings it back.
 * So does the same password with a key that may open nothing any more.
 */
internal fun interface SavedLookup {
    fun look(login: FileLogin): Saved
}

/** What to write when the person taps Import. The store does all of it or none of it. */
internal class ImportChoice(
    val add: List<FileLogin>,
    /** Accounts Maglev has with another password, which the store keeps as a previous one. */
    val replace: List<FileLogin>,
    /** Something in the file isn't in Maglev, so deleting the file could lose the only copy: Keep comes first. */
    val keepFileFirst: Boolean,
)

/**
 * What an import would do, before anything is written. [toMap] may go to the screen; the passwords stay in the
 * [FileLogin]s, in Kotlin.
 */
internal class ImportPreview private constructor(
    val fresh: List<FileLogin>,
    val same: List<FileLogin>,
    val differs: List<FileLogin>,
    val leftOut: List<LeftOut>,
    /** Entries that say exactly what another one says. */
    val repeated: Int,
    val extras: Map<FileExtra, Int>,
    val cut: Boolean,
) {
    /** Sites with more than one account in the file, and how many. */
    val severalAccounts: Map<String, Int> = (fresh + same + differs)
        .groupingBy { FileAddresses.siteKey(it.origin) }.eachCount().filterValues { it > 1 }

    /** [replace] is the one answer for all that differ: the file's passwords, or Maglev's. */
    fun choose(replace: Boolean): ImportChoice {
        val staysBehind = leftOut.isNotEmpty() || extras.isNotEmpty() || cut ||
            (!replace && differs.isNotEmpty()) || same.any { it.earlier.isNotEmpty() }
        return ImportChoice(fresh, if (replace) differs else emptyList(), staysBehind)
    }

    /**
     * For the screen, with no password in it. A file can hold a hundred thousand rows, so each list stops at [rows] and
     * the counts beside it are the whole.
     */
    fun toMap(rows: Int = 500): Map<String, Any?> = linkedMapOf(
        "new" to fresh.size,
        "same" to same.size,
        "differs" to differs.take(rows).map { linkedMapOf("origin" to it.origin, "username" to it.username, "realm" to it.realm) },
        "differsCount" to differs.size,
        "leftOut" to leftOut.take(rows).map {
            linkedMapOf("line" to it.line, "why" to it.reason.why, "origin" to it.origin, "title" to it.title)
        },
        "leftOutCounts" to leftOut.groupingBy { it.reason.why }.eachCount(),
        "repeated" to repeated,
        "severalAccounts" to severalAccounts.size,
        "alsoHas" to extras.mapKeys { it.key.name.lowercase() },
        "cut" to cut,
    )

    companion object {
        /** Two entries are one account when the site, the name and the HTTP sign-in area are the same. */
        private fun account(login: FileLogin) = Triple(FileAddresses.siteKey(login.origin), login.username, login.realm)

        /**
         * An account the file lists with several passwords becomes one entry: the last one counts and the others go
         * with it as its previous passwords, since a file doesn't say which one the site takes.
         */
        private fun merge(entries: List<FileLogin>): FileLogin {
            val last = entries.last()
            val earlier = entries.asReversed().map { it.password }.distinct() - last.password
            if (earlier.isEmpty()) return last
            return FileLogin(last.line, last.origin, last.title, last.username, last.password, last.realm, earlier)
        }

        fun of(file: PasswordFile.Read, saved: SavedLookup): ImportPreview {
            val fresh = ArrayList<FileLogin>()
            val same = ArrayList<FileLogin>()
            val differs = ArrayList<FileLogin>()
            var repeated = 0
            for (entries in file.logins.groupBy { account(it) }.values) {
                val login = merge(entries)
                repeated += entries.size - 1 - login.earlier.size
                when (saved.look(login)) {
                    Saved.NOTHING -> fresh.add(login)
                    Saved.SAME -> same.add(login)
                    Saved.OTHER_PASSWORD -> differs.add(login)
                }
            }
            return ImportPreview(fresh, same, differs, file.leftOut, repeated, file.extras, file.cut)
        }
    }
}
