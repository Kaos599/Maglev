package com.maglev.engine.ui.screens.settings.browser

import com.maglev.engine.browser.BOOKMARK_CAP
import com.maglev.engine.browser.FILE_LINK_LIMIT
import com.maglev.engine.browser.engineName
import com.maglev.engine.ui.data.BrowserPrefsData

/**
 * The Settings › Browser hub's rows and summaries, decided in one place from the saved prefs.
 *
 * Pure: no Compose and no store, so the order, every summary line and the disabled state are
 * checked by JUnit (BrowserSettingsLogicTest) and by scripts/test-compose-browser.js against
 * app/settings/browser.tsx and constants/browserSettingsCopy.ts.
 */

/** What a row does when pressed. */
internal sealed interface BrowserRowAction {
    data class Open(val route: String) : BrowserRowAction

    data object ImportBookmarks : BrowserRowAction

    data object ExportBookmarks : BrowserRowAction
}

internal data class BrowserRow(
    val icon: String,
    val title: String,
    val subtitle: String? = null,
    val action: BrowserRowAction,
    /** Export has nothing to write until one bookmark is saved. */
    val enabled: Boolean = true,
)

internal data class BrowserSection(val title: String, val rows: List<BrowserRow>)

/** The five one-line summaries under the hub's rows, in the RN order. */
internal data class BrowserSummaries(
    val general: String,
    val startPage: String,
    val privacy: String,
    val blocking: String,
    val more: String,
)

/** "Ask", "Block" or "Allow": the short pop-up word the blocking summary shows. */
internal fun popupShort(policy: String): String =
    when (policy) {
        "block" -> BrowserSettingsCopy.popupBlock
        "allow" -> BrowserSettingsCopy.popupAllow
        else -> BrowserSettingsCopy.popupAsk
    }

/** constants/browserSettingsCopy.ts hubSummaries, line for line. */
internal fun browserSummaries(p: BrowserPrefsData): BrowserSummaries {
    val start = ArrayList<String>()
    if (p.showFrequentSites) start += BrowserSettingsCopy.oftenVisited
    if (p.showBookmarksOnStart) start += BrowserSettingsCopy.bookmarksWord
    return BrowserSummaries(
        general =
            engineName(p.searchEngine, p.customEngines) +
                BrowserSettingsCopy.summaryJoin +
                BrowserSettingsCopy.textPrefix + p.browserTextZoom + BrowserSettingsCopy.percent +
                BrowserSettingsCopy.summaryJoin +
                (if (p.darkPages) BrowserSettingsCopy.darkPagesOn else BrowserSettingsCopy.darkPagesOff),
        startPage = if (start.isEmpty()) BrowserSettingsCopy.nothingShown else start.joinToString(BrowserSettingsCopy.summaryJoin),
        privacy =
            (if (p.privateBrowsing) BrowserSettingsCopy.privateOn else BrowserSettingsCopy.privateOff) +
                BrowserSettingsCopy.summaryJoin +
                (if (p.privateBrowsing || !p.saveHistory) BrowserSettingsCopy.historyNotSaved else BrowserSettingsCopy.historySaved),
        blocking =
            (if (p.adBlock) BrowserSettingsCopy.adsBlocked else BrowserSettingsCopy.adsAllowed) +
                BrowserSettingsCopy.summaryJoin +
                BrowserSettingsCopy.popupsPrefix + popupShort(p.popupPolicy),
        more =
            (if (p.hideSmallFiles) BrowserSettingsCopy.hideSmall else BrowserSettingsCopy.showSmall) +
                BrowserSettingsCopy.summaryJoin +
                (if (p.httpsFirst) BrowserSettingsCopy.httpsWhenPossible else BrowserSettingsCopy.addressesAsTyped),
    )
}

/** Every section and row of the hub, in the RN screen's order. */
internal fun browserSections(prefs: BrowserPrefsData, hasBookmarks: Boolean): List<BrowserSection> {
    val s = browserSummaries(prefs)
    return listOf(
        BrowserSection(
            BrowserSettingsCopy.groupBrowsing,
            listOf(
                BrowserRow("settings", BrowserSettingsCopy.sectionGeneral, s.general, BrowserRowAction.Open("/settings/browser-general")),
                BrowserRow("grid", BrowserSettingsCopy.sectionStartPage, s.startPage, BrowserRowAction.Open("/settings/browser-start")),
            ),
        ),
        BrowserSection(
            BrowserSettingsCopy.groupPrivacySafety,
            listOf(
                BrowserRow("lock", BrowserSettingsCopy.sectionPrivacy, s.privacy, BrowserRowAction.Open("/settings/browser-privacy")),
                BrowserRow("shield", BrowserSettingsCopy.sectionBlocking, s.blocking, BrowserRowAction.Open("/settings/browser-blocking")),
            ),
        ),
        BrowserSection(
            BrowserSettingsCopy.groupPages,
            listOf(
                BrowserRow("bookmark", BrowserSettingsCopy.bookmarksTitle, action = BrowserRowAction.Open("/browser-bookmarks")),
                BrowserRow("download", BrowserSettingsCopy.importRow, BrowserSettingsCopy.importSubtitle, BrowserRowAction.ImportBookmarks),
                BrowserRow("upload", BrowserSettingsCopy.exportRow, BrowserSettingsCopy.exportSubtitle, BrowserRowAction.ExportBookmarks, enabled = hasBookmarks),
                BrowserRow("clock", BrowserSettingsCopy.historyTitle, action = BrowserRowAction.Open("/browser-history")),
            ),
        ),
        BrowserSection(
            BrowserSettingsCopy.groupMore,
            listOf(
                BrowserRow("interface", BrowserSettingsCopy.sectionExtras, s.more, BrowserRowAction.Open("/settings/browser-more")),
            ),
        ),
    )
}

/**
 * The one line an import ends on: the added bookmarks with their duplicates, or why nothing was
 * added, plus the cap and file-limit tails. Port of the branch in bookmarkTransfer.ts.
 */
internal fun importMessage(added: Int, duplicates: Int, overCap: Int, cap: Int = BOOKMARK_CAP, truncated: Boolean = false): String {
    val tail = if (truncated) BrowserSettingsCopy.fileTooLong(FILE_LINK_LIMIT) else ""
    if (added > 0) return BrowserSettingsCopy.addedMessage(added, duplicates, overCap, cap, if (truncated) FILE_LINK_LIMIT else 0)
    val head = if (overCap > 0) BrowserSettingsCopy.fullMessage(cap) else BrowserSettingsCopy.allThereMessage(duplicates)
    return head + tail
}
