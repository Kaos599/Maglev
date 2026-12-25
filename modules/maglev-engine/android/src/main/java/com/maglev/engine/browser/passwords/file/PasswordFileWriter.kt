package com.maglev.engine.browser.passwords.file

import java.io.BufferedWriter
import java.io.OutputStream
import java.io.OutputStreamWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** One saved password on its way into a file. Prints nothing of itself, like [FileLogin]. */
internal class ExportLogin(
    /** The https site as scheme, host and port. */
    val origin: String,
    val username: String,
    val password: String,
    val realm: String? = null,
) {
    override fun toString() = "ExportLogin"
}

/**
 * Writes saved passwords as CSV with Chrome's column names, which Chrome, Firefox and Bitwarden all read. The last column
 * is Firefox's own, for HTTP sign-ins; the others skip a column they don't know.
 * https://source.chromium.org/chromium/chromium/src/+/main:components/password_manager/core/browser/export/password_csv_writer.cc
 *
 * A password that starts with =, +, - or @ is written as it is. The usual trick against spreadsheet formulas, a ' in
 * front, would be read back as part of the password, and a changed password is worse than a formula in a file that only
 * its owner opens. So the person is told instead: [SPREADSHEET_WARNING].
 */
internal object PasswordFileWriter {
    const val SPREADSHEET_WARNING =
        "Don't open this file in a spreadsheet app and save it. That can change passwords, for example ones that start with = or 0."

    /** Firefox reads a file as comma separated only when its name ends in .csv. */
    fun fileName(now: Date): String = "maglev-passwords-" + SimpleDateFormat("yyyy-MM-dd", Locale.US).format(now) + ".csv"

    /** Doesn't close [out]. Throws when [out] does, or when a password isn't valid text, which must not turn into a "?". */
    fun write(logins: List<ExportLogin>, out: OutputStream) {
        // A fresh encoder reports what it can't write; the plain constructor would put a "?" there.
        val writer = BufferedWriter(OutputStreamWriter(out, Charsets.UTF_8.newEncoder()))
        writer.row(listOf("name", "url", "username", "password", "httpRealm"))
        for (login in logins) {
            writer.row(listOf(FileAddresses.hostOf(login.origin), login.origin + "/", login.username, login.password, login.realm ?: ""))
        }
        writer.flush()
    }

    private fun BufferedWriter.row(fields: List<String>) {
        fields.forEachIndexed { at, field ->
            if (at > 0) write(",")
            // Quoted also when a space at an end would be lost to a reader that trims.
            if (field.any { it in ",\"\r\n" } || field != field.trim()) {
                write("\"")
                write(field.replace("\"", "\"\""))
                write("\"")
            } else {
                write(field)
            }
        }
        write("\n")
    }
}
