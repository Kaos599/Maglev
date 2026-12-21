package com.maglev.engine.ui.screens.settings.licenses

import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * Settings › Licenses (app/settings/licenses.tsx): the licence text link, then every
 * dependency with its licence and project page. The rows are the generated [LICENSE_ROWS],
 * grouped by [licenseSections]; links open in the browser, as Linking.openURL does on the RN
 * side.
 */
@Composable
internal fun LicensesScreen(navigation: ComposeNavigation) {
    val uriHandler = LocalUriHandler.current
    val sections = licenseSections(LICENSE_ROWS)
    SettingsPage(title = LicensesCopy.title, onBack = { navigation.back() }) {
        sections.forEach { section ->
            if (section.heading != null) SectionHeader(section.heading)
            SettingsCard {
                if (section.intro != null) {
                    KitText(
                        section.intro,
                        MaglevTheme.type.body,
                        MaglevTheme.colors.text,
                        Modifier.padding(MaglevSpacing.lg),
                        MaglevTypeSize.lg,
                    )
                }
                section.rows.forEach { item ->
                    ListRow(
                        title = item.title,
                        icon = item.icon,
                        value = item.value,
                        // Only a row with a URL is pressable; ListRow then makes it one button with the hint.
                        onPress = openLink(uriHandler, item.url),
                        accessibilityHint = item.hint,
                    )
                }
            }
        }
    }
}

/** The press for a row: opens its URL, or null when the row has none (a plain row). */
private fun openLink(handler: UriHandler, url: String?): (() -> Unit)? {
    if (url == null) return null
    return { handler.openUri(url) }
}
