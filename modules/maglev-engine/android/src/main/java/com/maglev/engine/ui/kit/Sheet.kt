package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * Bottom sheet: a dialog pinned to the bottom, dismissed by back, the backdrop or its own
 * buttons. Port of components/ui/Sheet.tsx, with the content scrolling inside a sheet that
 * never grows past 85% of the screen.
 *
 * Not ported yet (each is a documented divergence in the kit):
 * - the slide-in/out animation and drag-to-dismiss on the handle; the dialog shows at once;
 * - [onOpened] runs on the first composition rather than when the slide ends (there is no slide);
 * - `returnFocusRef`: Compose's dialog returns focus to the opener by itself;
 * - `subtitleBreakAnywhere`, `stableHeight` and `hideTitle`.
 */
@Composable
internal fun Sheet(
    visible: Boolean,
    onClose: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    testID: String? = null,
    onOpened: (() -> Unit)? = null,
    actions: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    if (!visible) return
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val screen = LocalConfiguration.current.screenHeightDp
    LaunchedEffect(Unit) { onOpened?.invoke() }
    Dialog(
        onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            Modifier
                .fillMaxSize()
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onClose,
                ),
            contentAlignment = Alignment.BottomCenter,
        ) {
            Column(
                modifier
                    .fillMaxWidth()
                    .heightIn(max = (screen * 0.85f).toInt().dp)
                    .clip(RoundedCornerShape(topStart = MaglevRadius.xl, topEnd = MaglevRadius.xl))
                    .background(colors.surface)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = {},
                    )
                    .navigationBarsPadding()
                    .testTagIf(testID),
            ) {
                Column(
                    Modifier.padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.lg),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                ) {
                    Box(
                        Modifier
                            .align(Alignment.CenterHorizontally)
                            .width(40.dp)
                            .height(4.dp)
                            .clip(RoundedCornerShape(MaglevRadius.pill))
                            .background(colors.border),
                    )
                    KitText(title, type.heading, colors.text, fontSize = MaglevTypeSize.xxl)
                    if (subtitle != null) KitText(subtitle, type.mono, colors.textMuted, fontSize = MaglevTypeSize.md)
                }
                Column(
                    Modifier
                        .weight(1f, fill = false)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = MaglevSpacing.xl),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                    content = content,
                )
                if (actions != null) {
                    Box(Modifier.padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.lg)) { actions() }
                }
            }
        }
    }
}

