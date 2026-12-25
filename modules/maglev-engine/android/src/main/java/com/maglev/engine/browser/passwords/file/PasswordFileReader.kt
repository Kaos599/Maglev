package com.maglev.engine.browser.passwords.file

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.EnumMap

/**
 * Reads the password files of other browsers and password apps: CSV by column name (Chrome, Edge, Brave, Google, Firefox,
 * Bitwarden, 1Password and any other with an address, a name and a password) and Bitwarden's plain JSON. Column names:
 * https://source.chromium.org/chromium/chromium/src/+/main:components/password_manager/core/browser/import/csv_password_sequence.cc
 * https://github.com/mozilla-firefox/firefox/blob/main/toolkit/components/passwordmgr/LoginExport.sys.mjs
 * https://bitwarden.com/help/condition-bitwarden-import/
 *
 * A password is taken exactly as it stands or not at all. No exception leaves here with a piece of the file in it, since
 * a parser's message quotes what it was reading.
 */
internal object PasswordFileReader {
    const val MAX_BYTES = 10 * 1024 * 1024

    private const val MAX_TITLE = 200

    /** The store's own limits. */
    const val MAX_NAME = 1000
    const val MAX_PASSWORD = 4000

    private val separators = listOf(',', ';', '\t', '|')
    private val excelSeparator = Regex("\"?sep=.\"?", RegexOption.IGNORE_CASE)

    fun read(bytes: ByteArray, fileName: String? = null): PasswordFile {
        if (bytes.size > MAX_BYTES) return PasswordFile.Refused(FileProblem.TOO_BIG)
        val name = fileName.orEmpty().lowercase()
        if (name.endsWith(".spass")) return PasswordFile.Refused(FileProblem.SAMSUNG_PASS)
        if (bytes.startsWith(0x50, 0x4B, 0x03, 0x04)) {
            val pux = name.endsWith(".1pux") || String(bytes, Charsets.ISO_8859_1).contains("export.attributes")
            return PasswordFile.Refused(if (pux) FileProblem.ONE_PUX else FileProblem.ZIP)
        }
        // KeePass's own database.
        if (bytes.startsWith(0x03, 0xD9, 0xA2, 0x9A)) return PasswordFile.Refused(FileProblem.ENCRYPTED)
        val wide = wideCharset(bytes)
        if (wide == null && bytes.any { it == 0.toByte() }) return PasswordFile.Refused(FileProblem.NOT_PASSWORDS)
        val text = decode(bytes, wide ?: Charsets.UTF_8) ?: return PasswordFile.Refused(FileProblem.ENCODING)
        if (text.isBlank()) return PasswordFile.Refused(FileProblem.EMPTY)
        val begin = text.indexOfFirst { !it.isWhitespace() }
        return when {
            text.any { it.code == 0 } -> PasswordFile.Refused(FileProblem.NOT_PASSWORDS)
            text[begin] == '{' || text[begin] == '[' -> readJson(text)
            text[begin] == '<' -> PasswordFile.Refused(
                if (text.contains("NETSCAPE-Bookmark-file", ignoreCase = true)) FileProblem.BOOKMARKS else FileProblem.NOT_PASSWORDS,
            )
            text.startsWith("-----BEGIN PGP MESSAGE", begin) || looksEncrypted(text) -> PasswordFile.Refused(FileProblem.ENCRYPTED)
            else -> readCsv(text)
        }
    }

    private fun ByteArray.startsWith(vararg start: Int) =
        size >= start.size && start.indices.all { this[it] == start[it].toByte() }

    /** The UTF-16 a file is written in, by its mark or by the empty half of its first letters. Null for anything else. */
    private fun wideCharset(bytes: ByteArray): Charset? {
        val zero = 0.toByte()
        return when {
            bytes.startsWith(0xFF, 0xFE) -> Charsets.UTF_16LE
            bytes.startsWith(0xFE, 0xFF) -> Charsets.UTF_16BE
            bytes.size < 4 -> null
            bytes[0] != zero && bytes[1] == zero && bytes[2] != zero && bytes[3] == zero -> Charsets.UTF_16LE
            bytes[0] == zero && bytes[1] != zero && bytes[2] == zero && bytes[3] != zero -> Charsets.UTF_16BE
            else -> null
        }
    }

    /** The text without its mark, or null when a byte doesn't fit: guessing the encoding would change a password unseen. */
    private fun decode(bytes: ByteArray, charset: Charset): String? {
        val mark = when {
            charset == Charsets.UTF_8 && bytes.startsWith(0xEF, 0xBB, 0xBF) -> 3
            charset != Charsets.UTF_8 && (bytes.startsWith(0xFF, 0xFE) || bytes.startsWith(0xFE, 0xFF)) -> 2
            else -> 0
        }
        return try {
            charset.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes, mark, bytes.size - mark))
                .toString()
        } catch (_: CharacterCodingException) {
            null
        }
    }

    /** One long run of Base64 and nothing else, as Samsung Pass and others write an encrypted file. */
    private fun looksEncrypted(text: String): Boolean =
        text.length >= 64 && text.all { it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' || it in "+/=-_\r\n" }

    // CSV

    /** Which column holds what. A name counts without its case, spaces, dashes and underscores. */
    private class Columns(header: List<String>) {
        private val names = header.map { plain(it) }

        val address = find("url", "website", "loginuri", "uri", "origin", "hostname", "loginurl", "webaddress", "websiteaddress", "site", "address")
        val password = find("password", "loginpassword", "pass", "pwd")

        /** Some apps keep the name in an email column when it is one. A file with no other column for it calls it "name". */
        val username = find("username", "loginusername", "loginname", "user", "userid", "login", "account", "email", "emailaddress")
            .ifEmpty { find("name") }
        val title = find("title", "name", "itemname").filter { it !in username }
        val realm = find("httprealm")
        val type = find("type")
        val note = find("note", "notes", "comment", "comments", "extra", "fields")
        val code = find("totp", "logintotp", "otpauth", "otp", "otpsecret", "onetimepassword")

        val known = listOf(address, username, password).count { it.isNotEmpty() }

        private fun find(vararg wanted: String): List<Int> = wanted.flatMap { name -> names.indices.filter { names[it] == name } }
    }

    private fun plain(name: String) = name.lowercase().filter { !it.isWhitespace() && it != '_' && it != '-' }

    private val otherTypes = setOf("note", "securenote", "card", "creditcard", "identity", "sshkey", "bankaccount", "passport")

    private fun readCsv(text: String): PasswordFile {
        var start = 0
        var line = 1
        // Blank lines, and the line Excel writes to name the separator, come before the column names.
        while (true) {
            val end = text.indexOfAny(charArrayOf('\r', '\n'), start)
            if (end < 0) break
            val first = text.substring(start, end).trim()
            if (first.isNotEmpty() && !excelSeparator.matches(first)) break
            start = if (text.startsWith("\r\n", end)) end + 2 else end + 1
            line++
        }
        if (start >= text.length) return PasswordFile.Refused(FileProblem.EMPTY)

        // The separator that finds the most columns wins; a comma does when they are even.
        val separator = separators.maxByOrNull { Columns(CsvReader(text, it, start).next()?.fields.orEmpty()).known } ?: ','
        val reader = CsvReader(text, separator, start, line)
        val header = reader.next() ?: return PasswordFile.Refused(FileProblem.EMPTY)
        val columns = Columns(header.fields)
        when {
            columns.known > 0 && header.broken -> return PasswordFile.Refused(FileProblem.DAMAGED)
            columns.known < 3 -> return PasswordFile.Refused(FileProblem.NOT_PASSWORDS)
            columns.password.size > 1 -> return PasswordFile.Refused(FileProblem.TWO_PASSWORD_COLUMNS)
        }

        val found = Found()
        while (true) {
            val row = reader.next() ?: break
            if (row.blank) continue
            // More columns than names means a separator that should have been in quotes, maybe inside the password. An
            // empty one at the end is only a sloppy writer.
            if (row.broken || row.fields.drop(header.fields.size).any { it.isNotBlank() }) {
                found.leave(row.line, LeftOutReason.BROKEN_ROW)
                continue
            }
            fun cell(wanted: List<Int>) = wanted.firstNotNullOfOrNull { at -> row.fields.getOrNull(at)?.takeIf { it.isNotBlank() } } ?: ""
            val address = cell(columns.address)
            found.add(
                line = row.line,
                // LastPass marks a note with this address.
                login = plain(cell(columns.type)) !in otherTypes && address != "http://sn",
                title = cell(columns.title),
                addresses = FileAddresses.split(address),
                username = cell(columns.username),
                password = row.fields.getOrNull(columns.password.single()) ?: "",
                // As the store compares areas: spaces around one don't make it another.
                realm = cell(columns.realm).trim().ifEmpty { null },
                note = cell(columns.note).isNotEmpty(),
                code = cell(columns.code).isNotEmpty(),
                passkey = false,
            )
        }
        return found.done(reader.cut)
    }

    // Bitwarden's JSON

    /** How Bitwarden matches an address: a pattern isn't an address, and "never" means the entry isn't for that site. */
    private const val MATCH_PATTERN = 4
    private const val MATCH_NEVER = 5
    private const val TYPE_LOGIN = 1

    private fun readJson(text: String): PasswordFile {
        val root = try {
            JSONTokener(text).nextValue()
        } catch (_: JSONException) {
            return PasswordFile.Refused(FileProblem.DAMAGED)
        } catch (_: StackOverflowError) {
            // Android's parser goes as deep as the file does.
            return PasswordFile.Refused(FileProblem.NOT_PASSWORDS)
        }
        if (root !is JSONObject) return PasswordFile.Refused(FileProblem.NOT_PASSWORDS)
        val firefox = (root.opt("logins") as? JSONArray)?.opt(0) as? JSONObject
        if (root.opt("encrypted") == true || root.opt("passwordProtected") == true || firefox?.has("encryptedPassword") == true) {
            return PasswordFile.Refused(FileProblem.ENCRYPTED)
        }
        // Chrome's and Firefox's own bookmark files.
        if (root.has("roots") || root.textOf("type").startsWith("text/x-moz-place")) return PasswordFile.Refused(FileProblem.BOOKMARKS)
        val items = root.opt("items") as? JSONArray ?: return PasswordFile.Refused(FileProblem.NOT_PASSWORDS)

        val found = Found()
        for (i in 0 until items.length()) {
            val item = items.opt(i) as? JSONObject
            if (item == null) {
                found.leave(i + 1, LeftOutReason.BROKEN_ROW)
                continue
            }
            val login = item.opt("login") as? JSONObject
            val type = (item.opt("type") as? Number)?.toInt()
            found.add(
                line = i + 1,
                login = login != null && (type == null || type == TYPE_LOGIN),
                title = item.textOf("name"),
                addresses = login.objects("uris").map { uri ->
                    val match = (uri.opt("match") as? Number)?.toInt()
                    // Left as an address that leads nowhere, so the entry is counted and not dropped unseen.
                    if (match == MATCH_PATTERN || match == MATCH_NEVER) NO_SITE else uri.textOf("uri")
                },
                username = login.textOf("username"),
                password = login.textOf("password"),
                realm = null,
                note = item.textOf("notes").isNotBlank() || item.objects("fields").isNotEmpty(),
                code = login.textOf("totp").isNotBlank(),
                passkey = login.objects("fido2Credentials").isNotEmpty(),
            )
        }
        return found.done(cut = false)
    }

    private const val NO_SITE = "none://"

    /** The text under [key], empty when it is missing or null: Android's optString answers "null" for a null. */
    private fun JSONObject?.textOf(key: String): String = this?.opt(key) as? String ?: ""

    private fun JSONObject?.objects(key: String): List<JSONObject> {
        val list = this?.opt(key) as? JSONArray ?: return emptyList()
        return (0 until list.length()).mapNotNull { list.opt(it) as? JSONObject }
    }

    // Both

    private class Found {
        private val logins = ArrayList<FileLogin>()
        private val leftOut = ArrayList<LeftOut>()
        private val extras = EnumMap<FileExtra, Int>(FileExtra::class.java)

        fun leave(line: Int, reason: LeftOutReason, title: String = "", origin: String? = null) {
            leftOut.add(LeftOut(line, reason, title, origin))
        }

        /** An entry with several addresses becomes one sign-in for each site. */
        fun add(
            line: Int,
            login: Boolean,
            title: String,
            addresses: List<String>,
            username: String,
            password: String,
            realm: String?,
            note: Boolean,
            code: Boolean,
            passkey: Boolean,
        ) {
            val name = title.trim().take(MAX_TITLE)
            if (!login) return leave(line, LeftOutReason.NOT_A_LOGIN, name)
            val read = addresses.filter { it.isNotBlank() }.map(FileAddresses::read)
            val sites = read.filterIsInstance<FileAddress.Site>().map { it.origin }.distinctBy(FileAddresses::siteKey)
            val refused = read.filterIsInstance<FileAddress.Refused>()
            if (password.isEmpty()) return leave(line, LeftOutReason.NO_PASSWORD, name, sites.firstOrNull())
            if (sites.isEmpty()) {
                val why = refused.firstOrNull() ?: return leave(line, LeftOutReason.NO_ADDRESS, name)
                return if (why.reason == LeftOutReason.HTTP) leave(line, why.reason, name, why.label.ifEmpty { null })
                else leave(line, why.reason, name.ifEmpty { why.label })
            }
            if (username.length > MAX_NAME || password.length > MAX_PASSWORD || (realm?.length ?: 0) > MAX_NAME) {
                return leave(line, LeftOutReason.TOO_LONG, name, sites.first())
            }
            for (site in sites) {
                logins.add(FileLogin(line, site, name.ifEmpty { FileAddresses.hostOf(site) }, username, password, realm))
            }
            if (note) count(FileExtra.NOTE)
            if (code) count(FileExtra.CODE)
            if (passkey) count(FileExtra.PASSKEY)
            // The http form of a site that is imported is no loss.
            val hosts = sites.map(FileAddresses::hostOf)
            if (refused.any { it.reason != LeftOutReason.HTTP || FileAddresses.hostOf(it.label) !in hosts }) count(FileExtra.ADDRESS)
        }

        private fun count(extra: FileExtra) {
            extras[extra] = (extras[extra] ?: 0) + 1
        }

        fun done(cut: Boolean): PasswordFile =
            if (logins.isEmpty() && leftOut.isEmpty()) PasswordFile.Refused(FileProblem.EMPTY)
            else PasswordFile.Read(logins, leftOut, extras, cut)
    }
}
