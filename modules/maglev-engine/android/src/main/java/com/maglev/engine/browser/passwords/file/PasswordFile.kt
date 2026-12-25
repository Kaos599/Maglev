package com.maglev.engine.browser.passwords.file

/**
 * One sign-in read from a file. Not a data class on purpose: a data class prints its fields, and this one can end up in a
 * log line or a crash report.
 */
internal class FileLogin(
    /** The line in a CSV file, the number of the entry in a JSON file. */
    val line: Int,
    /** The https site as scheme, host and port. */
    val origin: String,
    val title: String,
    val username: String,
    val password: String,
    /** The area a site named when it asked in a small box (HTTP sign-in), null for a sign-in on a page. */
    val realm: String?,
    /** Other passwords the file has for this account, newest first: they become the entry's previous passwords. */
    val earlier: List<String> = emptyList(),
) {
    override fun toString() = "FileLogin(line $line)"
}

/** Why one entry of a file isn't imported. [why] is its name in handbook/engine-boundary.md. */
internal enum class LeftOutReason(val why: String) {
    /** Plain http: Maglev saves only for https. */
    HTTP("http"),
    NO_ADDRESS("noAddress"),

    /** It belongs to an Android or iPhone app, not a website. */
    APP("app"),

    /** It has an address, but not of a website. */
    NOT_A_SITE("notSite"),

    NO_PASSWORD("noPassword"),

    /** A note, a card or an identity. */
    NOT_A_LOGIN("notLogin"),

    /** Over the store's limits. A shortened password would be a wrong one. */
    TOO_LONG("tooLong"),

    /** The quotes or the number of columns don't add up, so the password can't be told for certain. */
    BROKEN_ROW("unreadable"),
}

/** What an imported sign-in also has in the file and Maglev doesn't keep. */
internal enum class FileExtra { NOTE, CODE, PASSKEY, ADDRESS }

/** An entry that isn't imported. A broken row has only its line, since any of its columns may hold the password. */
internal class LeftOut(val line: Int, val reason: LeftOutReason, val title: String, val origin: String?) {
    override fun toString() = "LeftOut(line $line, $reason)"
}

/** Why a file can't be read at all: its code in handbook/engine-boundary.md, and a message that never quotes the file. */
internal enum class FileProblem(val code: String, val message: String) {
    TOO_BIG("PW_FILE_TOO_BIG", "That file is too big."),
    EMPTY("PW_FILE_EMPTY", "There are no passwords in that file."),
    UNREADABLE("PW_FILE_UNREADABLE", "Maglev couldn't read that file."),
    DAMAGED("PW_FILE_UNREADABLE", "That file is damaged or cut short. Export it again."),
    ENCODING("PW_FILE_UNREADABLE", "Maglev can't read the letters in that file. Save it as UTF-8 and try again."),
    ENCRYPTED("PW_FILE_LOCKED", "That file is locked with a password. Export it again without one."),
    SAMSUNG_PASS("PW_FILE_LOCKED", "That file is from Samsung Pass. It's encrypted, so Maglev can't read it."),
    ONE_PUX("PW_FILE_NOT_PASSWORDS", "That's a 1PUX file. Export from 1Password as CSV instead."),
    ZIP("PW_FILE_NOT_PASSWORDS", "That's a ZIP file. Open it and pick the CSV or JSON file inside."),
    BOOKMARKS("PW_FILE_NOT_PASSWORDS", "That file has bookmarks, not passwords."),
    TWO_PASSWORD_COLUMNS("PW_FILE_NOT_PASSWORDS", "That file has two password columns, so Maglev can't tell which one is right."),
    NOT_PASSWORDS("PW_FILE_NOT_PASSWORDS", "That file has no address, name and password columns."),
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
