package com.maglev.engine.ui.screens.settings.appearance

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import com.maglev.engine.ui.data.LOCKED_TABS
import com.maglev.engine.ui.data.assistantEnabled
import com.maglev.engine.ui.data.TabId
import com.maglev.engine.ui.data.TabPrefsStore
import com.maglev.engine.ui.data.moveTab
import com.maglev.engine.ui.data.reorderTabs
import com.maglev.engine.ui.data.setTabShown
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlin.math.roundToInt

/** Every row is this tall, so a drag slot is a plain multiple of it (TabsSection.tsx ROW_HEIGHT). */
private val TAB_ROW_HEIGHT = 64.dp

/**
 * Settings › Appearance › Tabs: which tabs show, and their order. Hold a row and drag to
 * reorder, or use Reorder tabs (the accessible path). Applies live.
 *
 * Port of components/tabs/TabsSection.tsx: the same rows, the same saved payload, the same
 * announcements. The React Native row shifts its neighbours with Reanimated; here the shift is
 * an animated offset.
 */
@Composable
internal fun TabsSection(store: TabPrefsStore) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val context = LocalContext.current
    val assistantOn = remember { assistantEnabled(context) }
    val prefs by store.prefs.collectAsState()
    val rows = prefs.order.filter { it != TabId.ASSISTANT || assistantOn }
    var reorderOpen by rememberSaveable { mutableStateOf(false) }

    val haptics = LocalHapticFeedback.current
    val view = LocalView.current
    val density = LocalDensity.current
    val rowHeightPx = with(density) { TAB_ROW_HEIGHT.toPx() }
    var active by remember { mutableIntStateOf(-1) }
    var target by remember { mutableIntStateOf(-1) }
    var dragY by remember { mutableFloatStateOf(0f) }

    fun announce(id: TabId, to: Int) {
        view.announceForAccessibility(InterfaceCopy.movedAnnouncement(tabName(id), to, rows.size))
    }

    fun step(id: TabId, up: Boolean) {
        val from = rows.indexOf(id)
        val to = if (up) from - 1 else from + 1
        store.update { moveTab(it, id, up, rows) }
        if (from >= 0 && to in rows.indices && to != from) announce(id, to)
    }

    Column {
        rows.forEachIndexed { index, id ->
            key(id) {
                val name = tabName(id)
                val locked = id in LOCKED_TABS
                val shown = id !in prefs.hidden
                val lifted = active == index
                val shiftTarget =
                    when {
                        active < 0 -> 0.dp
                        active < target && index in (active + 1)..target -> -TAB_ROW_HEIGHT
                        active > target && index in target until active -> TAB_ROW_HEIGHT
                        else -> 0.dp
                    }
                val shift by animateDpAsState(shiftTarget, label = "tab-shift")
                val dragOffset = with(density) { dragY.toDp() }
                val shape = RoundedCornerShape(MaglevRadius.md)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .zIndex(if (lifted) 1f else 0f)
                        .offset { IntOffset(0, (if (lifted) dragOffset else shift).roundToPx()) }
                        .height(TAB_ROW_HEIGHT)
                        .padding(end = MaglevSpacing.lg)
                        .clip(shape)
                        .background(if (lifted) colors.surfaceRaised else Color.Transparent)
                        .border(1.dp, if (lifted) colors.accent else Color.Transparent, shape)
                        .pointerInput(rows, index) {
                            detectDragGesturesAfterLongPress(
                                onDragStart = {
                                    active = index
                                    target = index
                                    dragY = 0f
                                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                                },
                                onDrag = { change, amount ->
                                    change.consume()
                                    val min = -index * rowHeightPx
                                    val max = (rows.size - 1 - index) * rowHeightPx
                                    dragY = (dragY + amount.y).coerceIn(min, max)
                                    val slot = (index + (dragY / rowHeightPx).roundToInt()).coerceIn(0, rows.size - 1)
                                    if (slot != target) {
                                        target = slot
                                        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    }
                                },
                                onDragEnd = {
                                    val from = active
                                    val to = target
                                    active = -1
                                    target = -1
                                    dragY = 0f
                                    if (from >= 0 && to >= 0 && from != to) {
                                        store.update { reorderTabs(it, rows, from, to) }
                                        announce(rows[from], to)
                                    }
                                },
                                onDragCancel = {
                                    active = -1
                                    target = -1
                                    dragY = 0f
                                },
                            )
                        },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    // The grip: six 3 dp squares. It is the accessible reorder control (drag is not).
                    Box(
                        Modifier
                            .size(MaglevTouch.min)
                            .semantics {
                                contentDescription = InterfaceCopy.reorderGrip(name, index, rows.size)
                                // RN's hint ("Swipe up or down to move") has no Compose 1.7 counterpart;
                                // the adjustable range below is what TalkBack speaks.
                                // RN's adjustable role: TalkBack's swipe up/down steps through the range.
                                progressBarRangeInfo =
                                    ProgressBarRangeInfo(index.toFloat(), 0f..(rows.size - 1).toFloat(), rows.size)
                                setProgress { value ->
                                    val to = value.roundToInt().coerceIn(0, rows.size - 1)
                                    if (to == index) {
                                        false
                                    } else {
                                        step(id, to < index)
                                        true
                                    }
                                }
                                customActions =
                                    listOf(
                                        CustomAccessibilityAction("Move up") {
                                            if (index > 0) {
                                                step(id, true)
                                                true
                                            } else {
                                                false
                                            }
                                        },
                                        CustomAccessibilityAction("Move down") {
                                            if (index < rows.size - 1) {
                                                step(id, false)
                                                true
                                            } else {
                                                false
                                            }
                                        },
                                    )
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            repeat(3) {
                                Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                    repeat(2) { Box(Modifier.size(3.dp).background(colors.textMuted)) }
                                }
                            }
                        }
                    }
                    Column(Modifier.weight(1f)) {
                        KitText(name, type.body, colors.text, fontSize = MaglevTypeSize.lg, maxLines = 1)
                        if (locked) {
                            KitText(
                                InterfaceCopy.tabsAlwaysShown,
                                type.body,
                                colors.textMuted,
                                Modifier.padding(top = 2.dp),
                                MaglevTypeSize.sm,
                            )
                        }
                    }
                    Toggle(
                        value = locked || shown,
                        onValueChange = { on -> store.update { setTabShown(it, id, on) } },
                        accessibilityLabel = InterfaceCopy.showTab(name),
                        disabled = locked,
                    )
                }
            }
        }
        ListRow(
            title = InterfaceCopy.reorderTitle,
            icon = "sort",
            onPress = { reorderOpen = true },
        )
        Column(
            Modifier.padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            Caption(InterfaceCopy.tabsReorderHint)
            Caption(
                if (assistantOn) InterfaceCopy.tabsHint else InterfaceCopy.tabsHint + " " + InterfaceCopy.tabsAssistantNote,
            )
        }
        Sheet(visible = reorderOpen, onClose = { reorderOpen = false }, title = InterfaceCopy.reorderTitle) {
            rows.forEachIndexed { index, id ->
                val name = tabName(id)
                Row(
                    Modifier.fillMaxWidth().heightIn(min = TAB_ROW_HEIGHT),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f).padding(vertical = MaglevSpacing.sm)) {
                        KitText(name, type.body, colors.text, fontSize = MaglevTypeSize.lg)
                        KitText(
                            InterfaceCopy.tabPosition(index + 1, rows.size),
                            type.body,
                            colors.textMuted,
                            Modifier.padding(top = 2.dp),
                            MaglevTypeSize.sm,
                        )
                        if (id in LOCKED_TABS) {
                            KitText(
                                InterfaceCopy.tabsAlwaysShown,
                                type.body,
                                colors.textMuted,
                                Modifier.padding(top = 2.dp),
                                MaglevTypeSize.sm,
                            )
                        }
                    }
                    IconButton(
                        icon = "arrow-up",
                        accessibilityLabel = InterfaceCopy.moveUp(name),
                        onPress = { step(id, true) },
                        disabled = index == 0,
                    )
                    IconButton(
                        icon = "arrow-down",
                        accessibilityLabel = InterfaceCopy.moveDown(name),
                        onPress = { step(id, false) },
                        disabled = index == rows.size - 1,
                    )
                }
            }
        }
    }
}
