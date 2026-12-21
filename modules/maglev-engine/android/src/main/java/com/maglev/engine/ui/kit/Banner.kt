package com.maglev.engine.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * An inline notice: a title, an optional body, and an optional action or dismiss. Port of
 * components/ui/Banner.tsx.
 *
 * A short title with one button and no body is one row; [actionBeside] keeps the button beside a
 * body. If the title needs more than two lines beside the button (or the body more than three),
 * the button drops under the text and stays there. [floating] gives a tinted banner a solid
 * backing over a page, [compact] is the one-line snackbar form, and [neutral] is already a card.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Banner(
    title: String,
    modifier: Modifier = Modifier,
    tone: BannerTone = BannerTone.Info,
    body: String? = null,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    onDismiss: (() -> Unit)? = null,
    extraAction: (@Composable () -> Unit)? = null,
    actionBeside: Boolean = false,
    floating: Boolean = false,
    compact: Boolean = false,
    testID: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val fontScale = LocalDensity.current.fontScale
    val tint =
        when (tone) {
            BannerTone.Info -> colors.download
            BannerTone.Warning -> colors.warning
            BannerTone.Danger -> colors.danger
            BannerTone.Success -> colors.success
            BannerTone.Neutral -> colors.textMuted
        }
    val fill = if (tone == BannerTone.Neutral) colors.surface else tint.copy(alpha = 0.1f)
    val stroke = if (tone == BannerTone.Neutral) colors.border else tint.copy(alpha = 0.4f)
    val hasAction = actionLabel != null && onAction != null
    val textKey = if (body != null) "$title\n$body" else title
    var stackedKey by remember { mutableStateOf<String?>(null) }
    val inline =
        bannerInline(
            hasAction = hasAction,
            hasBody = body != null,
            actionBeside = actionBeside,
            hasExtraAction = extraAction != null,
            titleLength = title.length,
            stacked = stackedKey == textKey,
        )
    val actionRow = !inline && (hasAction || extraAction != null)
    val shape = RoundedCornerShape(MaglevRadius.md)
    val live = if (tone == BannerTone.Danger) LiveRegionMode.Assertive else LiveRegionMode.Polite
    val semantics =
        Modifier.semantics {
            liveRegion = live
        }

    if (compact) {
        // The action stays beside the title until the title needs a third line; a large font puts
        // it under the title at once (Android stores 1.3 as 1.2999999, so the test leaves room).
        val stacked = hasAction && (fontScale >= 1.29f || stackedKey == textKey)
        Column(
            modifier =
                modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .background(fill, shape)
                    .border(1.dp, stroke, shape)
                    .then(if (floating && tone != BannerTone.Neutral) Modifier.background(colors.surface, shape) else Modifier)
                    .padding(start = MaglevSpacing.lg, end = MaglevSpacing.xs, top = MaglevSpacing.xs, bottom = MaglevSpacing.xs)
                    .then(semantics)
                    .testTagIf(testID),
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                KitText(
                    title,
                    type.bodyStrong,
                    colors.text,
                    Modifier.weight(1f),
                    MaglevTypeSize.base,
                    maxLines = if (hasAction) Int.MAX_VALUE else 2,
                    onTextLayout = {
                        if (hasAction && !stacked && it.lineCount > BANNER_INLINE_MAX_LINES) stackedKey = textKey
                    },
                )
                if (!stacked && hasAction && actionLabel != null && onAction != null) {
                    Button(actionLabel, onAction, variant = ButtonVariant.Ghost)
                }
                if (onDismiss != null) {
                    IconButton("close", "Dismiss", onDismiss, size = 16.dp)
                }
            }
            if (stacked && hasAction && actionLabel != null && onAction != null) {
                Box(Modifier.padding(top = MaglevSpacing.xs)) {
                    Button(actionLabel, onAction, variant = ButtonVariant.Ghost)
                }
            }
        }
        return
    }

    val oneRow = body == null && !actionRow && (inline || onDismiss != null)
    val card: @Composable () -> Unit = {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .background(fill, shape)
                    .border(1.dp, stroke, shape)
                    .padding(
                        start = MaglevSpacing.lg,
                        end = MaglevSpacing.lg,
                        top = if (oneRow) MaglevSpacing.md else MaglevSpacing.lg,
                        bottom = if (oneRow) MaglevSpacing.md else MaglevSpacing.lg,
                    )
                    .semantics {
                        liveRegion = live
                    }
                    .testTagIf(testID),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = if (oneRow || (inline && body != null)) Alignment.CenterVertically else Alignment.Top,
        ) {
            Box(Modifier.padding(top = 1.dp)) {
                PixelIcon(bannerIcon(tone), size = 20.dp, color = tint)
            }
            Column(Modifier.weight(1f)) {
                KitText(
                    title,
                    type.bodyStrong,
                    colors.text,
                    fontSize = MaglevTypeSize.base,
                    onTextLayout = {
                        if (inline && it.lineCount > BANNER_INLINE_MAX_LINES) stackedKey = textKey
                    },
                )
                if (body != null) {
                    KitText(
                        body,
                        type.body,
                        colors.textMuted,
                        Modifier.padding(top = 2.dp),
                        MaglevTypeSize.md,
                        onTextLayout = {
                            if (inline && it.lineCount > BANNER_BESIDE_MAX_BODY_LINES) stackedKey = textKey
                        },
                    )
                }
                if (actionRow) {
                    FlowRow(
                        Modifier.padding(top = MaglevSpacing.md),
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    ) {
                        if (hasAction && actionLabel != null && onAction != null) {
                            Button(actionLabel, onAction, variant = ButtonVariant.Secondary)
                        }
                        extraAction?.invoke()
                    }
                }
            }
            if (inline && hasAction && actionLabel != null && onAction != null) {
                Button(actionLabel, onAction, variant = ButtonVariant.Secondary)
            }
            if (onDismiss != null) {
                IconButton("close", "Dismiss", onDismiss, size = 16.dp)
            }
        }
    }
    if (floating && tone != BannerTone.Neutral) {
        Box(Modifier.background(colors.surface, shape)) { card() }
    } else {
        card()
    }
}
