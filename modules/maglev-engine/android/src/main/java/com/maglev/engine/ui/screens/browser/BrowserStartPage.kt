package com.maglev.engine.ui.screens.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.hint
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.data.StartBookmark
import com.maglev.engine.ui.data.StartFrequent
import com.maglev.engine.ui.data.StartRecent
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * What a blank tab shows (components/browser/StartPage.tsx): Bookmarks, Frequent sites and Recent
 * pages, or one empty block when there is nothing at all.
 *
 * The sections and their limits are [startSections]' answer; this only draws them. A tile is one
 * button; the long-press bookmark menu is not in this slice.
 */
@Composable
internal fun StartPage(
    sections: StartSections,
    onOpenBookmark: (StartBookmark) -> Unit,
    onOpenFrequent: (StartFrequent) -> Unit,
    onOpenRecent: (StartRecent) -> Unit,
    onOpenBookmarks: () -> Unit,
    onOpenHistory: () -> Unit,
) {
    if (sections.nothing) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            EmptyBlock(icon = "bookmark", title = sections.empty.title, body = sections.empty.body)
        }
        return
    }
    val colors = MaglevTheme.colors
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(MaglevSpacing.lg)
            .padding(bottom = MaglevSpacing.xxxl),
    ) {
        if (sections.showBookmarks) {
            SectionHeader(
                BookmarkCopy.section,
                actionLabel = if (sections.bookmarks.isNotEmpty()) BookmarkCopy.seeAll else null,
                onAction = if (sections.bookmarks.isNotEmpty()) onOpenBookmarks else null,
            )
            if (sections.bookmarks.isEmpty()) {
                KitText(
                    BookmarkCopy.empty.body,
                    MaglevTheme.type.body,
                    colors.textMuted,
                    Modifier.padding(bottom = MaglevSpacing.sm),
                    MaglevTypeSize.sm,
                )
            }
            val tiles = sections.bookmarks.take(START_BOOKMARK_LIMIT)
            Tiles(label = BookmarkCopy.sectionLabel, count = tiles.size) { index ->
                val b = tiles[index]
                Tile(
                    title = b.title,
                    sub = b.host,
                    glyph = siteInitial(b.host),
                    label = if (b.host.isNotEmpty()) "${b.title}, ${b.host}" else b.title,
                    hint = BookmarkCopy.tileHint,
                    onPress = { onOpenBookmark(b) },
                )
            }
        }
        if (sections.frequent.isNotEmpty()) {
            SectionHeader(BookmarkCopy.frequent)
            Tiles(label = BookmarkCopy.frequentLabel, count = sections.frequent.size) { index ->
                val site = sections.frequent[index]
                Tile(
                    title = site.host,
                    glyph = siteInitial(site.host),
                    label = site.host,
                    onPress = { onOpenFrequent(site) },
                )
            }
        }
        if (sections.recent.isNotEmpty()) {
            SectionHeader(BookmarkCopy.recent, actionLabel = BookmarkCopy.seeAll, onAction = onOpenHistory)
            Column(Modifier.semantics { contentDescription = BookmarkCopy.recentLabel }) {
                for (row in sections.recent) {
                    RecentRow(row, onPress = { onOpenRecent(row) })
                }
            }
        }
    }
}

/** Two tiles per row, each half the width, the way the RN grid wraps at 48.5%. */
@Composable
private fun Tiles(label: String, count: Int, tile: @Composable (Int) -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(bottom = MaglevSpacing.sm)
            .semantics { contentDescription = label },
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        for (start in 0 until count step 2) {
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                for (i in start until minOf(start + 2, count)) {
                    Box(Modifier.weight(1f)) { tile(i) }
                }
                // An odd last tile keeps half the width, not the whole row.
                if ((count - start) % 2 == 1) Box(Modifier.weight(1f))
            }
        }
    }
}

/**
 * A bookmark or frequent-site tile: a glyph square, a title and an optional host. One button:
 * its label is the title and host, its hint says a long press has more (the hint is spoken, not
 * drawn), and the inner text is hidden from the tree so it is read once.
 */
@Composable
private fun Tile(
    title: String,
    glyph: String,
    label: String,
    onPress: () -> Unit,
    sub: String? = null,
    hint: String? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    PressableScale(
        onPress = onPress,
        shape = shape,
        role = Role.Button,
        modifier =
            Modifier
                .fillMaxWidth()
                .semantics {
                    contentDescription = label
                    if (hint != null) this.hint = hint
                },
    ) { pressed ->
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .clip(shape)
                .background(if (pressed) colors.surfaceRaised else colors.surface, shape)
                .border(1.dp, colors.border, shape)
                .padding(MaglevSpacing.sm)
                .clearAndSetSemantics {},
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(MaglevTouch.min)
                    .background(colors.bg, RoundedCornerShape(MaglevRadius.sm)),
                contentAlignment = Alignment.Center,
            ) {
                KitText(glyph, type.heading, colors.accentText, fontSize = MaglevTypeSize.xl)
            }
            Column(Modifier.weight(1f)) {
                KitText(title, type.body, colors.text, fontSize = MaglevTypeSize.base, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (sub != null) {
                    KitText(sub, type.mono, colors.textMuted, fontSize = MaglevTypeSize.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** One recent page: its title over its address, one button with a hairline under it. */
@Composable
private fun RecentRow(row: StartRecent, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val title = row.title.ifEmpty { row.host }
    PressableScale(
        onPress = onPress,
        shape = RoundedCornerShape(MaglevRadius.md),
        modifier =
            Modifier
                .fillMaxWidth()
                .semantics { contentDescription = "$title, ${shownAddress(row.url)}" },
    ) { pressed ->
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .background(if (pressed) colors.surfaceRaised else colors.bg)
                .drawBehind {
                    drawLine(colors.border, Offset(0f, size.height), Offset(size.width, size.height), strokeWidth = 1f)
                }
                .padding(vertical = MaglevSpacing.sm)
                .clearAndSetSemantics {},
        ) {
            KitText(title, type.body, colors.text, fontSize = MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
            KitText(shownAddress(row.url), type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
