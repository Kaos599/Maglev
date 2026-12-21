package com.maglev.engine.ui.screens.settings.licenses

import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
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
                    // Only a row with a URL is pressable; ListRow then makes it one button with the hint.
                    val onPress: (() -> Unit)? = item.url?.let { url -> { uriHandler.openUri(url) } }
                    ListRow(
                        title = item.title,
                        icon = item.icon,
                        value = item.value,
                        onPress = onPress,
                        accessibilityHint = item.hint,
                    )
                }
            }
        }
    }
}
