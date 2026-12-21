package com.maglev.engine.ui.screens.browser.history

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import com.maglev.engine.browser.TabStates
import com.maglev.engine.ui.data.HISTORY_RANGES
import com.maglev.engine.ui.data.HistoryRange
import com.maglev.engine.ui.data.HistoryStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.theme.LocalHapticsEnabled
import com.maglev.engine.ui.theme.MaglevSpacing
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Choosing, then Clearing, then Done or Failed (ClearHistorySheet.tsx Phase). */
internal enum class ClearPhase { CHOOSING, CLEARING, FAILED }

/**
 * Clear history, the range mode the History screen opens (components/browser/ClearHistorySheet.tsx):
 * pick how far back, Clear, Cancel; a failure shows its banner and turns Clear into Retry.
 * The browsing-data mode belongs to the browser's own settings sheet, not this screen.
 *
 * Clearing the history also drops the slept tabs' saved page states: their back/forward lists
 * must not bring a cleared page back (the RN calls clearTabStates for the same reason).
 */
@Composable
internal fun ClearHistorySheet(
    visible: Boolean,
    onClose: () -> Unit,
    history: HistoryStore,
    onCleared: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val hapticsEnabled = LocalHapticsEnabled.current
    fun buzz(haptic: HapticFeedbackType) {
        if (hapticsEnabled) haptics.performHapticFeedback(haptic)
    }

    var phase by remember { mutableStateOf(ClearPhase.CHOOSING) }
    var range by remember { mutableStateOf<HistoryRange?>(null) }
    val busy = phase == ClearPhase.CLEARING
    val chosen = range != null

    // Every opening starts at Choosing, with nothing picked.
    LaunchedEffect(visible) {
        if (!visible) return@LaunchedEffect
        phase = ClearPhase.CHOOSING
        range = null
    }

    fun run() {
        val picked = range ?: return
        if (busy) return
        buzz(HapticFeedbackType.TextHandleMove)
        phase = ClearPhase.CLEARING
        scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    history.clearRange(picked)
                    TabStates.clear()
                }
                buzz(HapticFeedbackType.LongPress)
                phase = ClearPhase.CHOOSING
                onCleared()
                onClose()
            } catch (_: Throwable) {
                buzz(HapticFeedbackType.LongPress)
                phase = ClearPhase.FAILED
            }
        }
    }

    Sheet(
        visible = visible,
        onClose = { if (!busy) onClose() },
        title = HistoryCopy.Sheet.rangeTitle,
        subtitle = HistoryCopy.Sheet.rangeSubtitle,
        actions = {
            // ButtonPair: the main action first in code sits on the right; Cancel goes on the left.
            // traversalIndex keeps Clear first for a screen reader, as the RN tree has it.
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(
                    HistoryCopy.Sheet.cancel,
                    onPress = onClose,
                    modifier = Modifier.weight(1f).semantics { traversalIndex = 1f },
                    variant = ButtonVariant.Ghost,
                    fullWidth = true,
                    compact = true,
                    disabled = busy,
                )
                Button(
                    if (phase == ClearPhase.FAILED) HistoryCopy.Sheet.retry else HistoryCopy.Sheet.clear,
                    onPress = ::run,
                    modifier = Modifier.weight(1f).semantics { traversalIndex = 0f },
                    variant = ButtonVariant.Danger,
                    fullWidth = true,
                    compact = true,
                    loading = busy,
                    disabled = !chosen || busy,
                )
            }
        },
    ) {
        HISTORY_RANGES.forEach { option ->
            ListRow(
                title = HistoryCopy.Sheet.range(option),
                selected = range == option,
                disabled = busy,
                onPress = {
                    buzz(HapticFeedbackType.TextHandleMove)
                    range = option
                },
            )
        }
        if (phase == ClearPhase.FAILED) {
            Banner(tone = BannerTone.Danger, title = HistoryCopy.clearFailed)
        }
    }
}
