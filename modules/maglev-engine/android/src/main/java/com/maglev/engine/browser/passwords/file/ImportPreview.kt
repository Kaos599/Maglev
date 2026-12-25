package com.maglev.engine.browser.passwords.file

/** What Maglev already has for the account of a sign-in in the file. */
internal enum class Saved { NOTHING, SAME, OTHER_PASSWORD }

/**
 * Asks the password store. It answers from its keyed fingerprint of each password, so looking at a file needs no unlock.
 * A match is the same site (with and without www is one), the same name and the same HTTP sign-in area.
 */
internal fun interface SavedLookup {
    fun look(login: FileLogin): Saved
}

/** One account the file lists with different passwords. The person picks one; Maglev never guesses which is newer. */
internal class Clash(val logins: List<FileLogin>, private val saved: Map<Int, Saved>) {
    fun savedFor(login: FileLogin): Saved = saved.getValue(login.id)
}

/** What to write when the person taps Import. The store does all of it or none of it. */
internal class ImportChoice(
    val add: List<FileLogin>,
    /** Accounts Maglev has with another password: the file's one takes its place, and the store keeps the old one for Undo. */
    val replace: List<FileLogin>,
    val leftOut: List<LeftOut>,
    /** Something in the file isn't in Maglev, so deleting the file could lose the only copy: Keep comes first. */
    val keepFileFirst: Boolean,
)

/**
 * What an import would do, before anything is written. Everything in [toMap] may be shown; the passwords stay in the
 * [FileLogin]s, in Kotlin.
 */
internal class ImportPreview private constructor(
    val fresh: List<FileLogin>,
    val same: List<FileLogin>,
    val different: List<FileLogin>,
    val clashes: List<Clash>,
    val leftOut: List<LeftOut>,
    /** Entries that say exactly what an earlier one said. */
    val repeated: Int,
    val extras: Map<FileExtra, Int>,
    val cut: Boolean,
) {
    /** Sites with more than one account in the file, and how many. */
    val severalAccounts: Map<String, Int> = (fresh + same + different + clashes.map { it.logins.first() })
        .groupingBy { FileAddresses.siteKey(it.origin) }.eachCount().filterValues { it > 1 }

    /**
     * [replace] holds the ids of [different] sign-ins to take from the file; the others keep Maglev's password. [picks]
     * holds the id picked for each clash. A clash with no pick, or with two, stays out.
     */
    fun choose(replace: Set<Int> = emptySet(), picks: Set<Int> = emptySet()): ImportChoice {
        val add = ArrayList(fresh)
        val change = ArrayList<FileLogin>()
        val out = ArrayList(leftOut)
        for (login in different) {
            if (login.id in replace) change.add(login) else out.add(LeftOut(login.place, LeftOutReason.MAGLEV_KEPT, login.title))
        }
        for (clash in clashes) {
            val pick = clash.logins.singleOrNull { it.id in picks }
            if (pick == null) {
                val first = clash.logins.first()
                out.add(LeftOut(first.place, LeftOutReason.TWO_PASSWORDS, first.title))
                continue
            }
            when (clash.savedFor(pick)) {
                Saved.NOTHING -> add.add(pick)
                Saved.OTHER_PASSWORD -> change.add(pick)
                Saved.SAME -> Unit
            }
        }
        return ImportChoice(add, change, out, keepFileFirst = out.isNotEmpty() || extras.isNotEmpty() || cut)
    }

    /**
     * For the screen: every count, and at most [rows] rows of each list, since a file can hold a hundred thousand. No
     * password, and for a clash only how many there are.
     */
    fun toMap(rows: Int = 500): Map<String, Any?> = linkedMapOf(
        "counts" to linkedMapOf(
            "new" to fresh.size,
            "same" to same.size,
            "different" to different.size,
            "clashes" to clashes.size,
            "leftOut" to leftOut.size,
            "repeated" to repeated,
        ),
        "new" to fresh.take(rows).map { row(it) },
        "different" to different.take(rows).map { row(it) },
        "clashes" to clashes.take(rows).map { clash -> clash.logins.map { row(it) } },
        "leftOut" to leftOut.take(rows).map { linkedMapOf("place" to it.place, "reason" to it.reason.name, "label" to it.label) },
        "leftOutCounts" to leftOut.groupingBy { it.reason.name }.eachCount(),
        "severalAccounts" to severalAccounts.size,
        "extras" to extras.mapKeys { it.key.name },
        "cut" to cut,
    )

    private fun row(login: FileLogin): Map<String, Any?> = linkedMapOf(
        "id" to login.id,
        "place" to login.place,
        "origin" to login.origin,
        "title" to login.title,
        "username" to login.username,
        "httpRealm" to login.httpRealm,
    )

    companion object {
        /** Two entries are one account when the site, the name and the HTTP sign-in area are the same. */
        private fun account(login: FileLogin) = Triple(FileAddresses.siteKey(login.origin), login.username, login.httpRealm)

        fun of(file: PasswordFile.Read, saved: SavedLookup): ImportPreview {
            val fresh = ArrayList<FileLogin>()
            val same = ArrayList<FileLogin>()
            val different = ArrayList<FileLogin>()
            val clashes = ArrayList<Clash>()
            var repeated = 0
            for (entries in file.logins.groupBy { account(it) }.values) {
                val logins = entries.distinctBy { it.password }
                repeated += entries.size - logins.size
                if (logins.size > 1) {
                    clashes.add(Clash(logins, logins.associate { it.id to saved.look(it) }))
                    continue
                }
                val login = logins.single()
                when (saved.look(login)) {
                    Saved.NOTHING -> fresh.add(login)
                    Saved.SAME -> same.add(login)
                    Saved.OTHER_PASSWORD -> different.add(login)
                }
            }
            return ImportPreview(fresh, same, different, clashes, file.leftOut, repeated, file.extras, file.cut)
        }
    }
}
