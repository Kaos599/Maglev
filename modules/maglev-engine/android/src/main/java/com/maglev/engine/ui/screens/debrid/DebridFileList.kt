package com.maglev.engine.ui.screens.debrid

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.triStateToggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SegmentOption
import com.maglev.engine.ui.kit.SegmentedControl
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay

/**
 * The file list of the debrid detail screen, ported from the React Native parts it reads:
 * FilesBar, FilesSortSheet, UpRow, FolderRow, AddFileRow, Checkbox and ArrivalSlide.
 *
 * The browser state lives in the screen; these composables only draw it and report presses.
 */

/** 20 dp box in a 44 dp target; a mixed box is the dash. */
@Composable
internal fun DebridCheckbox(
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    accessibilityLabel: String,
    modifier: Modifier = Modifier,
    mixed: Boolean = false,
    disabled: Boolean = false,
) {
    val colors = MaglevTheme.colors
    val state = if (mixed) ToggleableState.Indeterminate else if (checked) ToggleableState.On else ToggleableState.Off
    Box(
        modifier
            .size(MaglevTouch.min)
            .triStateToggleable(
                state = state,
                enabled = !disabled,
                role = Role.Checkbox,
                onClick = { onChange(!checked) },
            )
            .semantics { contentDescription = accessibilityLabel },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .size(20.dp)
                .alpha(if (disabled) 0.4f else 1f)
                .background(if (state == ToggleableState.Off) androidx.compose.ui.graphics.Color.Transparent else colors.accent, RoundedCornerShape(MaglevRadius.sm))
                .border(
                    1.dp,
                    if (state == ToggleableState.Off) colors.borderStrong else colors.accent,
                    RoundedCornerShape(MaglevRadius.sm),
                ),
            contentAlignment = Alignment.Center,
        ) {
            if (state == ToggleableState.Indeterminate) {
                PixelIcon("minus", size = 16.dp, color = colors.onAccent)
            } else if (state == ToggleableState.On) {
                PixelIcon("check", size = 16.dp, color = colors.onAccent)
            }
        }
    }
}

/** One file of the job: its line download's state, and a tap to its page when it started. */
@Composable
internal fun DebridFileLineRow(
    line: DebridFileLine,
    onOpen: (String) -> Unit,
) {
    ListRow(
        title = line.title,
        subtitle = line.subtitle,
        value = line.value,
        icon = "file",
        disabled = line.disabled,
        onPress =
            line.openId?.let { id ->
                { onOpen(id) }
            },
        modifier = Modifier.padding(bottom = MaglevSpacing.sm),
    )
}

/** The first row inside a folder: ".." goes up one level. */
@Composable
internal fun DebridUpRow(
    parentName: String,
    onPress: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    val line = if (parentName.isNotEmpty()) DebridFolderCopy.backTo(parentName) else DebridFolderCopy.backToAll
    PressableScale(
        onPress = onPress,
        scaleTo = 0.99f,
        shape = shape,
        modifier =
            Modifier
                .padding(bottom = MaglevSpacing.sm)
                .semantics { contentDescription = DebridFolderCopy.upLabel(parentName.ifEmpty { "all files" }) },
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .background(colors.surface, shape)
                .border(1.dp, colors.border, shape)
                .padding(horizontal = MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PixelIcon("back", size = 20.dp, color = colors.textMuted)
            Column(Modifier.weight(1f).heightIn(min = MaglevTouch.min), verticalArrangement = Arrangement.Center) {
                KitText(DebridFolderCopy.upTitle, type.mono, colors.text, fontSize = MaglevTypeSize.md)
                KitText(line, type.mono, colors.textMuted, fontSize = MaglevTypeSize.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** One folder: the box ticks every file inside; the row goes in. */
@Composable
internal fun DebridFolderRow(
    name: String,
    line: String,
    state: TickState,
    onToggle: () -> Unit,
    onPress: () -> Unit,
    accessibilityLabel: String,
    boxLabel: String,
    arrivalIndex: Int? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val skipped = state == TickState.None
    val shape = RoundedCornerShape(MaglevRadius.md)
    DebridArrival(arrivalIndex) {
        Row(
            Modifier
                .padding(bottom = MaglevSpacing.sm)
                .fillMaxWidth()
                .alpha(if (skipped) 0.6f else 1f)
                .background(if (skipped) androidx.compose.ui.graphics.Color.Transparent else colors.surface, shape)
                .border(1.dp, colors.border, shape)
                .padding(start = MaglevSpacing.xs)
                .heightIn(min = 56.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DebridCheckbox(
                checked = state == TickState.All,
                mixed = state == TickState.Some,
                onChange = { onToggle() },
                accessibilityLabel = boxLabel,
            )
            PressableScale(
                onPress = onPress,
                scaleTo = 0.99f,
                shape = shape,
                modifier =
                    Modifier
                        .weight(1f)
                        .heightIn(min = MaglevTouch.min)
                        // Compose 1.7.6 has no hint semantics: the hint joins the label TalkBack reads.
                        .semantics { contentDescription = "$accessibilityLabel. ${DebridFolderCopy.openFolder}" },
            ) {
                Row(
                    Modifier.padding(horizontal = MaglevSpacing.sm, vertical = MaglevSpacing.sm),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    PixelIcon("folder", size = 20.dp, color = if (skipped) colors.textFaint else colors.textMuted)
                    Column(Modifier.weight(1f)) {
                        KitText(name, type.mono, if (skipped) colors.textMuted else colors.text, fontSize = MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        KitText(line, type.mono, colors.textMuted, fontSize = MaglevTypeSize.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    PixelIcon("chevron-right", size = 20.dp, color = colors.textMuted)
                }
            }
        }
    }
}

/** One file in the choose list: box, glyph, name and size (or "Skipped · size"). */
@Composable
internal fun DebridAddFileRow(
    file: TreeFile,
    label: String,
    checked: Boolean,
    onToggle: (Int, Boolean) -> Unit,
    arrivalIndex: Int? = null,
    sizeKnown: Boolean = true,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    // The service may not know a file's size: the row says so rather than show a made-up 0 B.
    val size = if (sizeKnown) formatBytes(file.length) else DebridFolderCopy.sizeUnknown
    val shape = RoundedCornerShape(MaglevRadius.md)
    DebridArrival(arrivalIndex) {
        Row(
            Modifier
                .padding(bottom = MaglevSpacing.sm)
                .fillMaxWidth()
                .alpha(if (checked) 1f else 0.6f)
                .background(if (checked) colors.surface else androidx.compose.ui.graphics.Color.Transparent, shape)
                .border(1.dp, colors.border, shape)
                .padding(start = MaglevSpacing.xs)
                .heightIn(min = 56.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DebridCheckbox(
                checked = checked,
                onChange = { onToggle(file.index, it) },
                accessibilityLabel = "Include $label, $size",
            )
            PressableScale(
                onPress = { onToggle(file.index, !checked) },
                scaleTo = 0.99f,
                shape = shape,
                modifier =
                    Modifier
                        .weight(1f)
                        .heightIn(min = MaglevTouch.min)
                        .semantics { contentDescription = "$label, $size" },
            ) {
                Row(
                    Modifier.padding(horizontal = MaglevSpacing.sm, vertical = MaglevSpacing.sm),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    PixelIcon(fileGlyph(file.path), size = 20.dp, color = if (checked) colors.textMuted else colors.textFaint)
                    Column(Modifier.weight(1f)) {
                        KitText(label, type.mono, if (checked) colors.text else colors.textMuted, fontSize = MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        KitText(if (checked) size else "Skipped · $size", type.mono, colors.textMuted, fontSize = MaglevTypeSize.xs, maxLines = 1)
                    }
                }
            }
        }
    }
}

/**
 * The summary bar over the file list: a box that ticks what is visible, how much is picked, and
 * the search and sort buttons. Port of FilesBar's head and match line.
 */
@Composable
internal fun DebridFilesBar(
    title: String,
    subtitle: String?,
    boxState: TickState,
    boxLabel: String,
    onBox: () -> Unit,
    boxEnabled: Boolean,
    canSearch: Boolean,
    searchOpen: Boolean,
    onToggleSearch: () -> Unit,
    onOpenSort: () -> Unit,
    sortActive: Boolean,
    query: String,
    onQuery: (String) -> Unit,
    matchLine: String?,
    onClearFilter: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(Modifier.padding(horizontal = 1.dp + MaglevSpacing.xs).padding(bottom = MaglevSpacing.xs), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DebridCheckbox(
                checked = boxState == TickState.All,
                mixed = boxState == TickState.Some,
                onChange = { onBox() },
                accessibilityLabel = boxLabel,
                disabled = !boxEnabled,
            )
            if (searchOpen) {
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    TextField(
                        value = query,
                        onValueChange = onQuery,
                        leadingIcon = "search",
                        size = com.maglev.engine.ui.kit.FieldSize.Lg,
                        mono = true,
                        placeholder = DebridFilterCopy.placeholder,
                        accessibilityLabel = DebridFilterCopy.label,
                    )
                }
            } else {
                Column(Modifier.weight(1f).padding(start = 20.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    KitText(title, type.mono, colors.text, fontSize = MaglevTypeSize.md)
                    if (subtitle != null) {
                        KitText(subtitle, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                    }
                }
            }
            if (canSearch) {
                IconButton(
                    icon = if (searchOpen) "close" else "search",
                    accessibilityLabel = if (searchOpen) DebridFolderCopy.closeSearch else DebridFolderCopy.search,
                    onPress = onToggleSearch,
                    selected = searchOpen,
                )
                IconButton(icon = "sort", accessibilityLabel = DebridFolderCopy.sort, onPress = onOpenSort, dot = sortActive)
            }
        }
        if (matchLine != null) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm), verticalAlignment = Alignment.CenterVertically) {
                // RN's accessibilityLiveRegion="polite": the count changes as the query is typed.
                KitText(matchLine, type.mono, colors.textMuted, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }, MaglevTypeSize.sm, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Button(DebridFolderCopy.clear, onPress = onClearFilter, variant = com.maglev.engine.ui.kit.ButtonVariant.Ghost, accessibilityLabel = DebridFolderCopy.clearLabel)
            }
        }
    }
}

/** The sort sheet of a file list: direction, the three keys, then the Show chips. Stays open on a pick. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun DebridFilesSortSheet(
    visible: Boolean,
    onClose: () -> Unit,
    sort: FileSort,
    onSort: (FileSort) -> Unit,
    show: ShowKind?,
    onShow: (ShowKind?) -> Unit,
    counts: FileCounts,
) {
    val kinds = SHOW_KINDS.filter { counts[it] > 0 || show == it }
    Sheet(visible = visible, onClose = onClose, title = DebridFolderCopy.sortTitle) {
        Box(Modifier.padding(bottom = MaglevSpacing.md)) {
            SegmentedControl(
                options =
                    listOf(
                        SegmentOption(false, DebridFolderCopy.ascending),
                        SegmentOption(true, DebridFolderCopy.descending),
                    ),
                value = sort.descending,
                onChange = { onSort(sort.copy(descending = it)) },
            )
        }
        for (key in FileSortKey.values()) {
            ListRow(title = DebridFolderCopy.sortKey(key), selected = sort.key == key, onPress = { onSort(sort.copy(key = key)) })
        }
        if (kinds.isNotEmpty()) {
            // RN's flexWrap chip row.
            FlowRow(
                Modifier.padding(top = MaglevSpacing.md).fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                Chip(label = DebridFolderCopy.all, count = counts.all, selected = show == null, role = ChipRole.Radio, onPress = { onShow(null) })
                for (k in kinds) {
                    Chip(label = DebridFolderCopy.kind(k), count = counts[k], selected = show == k, role = ChipRole.Radio, onPress = { onShow(if (show == k) null else k) })
                }
            }
        }
    }
}

/**
 * One row of an arriving list: 3 hard steps over 150 ms, 20 ms after the row above, for the
 * first rows only. [index] null (not arriving) or past the cap shows the row at once; reduce
 * motion shows it at once too. Port of ArrivalSlide/useArrival.
 */
@Composable
internal fun DebridArrival(
    index: Int?,
    content: @Composable () -> Unit,
) {
    val reduce = rememberReduceMotion()
    val delayMs = if (index != null && index < 20) index * 20 else null
    var started by remember { mutableStateOf(false) }
    val t = remember { Animatable(if (delayMs == null || reduce) 1f else 0f) }
    LaunchedEffect(index) {
        if (delayMs == null || reduce || started) return@LaunchedEffect
        started = true
        delay(delayMs.toLong())
        t.animateTo(1f, tween(150, easing = LinearEasing))
    }
    val k = if (t.value >= 1f) 1f else minOf(1f, kotlin.math.floor(t.value * 3f) / 3f)
    Box(
        Modifier.graphicsLayer {
            alpha = k
            translationX = -12f * (1f - k) * density
        },
    ) { content() }
}
