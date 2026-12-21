package com.maglev.engine.ui.kit

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * A group label with an optional action on the right ("See all"). Port of
 * components/ui/SectionHeader.tsx; the action keeps a 44 dp target (RN widens a 20 dp label
 * with hitSlop, which Compose cannot do).
 */
@Composable
internal fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = 44.dp)
                .padding(horizontal = MaglevSpacing.lg),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(
            title,
            type.bodyStrong,
            colors.textMuted,
            Modifier.semantics { heading() },
            MaglevTypeSize.sm,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (trailing != null) {
            Box(Modifier.padding(start = MaglevSpacing.sm)) { trailing() }
        }
        Spacer(Modifier.weight(1f))
        if (actionLabel != null && onAction != null) {
            PressableScale(
                onPress = onAction,
                shape = RoundedCornerShape(MaglevRadius.sm),
                modifier = Modifier.widthIn(min = MaglevTouch.min),
            ) {
                Row(Modifier.heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                    KitText(actionLabel, type.bodyStrong, colors.accentText, fontSize = MaglevTypeSize.sm)
                }
            }
        }
    }
}
