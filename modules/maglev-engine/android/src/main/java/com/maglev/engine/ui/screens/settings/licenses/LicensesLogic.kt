package com.maglev.engine.ui.screens.settings.licenses

/**
 * The pure decisions of Settings › Licenses, kept out of the composable so JUnit can check
 * them: how the generated rows split into the page's two cards and what each row opens.
 *
 * The React Native page draws one card with the intro and the licence text link, then
 * "Built with" and a card with every dependency. There is no search and no further grouping in
 * it, so none is added here: the list keeps the generated order.
 */

/** One row the page draws: what it says and what pressing it opens. */
internal data class LicenseItem(
    val title: String,
    val value: String? = null,
    val url: String? = null,
    val hint: String? = null,
    val icon: String? = null,
)

/** One card of the page, with the heading drawn above it (only "Built with" has one). */
internal data class LicenseSection(
    val heading: String?,
    /** The paragraph above the rows; only the intro card has one. */
    val intro: String? = null,
    val rows: List<LicenseItem>,
)

/** The URL a row opens, or null when it has none: that row is plain text, not a button. */
internal fun licenseUrl(url: String): String? = url.takeIf { it.isNotBlank() }

/** What a row with this URL says when pressed; a row that opens nothing says nothing. */
internal fun licenseHint(url: String): String? = if (licenseUrl(url) == null) null else LicensesCopy.rowHint

/** One generated row as the list draws it: name, licence value, and its page when it has one. */
internal fun licenseItem(row: LicenseRow): LicenseItem {
    val url = licenseUrl(row.url)
    return LicenseItem(title = row.name, value = row.license, url = url, hint = licenseHint(row.url))
}

/**
 * The page grouped as the two cards the React Native screen draws, in its order: the intro
 * card (the paragraph and the licence text link), then every dependency under "Built with".
 * Every generated row appears exactly once, in the generated order.
 */
internal fun licenseSections(rows: List<LicenseRow>): List<LicenseSection> =
    listOf(
        LicenseSection(
            heading = null,
            intro = LicensesCopy.intro,
            rows = listOf(
                LicenseItem(
                    title = LicensesCopy.read,
                    url = LicensesCopy.licenseUrl,
                    hint = LicensesCopy.readHint,
                    icon = "file",
                ),
            ),
        ),
        LicenseSection(heading = LicensesCopy.builtWith, rows = rows.map(::licenseItem)),
    )
