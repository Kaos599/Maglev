package com.maglev.engine.ui.screens.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The Settings sub-screen shell: a 56 dp header with Back and the page title, then one scrolling
 * body with the page's padding and gap. Port of components/settings/SettingsParts.tsx.
 *
 * The React Native page also scrolls a search result into view and highlights its row
 * (`SettingsFocusProvider`); that belongs to the Settings search port, which the Compose layer
 * does not have yet, so a `focus` param is ignored here.
 */
@Composable
internal fun SettingsPage(
    title: String,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton("back", "Go back", onPress = onBack)
            KitText(
                text = title,
                style = type.heading,
                color = colors.text,
                modifier = Modifier.padding(start = MaglevSpacing.xs).semantics { heading() },
                fontSize = MaglevTypeSize.xl,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(start = MaglevSpacing.lg, end = MaglevSpacing.lg, top = MaglevSpacing.lg, bottom = MaglevSpacing.xxxl),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
            content = content,
        )
    }
}

/** Surface card that groups rows. Same look as the React Native Card. */
@Composable
internal fun SettingsCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Column(
        modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.surface)
            .border(1.dp, colors.border, shape)
            .padding(vertical = MaglevSpacing.xs),
        content = content,
    )
}

/** A SectionHeader, then the section's cards (and an optional caption under them). */
@Composable
internal fun SettingsSection(
    title: String,
    caption: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        SectionHeader(title)
        content()
        if (caption != null) SettingsCaption(caption)
    }
}

/** Small muted explanation under a control. */
@Composable
internal fun SettingsCaption(text: String, warning: Boolean = false) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    KitText(
        text = text,
        style = type.body,
        color = if (warning) colors.warning else colors.textMuted,
        fontSize = MaglevTypeSize.sm,
    )
}
