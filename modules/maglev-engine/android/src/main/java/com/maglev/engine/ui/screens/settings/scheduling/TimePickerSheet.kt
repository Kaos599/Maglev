package com.maglev.engine.ui.screens.settings.scheduling

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.theme.MaglevSpacing

/**
 * The hour and minute chips and the Set / Cancel pair. Port of
 * components/schedule/TimePickerSheet.tsx: no native picker, and every target is 44 dp.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun TimePickerSheet(
    title: String,
    value: String,
    onClose: () -> Unit,
    onSubmit: (String) -> Unit,
) {
    val (startHour, startMinute) = timeParts(value)
    var hour by remember(value) { mutableStateOf(startHour) }
    var minute by remember(value) { mutableStateOf(startMinute) }
    val minutes = remember(minute) { minuteChoices(minute) }

    Sheet(visible = true, onClose = onClose, title = title) {
        FieldLabel(SchedulingCopy.hour)
        ChipGrid(SchedulingCopy.hours, hour, SchedulingCopy.hour) { hour = it }
        FieldLabel(SchedulingCopy.minute)
        ChipGrid(minutes, minute, SchedulingCopy.minute) { minute = it }
        Row(
            Modifier.fillMaxWidth().padding(top = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            // ButtonPair draws the main action on the right; Cancel is first in reading order.
            Button(
                SchedulingCopy.cancel,
                variant = ButtonVariant.Ghost,
                fullWidth = true,
                modifier = Modifier.weight(1f),
                onPress = onClose,
            )
            Button(
                SchedulingCopy.setTime(hour, minute),
                fullWidth = true,
                modifier = Modifier.weight(1f),
                onPress = { onSubmit("$hour:$minute") },
            )
        }
    }
}

/** A labelled radio group of chips: the hours, or the minutes. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChipGrid(options: List<String>, value: String, label: String, onPick: (String) -> Unit) {
    FlowRow(
        Modifier.fillMaxWidth().selectableGroup().semantics { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        options.forEach { option ->
            Chip(
                label = option,
                selected = option == value,
                role = ChipRole.Radio,
                onPress = { onPick(option) },
            )
        }
    }
}
