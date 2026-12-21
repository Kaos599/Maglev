package com.maglev.engine.ui.screens.settings.appearance

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SegmentOption
import com.maglev.engine.ui.kit.SegmentedControl
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * Choose how much a download page shows. The Link | Torrent switch changes only the preview;
 * tapping a card saves at once and the sheet stays open, as in
 * components/settings/DensitySheet.tsx.
 *
 * Divergence from the RN sheet: the preview is the small [DensityThumb] drawing rather than a
 * scaled replica of the real page. The replica is built from ProgressCard, DownloadStats,
 * TorrentStats and CompactLine, none of which are ported yet.
 */
@Composable
internal fun DensitySheet(visible: Boolean, onClose: () -> Unit, value: String, onChange: (String) -> Unit) {
    var kind by rememberSaveable { mutableStateOf("link") }
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Sheet(
        visible = visible,
        onClose = onClose,
        title = InterfaceCopy.downloadPageLook,
        subtitle = InterfaceCopy.densitySubtitle,
        testID = "density-sheet",
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            KitText(InterfaceCopy.previewLabel, type.body, colors.textMuted, fontSize = MaglevTypeSize.base)
            Box(Modifier.weight(1f))
            Box(Modifier.width(188.dp)) {
                SegmentedControl(
                    options = InterfaceCopy.previewKinds.map { SegmentOption(value = it.value, label = it.label) },
                    value = kind,
                    onChange = { kind = it },
                    accessibilityLabel = InterfaceCopy.previewLabel,
                )
            }
        }
        Row(
            Modifier
                .fillMaxWidth()
                .padding(top = MaglevSpacing.md)
                .selectableGroup()
                .semantics { contentDescription = InterfaceCopy.downloadPageLook },
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm + 2.dp),
            verticalAlignment = Alignment.Top,
        ) {
            InterfaceCopy.densityOptions.forEach { option ->
                DensityCard(
                    option = option,
                    selected = option.value == value,
                    onPress = { if (option.value != value) onChange(option.value) },
                    modifier = Modifier.weight(1f),
                )
            }
        }
        // The footnote keeps its height while the Link preview shows, so the sheet doesn't jump.
        KitText(
            InterfaceCopy.densityNote,
            type.body,
            colors.textMuted,
            Modifier
                .padding(top = MaglevSpacing.md)
                .alpha(if (kind == "link") 0f else 1f)
                .then(if (kind == "link") Modifier.clearAndSetSemantics {} else Modifier),
            MaglevTypeSize.md,
        )
    }
}

@Composable
private fun DensityCard(option: DensityOption, selected: Boolean, onPress: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.lg)
    PressableScale(
        onPress = onPress,
        haptic = if (selected) null else MaglevHaptic.Select,
        scaleTo = 0.96f,
        selected = selected,
        role = Role.RadioButton,
        shape = shape,
        modifier = modifier.semantics { contentDescription = densityCardLabel(option, selected) },
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(colors.surface)
                .border(1.dp, if (selected) colors.accent else colors.border, shape)
                .padding(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            DensityThumb(option.value)
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PixelIcon(option.icon, size = 16.dp, color = if (selected) colors.accentText else colors.textMuted)
                KitText(option.name, type.bodyStrong, colors.text, Modifier.weight(1f).a11yHidden(), MaglevTypeSize.xl, maxLines = 1)
                if (selected) PixelIcon("check", size = 16.dp, color = colors.accentText)
            }
            KitText(option.text, type.body, colors.textMuted, Modifier.a11yHidden(), MaglevTypeSize.md)
        }
    }
}

/**
 * The small pixel drawing of a layout, 44 x 32 dp on a 2 dp grid. A card with a muted title bar
 * and a light percent bar on the top line, a progress track with a download-coloured fill, then
 * one short speed line (Compact) or a row of three outlined boxes (Detailed).
 *
 * Every offset and size is a multiple of 2 dp, measured inside the 2 dp outline, exactly as
 * components/settings/DensityThumb.tsx. Hidden from screen readers: the row that holds it
 * carries the words.
 */
@Composable
internal fun DensityThumb(density: String, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val compact = density != "VERBOSE"
    val shape = RoundedCornerShape(3.dp) // design-exception: thumbnail drawing: pixel geometry
    Box(
        modifier
            .size(44.dp, 32.dp)
            .clip(shape)
            .background(colors.surface)
            .border(2.dp, colors.borderStrong, shape)
            .clearAndSetSemantics {},
    ) {
        Box(Modifier.fillMaxSize().padding(2.dp)) {
            Px(2, 2, 12, 2, colors.textMuted)
            Px(28, 2, 8, 2, colors.text)
            Px(2, 8, 36, 2, colors.border)
            Px(2, 8, 16, 2, colors.download)
            if (compact) {
                Px(2, 14, 10, 2, colors.download)
                Px(14, 14, 8, 2, colors.textMuted)
            } else {
                Px(2, 14, 10, 8, Color.Transparent, border = colors.borderStrong)
                Px(14, 14, 10, 8, Color.Transparent, border = colors.borderStrong)
                Px(26, 14, 10, 8, Color.Transparent, border = colors.borderStrong)
            }
        }
    }
}

/** One pixel of a [DensityThumb], at a grid position inside its outline. */
@Composable
private fun BoxScope.Px(x: Int, y: Int, w: Int, h: Int, color: Color, border: Color? = null) {
    Box(
        Modifier
            .offset(x.dp, y.dp)
            .size(w.dp, h.dp)
            .background(color)
            .then(if (border != null) Modifier.border(2.dp, border) else Modifier),
    )
}
