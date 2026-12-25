package com.maglev.engine.browser.passwords.file

/**
 * One sign-in read from a file. Not a data class on purpose: a data class prints its fields, and this one can end up in a
 * log line or a crash report.
 */
internal class FileLogin(
    /** Its position among the sign-ins of the file: what a screen sends back to pick it. */
    val id: Int,
    /** The line in a CSV file, the number of the entry in a JSON file. */
    val place: Int,
    /** The https site as scheme, host and port. */
    val origin: String,
    val title: String,
    val username: String,
    val password: String,
    /** The area a site named when it asked in a small box (HTTP sign-in), null for a sign-in on a page. */
    val httpRealm: String?,
) {
    override fun toString() = "FileLogin($id)"
}

/** Why one entry of a file isn't imported. */
internal enum class LeftOutReason {
    /** Plain http: Maglev saves only for https. */
    HTTP,
    NO_ADDRESS,

    /** It belongs to an Android or iPhone app, not a website. */
    APP,

    /** It has an address, but not of a website. */
    NOT_A_SITE,

    NO_PASSWORD,

    /** A note, a card or an identity. */
    NOT_A_LOGIN,

    /** The quotes or the number of columns don't add up, so the password can't be told for certain. */
    BROKEN_ROW,

    /** The file has several passwords for this account and none was picked. */
    TWO_PASSWORDS,

    /** Maglev has another password for this account and keeps it. */
    MAGLEV_KEPT,
}

/** What an imported sign-in also has in the file and Maglev doesn't keep. */
internal enum class FileExtra { NOTE, CODE, PASSKEY, ADDRESS }

/** An entry that isn't imported. [label] is its title or site, empty for a broken row, where any column may hold the password. */
internal class LeftOut(val place: Int, val reason: LeftOutReason, val label: String) {
    override fun toString() = "LeftOut($place, $reason)"
}

/** Why a file can't be read at all. The message never quotes the file. */
internal enum class FileProblem(val message: String) {
    TOO_BIG("That file is too big. Maglev reads password files up to 10 MB."),
    EMPTY("There are no passwords in that file."),
    UNREADABLE("Couldn't open that file."),
    DAMAGED("That file is damaged or cut short. Export it again."),
    ENCODING("Maglev can't read the letters in that file. Save it as UTF-8 and try again."),
    ENCRYPTED("That file is encrypted, so Maglev can't read it. Export it again without encryption."),
    SAMSUNG_PASS("That file is from Samsung Pass. It's encrypted, so Maglev can't read it."),
    ONE_PUX("That's a 1PUX file. Export from 1Password as CSV instead."),
    ZIP("That's a ZIP file. Open it and pick the CSV or JSON file inside."),
    BOOKMARKS("That file has bookmarks, not passwords."),
    COLUMNS("The first line of that file must name an address, a name and a password column."),
    TWO_PASSWORD_COLUMNS("That file has two password columns, so Maglev can't tell which one is right."),
    NOT_PASSWORDS("That isn't a password file Maglev can read."),
    ;

    val code: String get() = "PASSWORD_FILE_$name"
}

/** A file after reading: what is in it, or why it can't be used. */
internal sealed class PasswordFile {
    class Read(
        val logins: List<FileLogin>,
        val leftOut: List<LeftOut>,
        val extras: Map<FileExtra, Int>,
        /** The file ends in the middle of an entry, so some of it may be missing. */
        val cut: Boolean,
    ) : PasswordFile()

    class Refused(val problem: FileProblem) : PasswordFile()
}
