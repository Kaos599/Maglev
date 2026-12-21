package com.maglev.engine.ui.screens.settings.whatsnew

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressFeedback
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * Settings › What's New: the bundled notes for the installed version, one section per heading
 * and one row per change, with the same copy and states as app/settings/whats-new.tsx.
 *
 * The notes come from ReleaseNotesData, generated from the React Native side's own source, so
 * the two screens can never show different notes. No row on this page is in the settings index,
 * so the focus param SettingsPage honours has nothing to highlight here.
 */
@Composable
internal fun WhatsNewScreen(
    navigation: ComposeNavigation,
    version: String,
    notes: Map<String, String> = ReleaseNotesData.notes,
) {
    val sections = remember(version, notes) { parseReleaseNotes(notes[version] ?: "") }
    SettingsPage(title = WhatsNewCopy.releaseNotesFor(version), onBack = navigation::back) {
        if (sections.isEmpty()) {
            EmptyBlock(icon = "about", title = WhatsNewCopy.noneTitle, body = WhatsNewCopy.none)
        } else {
            sections.forEach { section ->
                Column {
                    if (section.title.isNotEmpty()) SectionHeader(section.title)
                    Card {
                        section.items.forEachIndexed { index, item -> NoteRow(item, divider = index > 0) }
                    }
                }
            }
        }
    }
}

/**
 * The sub-screen shell of components/settings/SettingsParts.tsx: a header with Back and the
 * page title, then the scrolling body with the page padding. The shared SettingsPage lands
 * with the settings batch; until then this is the one screen's copy of it.
 */
@Composable
private fun SettingsPage(title: String, onBack: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PressableScale(
                onPress = onBack,
                feedback = PressFeedback.Sink,
                shape = RoundedCornerShape(MaglevRadius.md),
                modifier = Modifier.size(MaglevTouch.min).semantics { contentDescription = "Go back" },
            ) {
                PixelIcon("back", Modifier.align(Alignment.Center), size = 20.dp, color = colors.text)
            }
            KitText(
                title,
                type.heading,
                colors.text,
                Modifier.weight(1f).padding(start = MaglevSpacing.xs).semantics { heading() },
                MaglevTypeSize.xl,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Column(
            Modifier
                .fillMaxWidth()
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(
                    start = MaglevSpacing.lg,
                    end = MaglevSpacing.lg,
                    top = MaglevSpacing.lg,
                    bottom = MaglevSpacing.xxxl,
                ),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
            content = content,
        )
    }
}

/** The surface card that groups rows: surface, a 1 dp border, and the rows' own padding. */
@Composable
private fun Card(content: @Composable ColumnScope.() -> Unit) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.surface)
            .border(1.dp, colors.border, shape)
            .padding(vertical = MaglevSpacing.xs),
        content = content,
    )
}

/** One change: an accent bullet and the text, selectable, with a divider above every row but the first. */
@Composable
private fun NoteRow(text: String, divider: Boolean) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(Modifier.fillMaxWidth()) {
        if (divider) Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            // A small square in the accent colour, centred on the first line. Decorative: the
            // text is the whole accessible content.
            Box(Modifier.padding(top = MaglevSpacing.sm).size(6.dp).background(colors.accent))
            SelectionContainer(Modifier.weight(1f)) {
                // 22 sp line height is the React Native screen's, for the same 15 sp body.
                KitText(text, type.body.copy(lineHeight = 22.sp), colors.text, fontSize = MaglevTypeSize.lg)
            }
        }
    }
}
