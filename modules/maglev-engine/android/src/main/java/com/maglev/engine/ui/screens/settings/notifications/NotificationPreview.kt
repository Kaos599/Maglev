package com.maglev.engine.ui.screens.settings.notifications

import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * A small drawn notification shade: the app mark, the real notification words and a bar. Port
 * of components/settings/NotificationPreview.tsx.
 *
 * Static on purpose (nothing moves, so it needs no reduce-motion branch) and hidden from screen
 * readers; the card around it carries the words. [bigOwn] adds one separate big download under
 * the summary.
 *
 * Known divergence: the RN cross-fades the two choices and animates the frame to the chosen
 * height; here the chosen body is drawn directly. The content and every state are the same.
 */
@Composable
internal fun NotificationPreview(kind: String, bigOwn: Boolean = false, sdkInt: Int = Build.VERSION.SDK_INT) {
    val colors = MaglevTheme.colors
    val files = NotificationsCopy.previewFiles
    val shown = previewRowsShown(sdkInt)
    Column(
        Modifier
            .fillMaxWidth()
            // Decorative: the card around it already says everything.
            .clearAndSetSemantics {}
            .background(colors.bg, RoundedCornerShape(MaglevRadius.md))
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
            .padding(MaglevSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs + 2.dp),
    ) {
        if (kind == "each") {
            files.take(2).forEach { file ->
                Notice(
                    title = file.file,
                    text = file.text,
                    pct = file.pct,
                    actions = listOf(NotificationsCopy.previewPause, NotificationsCopy.previewCancel),
                    tight = true,
                )
            }
        } else if (bigOwn) {
            val firstTwo = NotificationsCopy.previewRows.take(2)
            Notice(
                title = NotificationsCopy.previewBigSummaryTitle,
                text = "",
                pct = averagePercent(firstTwo.map { it.pct }),
                actions = summaryActions(),
                rows = previewRows(firstTwo, shown),
            )
            Notice(
                title = files[2].file,
                text = files[2].text,
                pct = files[2].pct,
                actions = listOf(NotificationsCopy.previewPause, NotificationsCopy.previewCancel),
            )
        } else {
            Notice(
                title = NotificationsCopy.previewSummaryTitle,
                text = "",
                pct = averagePercent(NotificationsCopy.previewRows.map { it.pct }),
                actions = summaryActions(),
                rows = previewRows(NotificationsCopy.previewRows, shown),
            )
        }
    }
}

private fun summaryActions(): List<String> = listOf(NotificationsCopy.previewPauseAll, NotificationsCopy.previewStopMaglev)

/** One drawn notification: app line, title, optional text, bar, rows and action words. */
@Composable
private fun Notice(
    title: String,
    text: String,
    pct: Int? = null,
    actions: List<String> = emptyList(),
    rows: List<PreviewRow> = emptyList(),
    tight: Boolean = false,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.sm)
    Column(
        Modifier
            .fillMaxWidth()
            .background(colors.surface, shape)
            .border(1.dp, colors.border, shape)
            .padding(horizontal = MaglevSpacing.sm, vertical = if (tight) MaglevSpacing.xs + 2.dp else MaglevSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(if (tight) 1.dp else 2.dp),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs + 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // The RN draws the brand mark here; the Compose kit has no brand mark yet, so this is its train glyph.
            PixelIcon("transfers", size = 9.dp, color = colors.textFaint)
            KitText(NotificationsCopy.previewAppName, type.body, colors.textFaint, fontSize = MaglevTypeSize.sm)
        }
        KitText(title, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.sm, maxLines = 2)
        if (text.isNotEmpty()) {
            KitText(text, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (pct != null) {
            Box(
                Modifier
                    .padding(top = MaglevSpacing.xs)
                    .fillMaxWidth()
                    .height(4.dp)
                    .clip(RoundedCornerShape(MaglevRadius.pill))
                    .background(colors.border),
            ) {
                Box(
                    Modifier
                        .fillMaxHeight()
                        .fillMaxWidth(pct.coerceIn(0, 100) / 100f)
                        .background(colors.download),
                )
            }
        }
        rows.forEach { row ->
            KitText(previewRowText(row), type.body, colors.textMuted, fontSize = MaglevTypeSize.sm, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (actions.isNotEmpty()) {
            Row(
                Modifier.padding(top = if (tight) 2.dp else MaglevSpacing.xs),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            ) {
                actions.forEach { action ->
                    KitText(action, type.bodyStrong, colors.accentText, fontSize = MaglevTypeSize.sm)
                }
            }
        }
    }
}
