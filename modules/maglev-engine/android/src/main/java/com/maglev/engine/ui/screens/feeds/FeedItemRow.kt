package com.maglev.engine.ui.screens.feeds

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.data.FeedItem
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitMotion
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * One feed item, the Compose port of components/feeds/FeedItemRow.tsx: the title (two
 * lines), the New tag, the meta line (size, age, feed name, or that there is no torrent
 * link) and one 44 dp action that adds it or shows it was added.
 */
@Composable
internal fun FeedItemRow(
    item: FeedItem,
    feedName: String,
    isNew: Boolean,
    added: Boolean,
    busy: Boolean,
    now: Long,
    onAdd: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    val hasSource = item.source != null
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 72.dp)
            .padding(bottom = MaglevSpacing.sm)
            .clip(shape)
            .background(colors.surface)
            .border(1.dp, colors.border, shape)
            .padding(start = MaglevSpacing.lg, end = MaglevSpacing.sm, top = MaglevSpacing.md, bottom = MaglevSpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(
            Modifier.weight(1f).padding(end = MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            KitText(
                item.title,
                type.bodyStrong,
                colors.text,
                fontSize = MaglevTypeSize.base,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (isNew) KitText(FeedsCopy.newTag, type.bodyStrong, colors.accentText, fontSize = MaglevTypeSize.xs)
            KitText(
                FeedsLogic.metaLine(item.sizeBytes, item.publishedAt, feedName, hasSource, now),
                type.body,
                colors.textMuted,
                fontSize = MaglevTypeSize.sm,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (added) {
            IconButton("check", FeedsCopy.addedLabel(item.title), onPress = {}, color = colors.success, disabled = true)
        } else {
            IconButton(
                icon = "download",
                accessibilityLabel = if (hasSource) FeedsCopy.addLabel(item.title) else FeedsCopy.noSourceLabel(item.title),
                onPress = onAdd,
                color = colors.accentText,
                disabled = !hasSource || busy,
            )
        }
    }
}

/** The row widths the skeleton cycles through, as SkeletonRows.tsx does. */
private val NAME_WIDTHS = listOf(0.86f, 0.72f, 0.58f)

/**
 * Static placeholder rows shaped like [FeedItemRow], the port of components/search/SkeletonRows.tsx:
 * they fade in once (unless the system asks for less motion) and then hold still. The whole block
 * is one "Loading" announcement; the bars themselves are not in the accessibility tree.
 */
@Composable
internal fun SkeletonRows(count: Int = 5) {
    val colors = MaglevTheme.colors
    val reduce = rememberReduceMotion()
    var shown by remember { mutableStateOf(reduce) }
    LaunchedEffect(Unit) { shown = true }
    val alpha by animateFloatAsState(if (shown) 1f else 0f, tween(KitMotion.focus), label = "skeleton")
    val shape = RoundedCornerShape(MaglevRadius.md)
    Column(
        Modifier
            .semantics(mergeDescendants = true) {
                contentDescription = FeedsCopy.loading
                liveRegion = LiveRegionMode.Polite
            }
            .graphicsLayer { this.alpha = alpha },
    ) {
        repeat(count) { index ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 72.dp)
                    .padding(bottom = MaglevSpacing.sm)
                    .clip(shape)
                    .background(colors.surface)
                    .border(1.dp, colors.border, shape)
                    .padding(start = MaglevSpacing.lg, end = MaglevSpacing.sm, top = MaglevSpacing.md, bottom = MaglevSpacing.md)
                    .clearAndSetSemantics {},
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Box(
                        Modifier
                            .fillMaxWidth(NAME_WIDTHS[index % NAME_WIDTHS.size])
                            .height(12.dp) // design-exception: skeleton bar 12 px tall, radius must stay under half the height
                            .clip(RoundedCornerShape(3.dp))
                            .background(colors.surfaceRaised),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                        repeat(3) {
                            Box(
                                Modifier
                                    .size(44.dp, 10.dp) // design-exception: skeleton bar 10 px tall, radius must stay under half the height
                                    .clip(RoundedCornerShape(3.dp))
                                    .background(colors.surfaceRaised),
                            )
                        }
                    }
                    Box(
                        Modifier
                            .fillMaxWidth(0.36f)
                            .height(8.dp) // design-exception: skeleton bar 8 px tall, radius must stay under half the height
                            .clip(RoundedCornerShape(3.dp))
                            .background(colors.surfaceRaised),
                    )
                }
                Box(
                    Modifier
                        .padding(start = MaglevSpacing.sm)
                        .size(MaglevTouch.min)
                        .clip(shape)
                        .background(colors.surfaceRaised),
                )
            }
        }
    }
}
