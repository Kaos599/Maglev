package com.maglev.engine.ui.screens.settings.scheduling

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.data.ScheduleRule
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SegmentOption
import com.maglev.engine.ui.kit.SegmentedControl
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The rule editor: days, the two times, the action, its limits, and Delete / Cancel / Save.
 * Port of components/schedule/RuleSheet.tsx, with the time picker as a second sheet.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RuleSheet(
    rule: ScheduleRule,
    isNew: Boolean,
    onClose: () -> Unit,
    onSave: (ScheduleRule) -> Unit,
    onDelete: (() -> Unit)? = null,
) {
    // The draft resets when another rule opens the sheet, as the RN effect does on visible.
    var draft by remember(rule) { mutableStateOf(rule) }
    /** Null while the time picker is closed; false picks the start, true the end. */
    var pickingEnd by remember { mutableStateOf<Boolean?>(null) }

    Sheet(
        visible = true,
        onClose = onClose,
        title = if (isNew) SchedulingCopy.newRule else SchedulingCopy.editRule,
    ) {
        FieldLabel(SchedulingCopy.days)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            SchedulingCopy.dayLabels.forEachIndexed { day, label ->
                Chip(
                    label = label,
                    selected = day in draft.days,
                    onPress = { draft = draft.copy(days = toggleDay(draft.days, day)) },
                )
            }
        }

        FieldLabel(SchedulingCopy.time)
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            TimeButton(SchedulingCopy.from, draft.start, Modifier.weight(1f)) { pickingEnd = false }
            TimeButton(SchedulingCopy.until, draft.end, Modifier.weight(1f)) { pickingEnd = true }
        }
        ruleNote(draft)?.let { NoteText(it) }

        FieldLabel(SchedulingCopy.whatHappens)
        SegmentedControl(
            options =
                listOf(
                    SegmentOption("pause", SchedulingCopy.pause),
                    SegmentOption("limit", SchedulingCopy.limitSpeed),
                ),
            value = draft.action,
            onChange = { action -> draft = withAction(draft, action) },
            accessibilityLabel = SchedulingCopy.ruleAction,
        )

        if (draft.action == "limit") {
            FieldLabel(SchedulingCopy.downloadLimit)
            LimitChips(SchedulingCopy.downloadLimit, draft.downBps) { draft = draft.copy(downBps = it) }
            FieldLabel(SchedulingCopy.uploadLimit)
            LimitChips(SchedulingCopy.uploadLimit, draft.upBps) { draft = draft.copy(upBps = it) }
            if (ruleHasNoLimit(draft)) ErrorText(SchedulingCopy.pickLimit)
        }
        if (ruleHasNoDays(draft)) ErrorText(SchedulingCopy.pickDay)

        Row(
            Modifier.fillMaxWidth().padding(top = MaglevSpacing.xl),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onDelete != null && !isNew) {
                Button(SchedulingCopy.delete, variant = ButtonVariant.Danger, onPress = onDelete)
            }
            Spacer(Modifier.weight(1f))
            Button(SchedulingCopy.cancel, variant = ButtonVariant.Ghost, onPress = onClose)
            Button(SchedulingCopy.save, disabled = !canSave(draft), onPress = { onSave(draft) })
        }
    }

    val end = pickingEnd
    if (end != null) {
        TimePickerSheet(
            title = if (end) SchedulingCopy.endTime else SchedulingCopy.startTime,
            value = if (end) draft.end else draft.start,
            onClose = { pickingEnd = null },
            onSubmit = { value ->
                draft = withPickedTime(draft, end, value)
                pickingEnd = null
            },
        )
    }
}

/** One of the two time fields: a label and the value, its spoken label "From time 09:00". */
@Composable
private fun TimeButton(label: String, value: String, modifier: Modifier = Modifier, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    PressableScale(
        onPress = onPress,
        shape = shape,
        modifier = modifier.semantics { contentDescription = SchedulingCopy.timeButtonLabel(label, value) },
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .background(colors.bg, shape)
                .border(1.dp, colors.borderStrong, shape)
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm),
            verticalArrangement = Arrangement.Center,
        ) {
            KitText(label, type.body, colors.textMuted, Modifier.a11yHidden(), MaglevTypeSize.sm)
            KitText(value, type.mono, colors.text, Modifier.a11yHidden(), MaglevTypeSize.xl)
        }
    }
}

/** A labelled radio group of the speed presets; the group carries the label, each chip its value. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LimitChips(label: String, value: Long, onChange: (Long) -> Unit) {
    FlowRow(
        Modifier.fillMaxWidth().selectableGroup().semantics { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        SchedulingCopy.limitPresets.forEach { preset ->
            Chip(
                label = preset.label,
                selected = value == preset.bps,
                role = ChipRole.Radio,
                onPress = { onChange(preset.bps) },
            )
        }
    }
}

/** The muted label over a group, the RN sheet's `label` style. */
@Composable
internal fun FieldLabel(text: String) {
    KitText(
        text,
        MaglevTheme.type.body,
        MaglevTheme.colors.textMuted,
        Modifier.padding(top = MaglevSpacing.md, bottom = MaglevSpacing.sm),
        MaglevTypeSize.md,
    )
}

@Composable
internal fun NoteText(text: String) {
    KitText(
        text,
        MaglevTheme.type.body,
        MaglevTheme.colors.textMuted,
        Modifier.padding(top = MaglevSpacing.sm),
        MaglevTypeSize.sm,
    )
}

@Composable
internal fun ErrorText(text: String) {
    KitText(
        text,
        MaglevTheme.type.body,
        MaglevTheme.colors.danger,
        Modifier.padding(top = MaglevSpacing.sm),
        MaglevTypeSize.md,
    )
}
