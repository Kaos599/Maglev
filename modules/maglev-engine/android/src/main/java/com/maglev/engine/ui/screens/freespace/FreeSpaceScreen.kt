package com.maglev.engine.ui.screens.freespace

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.FreeSpaceInfo
import com.maglev.engine.ui.data.TransfersStore
import com.maglev.engine.ui.data.freeSpaceOf
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.composeType
import com.maglev.engine.ui.kit.focusRing
import com.maglev.engine.ui.theme.LocalHapticsEnabled
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * What the Free up space screen asks of the host: the engine calls `useMaglevEngine()` gave the
 * RN screen. Each is one engine call, never a second copy of the engine.
 */
internal interface FreeSpaceHost {
    /** `getFreeSpace()`: the raw EngineResult body, or null when the engine did not answer. */
    suspend fun readFreeSpace(): Map<String, Any?>?

    /** `deleteTorrent(id, deleteFiles)`: true when the engine removed it. */
    suspend fun deleteTorrent(id: String, deleteFiles: Boolean): Boolean

    /** `removeDownload(id, deleteFiles)`: true when the engine removed it. */
    suspend fun removeDownload(id: String, deleteFiles: Boolean): Boolean
}

/** How long a removal result stays on screen; the RN notice host has its own timer. */
private const val NOTICE_MS = 4000L

/**
 * Free up space (app/free-space.tsx): free space against the reserve, then finished torrents and
 * finished link downloads, largest first. Sizes come from the engine; an unknown one shows a
 * dash. The list reads the one transfers store and the space answer is mapped by [freeSpaceOf].
 *
 * Divergences from the RN screen: Keep files deletes at once (the RN notice's undo window lives
 * in EngineContext, which is not ported), and the result shows in a line on this screen instead
 * of the global notice host.
 */
@Composable
internal fun FreeSpaceScreen(
    navigation: ComposeNavigation,
    transfers: TransfersStore,
    host: FreeSpaceHost,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val state by transfers.state.collectAsState()
    val rows = remember(state.torrents, state.downloads) { buildFinishedRows(state.torrents, state.downloads) }
    var space by remember { mutableStateOf<FreeSpaceInfo?>(null) }
    var selected by remember { mutableStateOf<Set<String>>(emptySet()) }
    var confirmOpen by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    var noticeIsError by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val buzz = rememberBuzz()

    // Real free space, read again whenever the list changes (a delete frees bytes), as RN does.
    LaunchedEffect(rows.size) {
        // A read that throws is no space at all, as the RN catch leaves it.
        space =
            try {
                freeSpaceOf(host.readFreeSpace())
            } catch (_: Throwable) {
                null
            }
    }
    LaunchedEffect(notice) {
        if (notice != null) {
            delay(NOTICE_MS)
            notice = null
        }
    }

    val free = usableFree(space)
    val reserve = guardReserveOf(space)
    val low = isLow(free, reserve)
    val chosen = selectedRows(rows, selected)

    val remove: (Set<String>, Boolean) -> Unit = { ids, deleteFiles ->
        val picked = selectedRows(rows, ids)
        selected = emptySet()
        if (picked.isNotEmpty()) {
            scope.launch {
                val results =
                    picked.map { row ->
                        try {
                            if (row.kind == FinishedKind.TORRENT) {
                                host.deleteTorrent(row.id, deleteFiles)
                            } else {
                                host.removeDownload(row.id, deleteFiles)
                            }
                        } catch (_: Throwable) {
                            false
                        }
                    }
                val done = results.count { it }
                noticeIsError = done != picked.size
                notice = if (done == picked.size) FreeSpaceCopy.removed(done) else FreeSpaceCopy.removeFailed
            }
        }
    }

    Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        Header(onBack = { navigation.back() })
        Summary(free = free, reserve = reserve, low = low)
        if (low) {
            KitText(
                FreeSpaceCopy.pausedTitle,
                type.body,
                colors.danger,
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = MaglevSpacing.lg)
                    .padding(bottom = MaglevSpacing.sm)
                    .semantics { liveRegion = LiveRegionMode.Polite },
                MaglevTypeSize.md,
            )
        }
        if (rows.isEmpty()) {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                EmptyBlock(icon = "folder", title = FreeSpaceCopy.emptyTitle, body = FreeSpaceCopy.emptyBody)
            }
        } else {
            ListHead(
                all = allSelected(rows, selected),
                onToggleAll = {
                    selected = if (allSelected(rows, selected)) emptySet() else rows.map { it.id }.toSet()
                },
            )
            LazyColumn(
                Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(start = MaglevSpacing.lg, end = MaglevSpacing.lg, bottom = MaglevSpacing.xl),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                items(rows, key = { it.key }) { row ->
                    FinishedRowView(
                        row = row,
                        checked = row.id in selected,
                        onToggle = {
                            buzz(MaglevHaptic.Select)
                            selected = if (row.id in selected) selected - row.id else selected + row.id
                        },
                        onDelete = {
                            selected = setOf(row.id)
                            buzz(MaglevHaptic.Warn)
                            confirmOpen = true
                        },
                    )
                }
            }
        }
        if (notice != null) {
            KitText(
                notice.orEmpty(),
                type.body,
                if (noticeIsError) colors.danger else colors.success,
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm)
                    .semantics { liveRegion = LiveRegionMode.Polite },
                MaglevTypeSize.md,
            )
        }
        if (chosen.isNotEmpty()) {
            BottomBar(
                label = FreeSpaceCopy.removeSelected(chosen.size),
                onPress = {
                    buzz(MaglevHaptic.Warn)
                    confirmOpen = true
                },
            )
        }
    }

    DeleteSheet(
        visible = confirmOpen,
        count = chosen.size,
        bytes = selectedBytes(rows, selected),
        onClose = { confirmOpen = false },
        onConfirm = { deleteFiles ->
            confirmOpen = false
            remove(selected, deleteFiles)
        },
    )
}

// ---------------------------------------------------------------------------------------------
// Chrome
// ---------------------------------------------------------------------------------------------

/** 56 dp header: Back, then the title. Port of the Screen header the RN screen uses. */
@Composable
private fun Header(onBack: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(icon = "back", accessibilityLabel = FreeSpaceCopy.goBack, onPress = onBack)
        KitText(
            FreeSpaceCopy.screenTitle,
            type.heading,
            colors.text,
            Modifier.padding(start = MaglevSpacing.xs).weight(1f).semantics { heading() },
            MaglevTypeSize.xl,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Free now and the reserve, side by side: a card each, equal height, the free value in danger when low. */
@Composable
private fun Summary(free: Long?, reserve: Long?, low: Boolean) {
    Row(
        Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.md),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        Stat(FreeSpaceCopy.freeLabel, bytes = free, danger = low, modifier = Modifier.weight(1f).fillMaxHeight())
        Stat(FreeSpaceCopy.reserveLabel, bytes = reserve, danger = false, modifier = Modifier.weight(1f).fillMaxHeight())
    }
}

@Composable
private fun Stat(label: String, bytes: Long?, danger: Boolean, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Column(
        modifier
            .background(colors.surface, shape)
            .border(1.dp, colors.border, shape)
            .padding(MaglevSpacing.md),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
    ) {
        KitText(label, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
        KitText(
            bytes?.let(::formatBytes) ?: FreeSpaceCopy.unknown,
            type.mono,
            if (danger) colors.danger else colors.text,
            fontSize = MaglevTypeSize.lg,
        )
    }
}

/** "Finished downloads, largest first" and Select all / Select none. */
@Composable
private fun ListHead(all: Boolean, onToggleAll: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(
            FreeSpaceCopy.listTitle,
            type.body,
            colors.textMuted,
            Modifier.weight(1f),
            MaglevTypeSize.sm,
        )
        Button(
            label = if (all) FreeSpaceCopy.selectNone else FreeSpaceCopy.selectAll,
            variant = ButtonVariant.Ghost,
            onPress = onToggleAll,
        )
    }
}

/** The remove bar under the list, one danger button for the whole selection. */
@Composable
private fun BottomBar(label: String, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    Column(Modifier.fillMaxWidth().background(colors.bg)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        Box(Modifier.padding(MaglevSpacing.lg)) {
            Button(label = label, onPress = onPress, variant = ButtonVariant.Danger, icon = "trash", fullWidth = true)
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------

/**
 * One finished transfer as a card: a checkbox row (the whole row toggles) and a trash button
 * beside it that never toggles the selection. The row is one checkbox element labelled
 * "name, size"; its text and box are hidden from the tree.
 */
@Composable
private fun FinishedRowView(
    row: FinishedRow,
    checked: Boolean,
    onToggle: () -> Unit,
    onDelete: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.lg)
    val size = sizeText(row.size)
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clip(shape)
            .background(if (checked) colors.selBg else colors.surface)
            .border(1.dp, if (checked) colors.accent else colors.border, shape),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f)
                .focusRing(shape = shape)
                .toggleable(
                    value = checked,
                    interactionSource = interaction,
                    indication = null,
                    role = Role.Checkbox,
                    onValueChange = { onToggle() },
                )
                .background(if (pressed) colors.surfaceRaised else Color.Transparent)
                .padding(start = MaglevSpacing.lg, end = MaglevSpacing.sm, top = MaglevSpacing.sm, bottom = MaglevSpacing.sm)
                .semantics { contentDescription = "${row.name}, $size" },
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CheckBox(checked)
            Column(Modifier.weight(1f)) {
                KitText(
                    row.name,
                    type.mono,
                    colors.text,
                    Modifier.a11yHidden(),
                    MaglevTypeSize.md,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                KitText(
                    size,
                    type.mono,
                    colors.textMuted,
                    Modifier.padding(top = MaglevSpacing.xs).a11yHidden(),
                    MaglevTypeSize.sm,
                )
            }
        }
        IconButton(
            icon = "trash",
            accessibilityLabel = "${FreeSpaceCopy.removeAction}: ${row.name}",
            onPress = onDelete,
            modifier = Modifier.padding(end = MaglevSpacing.xs),
        )
    }
}

/** The 20 dp checkbox the row draws; the row itself carries the checked state. */
@Composable
private fun CheckBox(checked: Boolean) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.sm)
    Box(
        Modifier
            .size(20.dp)
            .clip(shape)
            .background(if (checked) colors.accent else Color.Transparent)
            .border(1.dp, if (checked) colors.accent else colors.borderStrong, shape)
            .a11yHidden(),
        contentAlignment = Alignment.Center,
    ) {
        if (checked) PixelIcon("check", size = 16.dp, color = colors.onAccent)
    }
}

// ---------------------------------------------------------------------------------------------
// Delete sheet
// ---------------------------------------------------------------------------------------------

/**
 * Remove keeps files (the caller may offer Undo in the RN app) and deleting files asks again,
 * with the size. Port of components/transfers/DeleteSheet.tsx for the parts this screen uses
 * (`noFiles` and `note` belong to other screens).
 *
 * The second step resets when the sheet closes, as the RN effect does: the early return takes
 * the remembered step out of composition.
 */
@Composable
private fun DeleteSheet(
    visible: Boolean,
    count: Int,
    bytes: Long,
    onClose: () -> Unit,
    onConfirm: (deleteFiles: Boolean) -> Unit,
) {
    if (!visible) return
    var confirming by remember { mutableStateOf(false) }
    val size = deleteSheetSize(bytes)
    val buzz = rememberBuzz()
    if (confirming) {
        Sheet(
            visible = true,
            onClose = onClose,
            title = FreeSpaceCopy.deleteTitle(count),
            subtitle = FreeSpaceCopy.deleteSubtitle(size),
            actions = {
                PairRow {
                    PairButton(FreeSpaceCopy.cancel, ButtonVariant.Ghost, onPress = onClose)
                    PairButton(
                        label = size?.let(FreeSpaceCopy::deleteSize) ?: FreeSpaceCopy.deleteFiles,
                        variant = ButtonVariant.Danger,
                        icon = "trash",
                        onPress = { onConfirm(true) },
                    )
                }
            },
            content = {},
        )
    } else {
        Sheet(
            visible = true,
            onClose = onClose,
            title = FreeSpaceCopy.removeTitle(count),
            subtitle = FreeSpaceCopy.removeSubtitle,
            actions = {
                Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    PairRow {
                        PairButton(FreeSpaceCopy.keepFiles, ButtonVariant.Secondary, onPress = { onConfirm(false) })
                        PairButton(
                            label = FreeSpaceCopy.deleteFiles,
                            variant = ButtonVariant.Danger,
                            icon = "trash",
                            onPress = {
                                buzz(MaglevHaptic.Warn)
                                confirming = true
                            },
                        )
                    }
                    Button(
                        label = FreeSpaceCopy.cancel,
                        variant = ButtonVariant.Ghost,
                        fullWidth = true,
                        onPress = onClose,
                    )
                }
            },
            content = {},
        )
    }
}

/** Two actions side by side, each half the width. The RN pair stacks when half is too narrow; this one does not. */
@Composable
private fun PairRow(content: @Composable RowScope.() -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm), content = content)
}

@Composable
private fun RowScope.PairButton(
    label: String,
    variant: ButtonVariant,
    icon: String? = null,
    onPress: () -> Unit,
) {
    Button(
        label = label,
        variant = variant,
        icon = icon,
        fullWidth = true,
        modifier = Modifier.weight(1f),
        onPress = onPress,
    )
}

/**
 * The screen's buzzes, silent when Settings › Vibration is off: Select on a row, Warn before
 * a delete. The verb to platform mapping is the kit's one.
 */
@Composable
private fun rememberBuzz(): (MaglevHaptic) -> Unit {
    val haptics = LocalHapticFeedback.current
    val enabled = LocalHapticsEnabled.current
    return { verb -> if (enabled) haptics.performHapticFeedback(verb.composeType()) }
}
