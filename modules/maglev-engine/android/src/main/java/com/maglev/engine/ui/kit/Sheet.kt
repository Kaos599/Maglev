package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * Bottom sheet: a dialog pinned to the bottom, dismissed by back, the backdrop ("Close") or its
 * own buttons. Port of components/ui/Sheet.tsx, with the content scrolling inside a sheet that
 * never grows past 85% of the screen.
 *
 * Not ported yet (each is a documented divergence in the kit):
 * - the slide-in/out animation and drag-to-dismiss on the handle; the dialog shows at once;
 * - [onOpened] runs on the first composition rather than when the slide ends (there is no slide);
 * - the initial TalkBack focus on the title: the dialog keeps focus inside the sheet;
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
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
            // The backdrop is the RN's "Close" button, not an unlabeled clickable.
            Box(
                Modifier
                    .fillMaxSize()
                    .pointerInput(Unit) {
                        detectTapGestures(onTap = { onClose() })
                    }
                    .semantics {
                        contentDescription = "Close"
                        role = Role.Button
                        // The gesture is the touch action; this is the one TalkBack activates.
                        onClick {
                            onClose()
                            true
                        }
                    },
            )
            Column(
                modifier
                    .fillMaxWidth()
                    .heightIn(max = (screen * 0.85f).toInt().dp)
                    .clip(RoundedCornerShape(topStart = MaglevRadius.xl, topEnd = MaglevRadius.xl))
                    .background(colors.surface)
                    // A tap on the sheet surface must not reach the backdrop; this consumes it
                    // without adding a semantics node (an empty clickable would).
                    .pointerInput(Unit) { detectTapGestures(onTap = {}) }
                    .border(
                        1.dp,
                        colors.border,
                        RoundedCornerShape(topStart = MaglevRadius.xl, topEnd = MaglevRadius.xl),
                    )
                    .navigationBarsPadding()
                    .testTagIf(testID),
            ) {
                Column(
                    Modifier.padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.sm),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                ) {
                    Box(
                        Modifier
                            .align(Alignment.CenterHorizontally)
                            .padding(bottom = MaglevSpacing.lg)
                            .width(36.dp)
                            .height(4.dp)
                            .clip(RoundedCornerShape(2.dp)) // design-exception: the 4 dp grabber is a 2 dp radius bar
                            .background(colors.borderStrong),
                    )
                    KitText(
                        title,
                        type.bodyStrong,
                        colors.text,
                        Modifier.semantics { heading() },
                        MaglevTypeSize.xl,
                    )
                    if (subtitle != null) {
                        KitText(
                            subtitle,
                            type.body,
                            colors.textMuted,
                            Modifier.padding(top = MaglevSpacing.xs),
                            MaglevTypeSize.md,
                        )
                    }
                }
                Column(
                    Modifier
                        .weight(1f, fill = false)
                        .padding(top = MaglevSpacing.lg)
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
