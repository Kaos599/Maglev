package com.maglev.engine.ui.screens.search

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitMotion
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.LoadingDots
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * One search result: the kind tile, the name, size / seeders / peers, age and sources, a risky
 * warning and the add control. Port of components/search/ResultRow.tsx with the same copy and
 * the same states (added, adding, low share dimmed).
 *
 * The whole card is one press target that opens the preview; the trailing controls sit over it
 * as siblings, so each keeps its own target. A press only tints the card's content area, since
 * the kit's Pressable reports its state to its own content.
 */
@Composable
internal fun SearchResultRow(
    result: SearchResult,
    added: Boolean,
    onOpen: () -> Unit,
    onAdd: () -> Unit,
    modifier: Modifier = Modifier,
    busy: Boolean = false,
    risky: List<String>? = null,
    nameLines: Int = 2,
    onFollow: (() -> Unit)? = null,
    sourceName: (String) -> String = { it },
    now: Long = System.currentTimeMillis(),
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val density = LocalDensity.current
    val width = LocalConfiguration.current.screenWidthDp
    // useNarrowText: under 270 dp per unit of font size the counts wrap instead of running under Add.
    val narrow = width > 0 && width / maxOf(1f, density.fontScale) < 270f
    val size = if (result.sizeBytes != null && result.sizeBytes != 0L) formatBytes(result.sizeBytes) else "—"
    val kind = mediaKind(result.category, result.name)
    val seeders = result.seeders
    val leechers = result.leechers
    val seedWords = if (seeders == null) SearchCopy.seedersUnknown else SearchCopy.seeding(grouped(seeders))
    val leechWords = if (leechers == null) SearchCopy.leechersUnknown else SearchCopy.downloading(grouped(leechers))
    val age = formatAgeLong(result.publishedAt, now)
    val via = result.sources.joinToString(" · ") { sourceName(it) }
    val label =
        "${mediaWord(kind)}, $size, $seedWords, $leechWords" +
            (if (age.isNotEmpty()) ", ${SearchCopy.uploaded(age)}" else "") +
            ", ${SearchCopy.via(via)}"
    val badge = sharingBadge(seeders)
    val dim = isLowShare(seeders) && !added
    val shape = RoundedCornerShape(MaglevRadius.md)
    val trailingWidth = if (onFollow != null) MaglevTouch.min * 2f else MaglevTouch.min

    Box(modifier.fillMaxWidth()) {
        PressableScale(
            onPress = onOpen,
            shape = shape,
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = "${result.name}. $label. ${SearchCopy.showDetails}" },
        ) { pressed ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 72.dp)
                    .alpha(if (dim) 0.6f else 1f)
                    .background(if (pressed) colors.surfaceRaised else colors.surface, shape)
                    .border(1.dp, if (pressed) colors.borderStrong else colors.border, shape)
                    .padding(start = MaglevSpacing.md, end = MaglevSpacing.sm, top = MaglevSpacing.md, bottom = MaglevSpacing.md)
                    .a11yHidden(),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier
                        .size(36.dp)
                        .background(colors.surfaceRaised, RoundedCornerShape(MaglevRadius.sm))
                        .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm)),
                    contentAlignment = Alignment.Center,
                ) {
                    PixelIcon(mediaIcon(kind), size = 20.dp, color = colors.text)
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                    KitText(
                        result.name,
                        type.mono,
                        colors.text,
                        fontSize = MaglevTypeSize.md,
                        maxLines = if (nameLines == 0) Int.MAX_VALUE else nameLines,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (!narrow) {
                            KitText(size, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                        }
                        Stat("upload", if (seeders == null) "—" else grouped(seeders), colors.accentText)
                        Stat("download", if (leechers == null) "—" else grouped(leechers), colors.textMuted)
                        if (narrow) KitText(size, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                    }
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (age.isNotEmpty()) Stat("clock", age, colors.textMuted)
                        KitText(
                            if (age.isNotEmpty() && !narrow) "· $via" else via,
                            type.body,
                            colors.textMuted,
                            fontSize = MaglevTypeSize.xs,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    if (badge != null) {
                        Box(
                            Modifier
                                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm))
                                .padding(horizontal = MaglevSpacing.sm, vertical = 2.dp),
                        ) {
                            KitText(badge, type.body, colors.textMuted, fontSize = MaglevTypeSize.xs)
                        }
                    }
                    if (risky != null) {
                        Row(
                            Modifier.semantics(mergeDescendants = true) { contentDescription = SearchCopy.risky(risky.joinToString(", ")) },
                            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            PixelIcon("warning", size = 16.dp, color = colors.warning)
                            KitText(
                                SearchCopy.risky(risky.joinToString(", ")),
                                type.body,
                                colors.warning,
                                fontSize = MaglevTypeSize.sm,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                Spacer(Modifier.width(trailingWidth))
            }
        }
        Row(
            Modifier.align(Alignment.CenterEnd).padding(end = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onFollow != null) {
                onFollow.let { follow ->
                    IconButton("bell", SearchCopy.follow(result.name), follow, size = 20.dp, color = colors.textMuted)
                }
            }
            when {
                added -> IconButton("check", SearchCopy.added(result.name), {}, size = 20.dp, color = colors.accentText, disabled = true)
                busy -> Box(
                    Modifier
                        .size(MaglevTouch.min)
                        .semantics {
                            contentDescription = SearchCopy.adding(result.name)
                            stateDescription = "Busy"
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    LoadingDots(colors.download)
                }
                else -> IconButton("download", SearchCopy.add(result.name), onAdd, size = 20.dp, color = colors.accentText)
            }
        }
    }
}

/** A small icon and its value: the counts and the age. */
@Composable
private fun Stat(icon: String, value: String, color: Color) {
    Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs), verticalAlignment = Alignment.CenterVertically) {
        PixelIcon(icon, size = 16.dp, color = color)
        KitText(value, MaglevTheme.type.mono, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
    }
}

/**
 * Static placeholder rows shaped like a result: name, size / seeds / peers, a via line, an add
 * slot. They fade in once and hold still: no shimmer, no pulse. Port of SkeletonRows.tsx.
 */
@Composable
internal fun SkeletonRows(count: Int = SKELETON_FIRST_COUNT, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val reduce = rememberReduceMotion()
    val enter = remember { Animatable(if (reduce) 1f else 0f) }
    LaunchedEffect(Unit) {
        if (!reduce) enter.animateTo(1f, tween(KitMotion.focus, easing = FastOutSlowInEasing))
    }
    val widths = listOf(0.86f, 0.72f, 0.58f)
    Column(
        modifier
            .alpha(enter.value)
            .semantics {
                liveRegion = LiveRegionMode.Polite
                contentDescription = SearchCopy.loading
            },
    ) {
        repeat(count) { i ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 72.dp)
                    .padding(vertical = MaglevSpacing.md, horizontal = MaglevSpacing.lg)
                    .background(colors.surface, RoundedCornerShape(MaglevRadius.md))
                    .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                    .a11yHidden(),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Bar(Modifier.fillMaxWidth(widths[i % widths.size]).height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                        repeat(3) { Bar(Modifier.width(44.dp).height(10.dp)) }
                    }
                    Bar(Modifier.fillMaxWidth(0.36f).height(8.dp))
                }
                Bar(Modifier.size(MaglevTouch.min))
            }
        }
    }
}

@Composable
private fun Bar(modifier: Modifier) {
    Box(modifier.background(MaglevTheme.colors.surfaceRaised, RoundedCornerShape(3.dp)))
}

/**
 * The one non-result row: N sources need a quick check. Fix starts the walk through them,
 * close hides the line for a day. Port of the fix banner in search.tsx.
 */
@Composable
internal fun FixHintBanner(needsCheck: Int, onFix: (() -> Unit)?, onDismiss: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val line = SearchCopy.fixLine(needsCheck)
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .background(colors.surface, RoundedCornerShape(MaglevRadius.md))
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
            .padding(start = MaglevSpacing.md, end = MaglevSpacing.xs, top = MaglevSpacing.sm, bottom = MaglevSpacing.sm),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(36.dp)
                .border(1.dp, colors.accent, RoundedCornerShape(MaglevRadius.sm))
                .a11yHidden(),
            contentAlignment = Alignment.Center,
        ) {
            KitText("?", type.monoBold, colors.accentText, fontSize = MaglevTypeSize.base)
        }
        Column(
            Modifier
                .weight(1f)
                .semantics(mergeDescendants = true) { contentDescription = line },
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            KitText(SearchCopy.fixTitle(needsCheck), type.bodyStrong, colors.text, fontSize = MaglevTypeSize.md)
            KitText(SearchCopy.fixBody, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
        }
        if (onFix != null) {
            Button(SearchCopy.fix, onFix, variant = ButtonVariant.Ghost, accessibilityLabel = SearchCopy.fixLabel)
        }
        IconButton("close", SearchCopy.dismiss, onDismiss, size = 16.dp)
    }
}

/**
 * The size filter in use, above the results. It is a 44 dp target and pressing it removes the
 * filter. Port of SizeFilterChip.tsx.
 */
@Composable
internal fun SizeFilterChip(filter: SizeFilter, onRemove: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val label = sizeLabel(filter)
    PressableScale(
        onPress = onRemove,
        shape = RoundedCornerShape(MaglevRadius.pill),
        modifier =
            modifier.semantics {
                contentDescription = SearchCopy.removeSizeFilter
                stateDescription = label
            },
    ) {
        Row(
            Modifier
                .heightIn(min = MaglevTouch.min)
                .background(colors.accent.copy(alpha = 0.15f), RoundedCornerShape(MaglevRadius.pill))
                .border(1.dp, colors.accent, RoundedCornerShape(MaglevRadius.pill))
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            KitText(label, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
            PixelIcon("close", size = 16.dp, color = colors.text)
        }
    }
}
