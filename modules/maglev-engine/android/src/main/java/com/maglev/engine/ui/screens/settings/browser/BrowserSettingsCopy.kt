package com.maglev.engine.ui.screens.settings.browser

/**
 * Every string the Settings › Browser hub shows, ported 1:1 from app/settings/browser.tsx and
 * the shared copies it reads (constants/browserSettingsCopy.ts, constants/bookmarkCopy.ts,
 * constants/copy.ts historyCopy). scripts/test-compose-browser.js checks each one against
 * the TypeScript source.
 */
internal object BrowserSettingsCopy {
    const val title = "Browser"

    // Hub group headers, in the RN order.
    const val groupBrowsing = "Browsing"
    const val groupPrivacySafety = "Privacy and safety"
    const val groupPages = "Your pages"
    const val groupMore = "More"

    // Row titles.
    const val sectionGeneral = "General"
    const val sectionStartPage = "Start page"
    const val sectionPrivacy = "Privacy and site data"
    const val sectionBlocking = "Ads and pop-ups"
    const val sectionExtras = "Found files and security"
    const val bookmarksTitle = "Bookmarks"
    const val historyTitle = "History"

    // Bookmark transfer rows (constants/bookmarkCopy.ts).
    const val importRow = "Import bookmarks"
    const val importSubtitle = "From an HTML file or Safari's ZIP."
    const val exportRow = "Export bookmarks"
    const val exportSubtitle = "Save them as an HTML file."

    // The summaries (constants/browserSettingsCopy.ts hubSummaries).
    const val oftenVisited = "Often visited sites"
    const val bookmarksWord = "Bookmarks"
    const val summaryJoin = " · "
    const val nothingShown = "Nothing shown"
    const val textPrefix = "Text "
    const val percent = "%"
    const val darkPagesOn = "Dark pages on"
    const val darkPagesOff = "Dark pages off"
    const val privateOn = "Private browsing on"
    const val privateOff = "Private browsing off"
    const val historyNotSaved = "History not saved"
    const val historySaved = "History saved"
    const val adsBlocked = "Ads blocked"
    const val adsAllowed = "Ads allowed"
    const val popupsPrefix = "Pop-ups: "
    const val popupAsk = "Ask"
    const val popupBlock = "Block"
    const val popupAllow = "Allow"
    const val hideSmall = "Hide small files"
    const val showSmall = "Show small files"
    const val httpsWhenPossible = "Https when possible"
    const val addressesAsTyped = "Addresses as typed"

    // Import and export notices (constants/bookmarkCopy.ts importResult / exportResult).
    const val importing = "Importing bookmarks…"
    const val notBookmarksFile = "This isn't a bookmarks file. Export bookmarks as HTML from your other browser."
    const val emptyFile = "No bookmarks in this file."
    const val unreadableFile = "Maglev couldn't read that file."
    const val tooBigFile = "That file is too big to be a bookmarks file."
    const val zipNoEntry = "No bookmarks file in that ZIP. Export bookmarks as HTML from your other browser."
    const val zipUnreadable = "Maglev couldn't open that ZIP."
    const val undoGone = "Those bookmarks were already removed."
    const val pickAnother = "Pick another file"
    const val undo = "Undo"
    const val folderFailed = "Couldn't save the file. Pick the folder again."
    const val downloadRoot = "Android doesn't let apps save straight into Download. Pick or create a folder inside it, like Download/Maglev."
    const val pickerFailed = "Maglev couldn't open the folder picker."
    const val pickFolder = "Pick folder again"

    /** 4982 -> "4,982", the way bookmarkCopy.groupDigits writes it. */
    private fun groupDigits(n: Int): String {
        val digits = n.coerceAtLeast(0).toString()
        val out = StringBuilder()
        for (i in digits.indices) {
            if (i > 0 && (digits.length - i) % 3 == 0) out.append(',')
            out.append(digits[i])
        }
        return out.toString()
    }

    /** "Added 312 bookmarks. 18 were already there." plus the cap and file-limit tails. Port of importResult.added. */
    fun addedMessage(added: Int, duplicates: Int, overCap: Int, cap: Int, fileLimit: Int = 0): String {
        val head = "Added ${groupDigits(added)} ${if (added == 1) "bookmark" else "bookmarks"}."
        val dup = if (duplicates > 0) " ${if (duplicates == 1) "1 was" else "${groupDigits(duplicates)} were"} already there." else ""
        val rest = if (overCap > 0) " The rest didn't fit: Maglev keeps up to ${groupDigits(cap)}." else ""
        return head + dup + rest + (if (fileLimit > 0) fileTooLong(fileLimit) else "")
    }

    fun allThereMessage(n: Int): String = if (n == 1) "That bookmark was already there." else "All ${groupDigits(n)} bookmarks were already there."

    fun fullMessage(cap: Int): String = "Bookmarks are full. Maglev keeps up to ${groupDigits(cap)}."

    /** The tail after an import that hit the file's link limit; it starts with its own space. */
    fun fileTooLong(limit: Int): String = " Only the first ${groupDigits(limit)} links in the file were read."

    fun savedMessage(count: Int): String = "Saved ${groupDigits(count)} ${if (count == 1) "bookmark" else "bookmarks"}."
}
