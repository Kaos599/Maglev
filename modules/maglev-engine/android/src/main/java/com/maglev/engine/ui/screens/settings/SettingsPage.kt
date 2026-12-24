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
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * A settings sub-screen: a 56 dp header with Back and the title, then a scrolling body with
 * instant-apply content. Port of `SettingsPage` in components/settings/SettingsParts.tsx.
 *
 * The `focus` search param (scroll to a row and highlight it) is handled here once, through
 * [SettingsFocusProvider]: a screen anchors its rows with [FocusAnchor]. An optional [notice]
 * sits under the header, outside the scroll, so a result from a row stays readable.
 */
@Composable
internal fun SettingsPage(
    title: String,
    onBack: () -> Unit,
    notice: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val target = rememberFocusTarget()
    val done = rememberFocusDone()
    Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(icon = "back", accessibilityLabel = "Go back", onPress = onBack)
            KitText(
                title,
                type.heading,
                colors.text,
                Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
                MaglevTypeSize.xl,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        // A page notice stays under the header, outside the scroll: a result from a row must be readable
        // wherever the page was scrolled to.
        notice?.let {
            Column(Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg)) { it() }
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(MaglevSpacing.lg)
                .padding(bottom = MaglevSpacing.xxxl),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
        ) {
            SettingsFocusProvider(target = target, onDone = done) {
                Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg), content = content)
            }
        }
    }
}

/** Small muted explanation under a control. Port of `Caption` in components/settings/SettingsParts.tsx. */
@Composable
internal fun Caption(text: String, modifier: Modifier = Modifier) {
    KitText(text, MaglevTheme.type.body, MaglevTheme.colors.textMuted, modifier, MaglevTypeSize.sm)
}

/** The bold label above a group of choices. Port of the group label inside `ChipGroup`. */
@Composable
internal fun GroupLabel(text: String) {
    KitText(text, MaglevTheme.type.bodyStrong, MaglevTheme.colors.text, fontSize = MaglevTypeSize.base)
}

/** [Caption] under the name the settings screens read it by, with the warning tone when asked. */
@Composable
internal fun SettingsCaption(text: String, modifier: Modifier = Modifier, warning: Boolean = false) {
    val colors = MaglevTheme.colors
    KitText(
        text = text,
        style = MaglevTheme.type.body,
        color = if (warning) colors.warning else colors.textMuted,
        modifier = modifier,
        fontSize = MaglevTypeSize.sm,
    )
}

/** Surface card that groups rows: 1 dp border, no shadow, clipped corners. Port of `Card`. */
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
