package com.maglev.engine.ui.screens.settings.scheduling

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.ScheduleConfig
import com.maglev.engine.ui.data.ScheduleRule
import com.maglev.engine.ui.data.ScheduleStatus
import com.maglev.engine.ui.data.ScheduleStore
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.FocusAnchor
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.screens.settings.rowKey
import com.maglev.engine.ui.screens.settings.sectionKey
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay

/** How often the engine status is read again while the schedule is on (the RN STATUS_REFRESH_MS). */
private const val STATUS_REFRESH_MS = 30_000L

/** A rule open in the editor; [isNew] decides the sheet title and whether Delete shows. */
private data class Editing(val rule: ScheduleRule, val isNew: Boolean)

/**
 * Settings › Scheduling (app/settings/scheduling.tsx): the schedule switch, the engine's status
 * line, the night preset, the rule list and the rule editor.
 *
 * [schedule] is the host's one saved schedule. [statusOf] reads the engine's status the way
 * getScheduleStatus does, and [onSync] pushes a saved schedule to the engine the way
 * setSchedule does; the host wires both, off the main thread for the write.
 */
@Composable
internal fun SchedulingScreen(
    navigation: ComposeNavigation,
    schedule: ScheduleStore,
    statusOf: () -> ScheduleStatus?,
    onSync: (ScheduleConfig) -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val config by schedule.config.collectAsState()
    var status by remember { mutableStateOf<ScheduleStatus?>(null) }
    var editing by remember { mutableStateOf<Editing?>(null) }
    // The host's callbacks are re-read each composition, so the poll effects never restart for them.
    val readStatus by rememberUpdatedState(statusOf)
    val sync by rememberUpdatedState(onSync)

    /** Every edit goes through the store (one writer), then to the engine with exactly what was saved. */
    fun change(transform: (ScheduleConfig) -> ScheduleConfig) {
        sync(schedule.update(transform))
    }

    // Turning the schedule off drops the old status, so the line reads "Schedule is off".
    LaunchedEffect(config.enabled) { if (!config.enabled) status = null }
    // The poll: 250 ms after a change, then every 30 s while the schedule is on (useForegroundPoll).
    LaunchedEffect(config.enabled, config) {
        if (!config.enabled) return@LaunchedEffect
        delay(250)
        while (true) {
            // A failed read is no status, as the RN refresh's catch sets it to null.
            status = runCatching { readStatus() }.getOrNull()
            delay(STATUS_REFRESH_MS)
        }
    }
    // Native applies a change asynchronously, so look again shortly after one (the RN quick refresh).
    LaunchedEffect(config.enabled, config) {
        if (!config.enabled) return@LaunchedEffect
        delay(600)
        status = runCatching { readStatus() }.getOrNull()
    }

    SettingsPage(title = SchedulingCopy.title, onBack = { navigation.back() }) {
        SettingsCard {
            FocusAnchor(rowKey(SchedulingCopy.useSchedule)) {
                ListRow(
                    icon = "schedule",
                    title = SchedulingCopy.useSchedule,
                    subtitle = SchedulingCopy.useScheduleSubtitle,
                    accessory = {
                        Toggle(
                            value = config.enabled,
                            onValueChange = { enabled -> change { it.copy(enabled = enabled) } },
                            accessibilityLabel = SchedulingCopy.useSchedule,
                        )
                    },
                )
            }
        }

        KitText(
            statusLine(status, config.rules, config.enabled),
            type.mono,
            colors.textMuted,
            Modifier.padding(horizontal = MaglevSpacing.xs).semantics { liveRegion = LiveRegionMode.Polite },
            MaglevTypeSize.md,
        )

        if (!hasNightRule(config.rules)) {
            Button(
                SchedulingCopy.nightButton(),
                icon = "moon",
                variant = ButtonVariant.Secondary,
                onPress = {
                    // "Only at night" means paused outside 01:00-07:00, so the pause window is the day.
                    change {
                        it.copy(
                            enabled = true,
                            rules = it.rules + pauseRule(freshRuleId(), SchedulingCopy.nightEnd, SchedulingCopy.nightStart),
                        )
                    }
                },
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            FocusAnchor(sectionKey(SchedulingCopy.rules)) { SectionHeader(SchedulingCopy.rules) }
            if (config.rules.isEmpty()) {
                EmptyBlock(icon = "schedule", title = SchedulingCopy.emptyTitle, body = SchedulingCopy.emptyBody)
            } else {
                SettingsCard {
                    for (rule in config.rules) {
                        FocusAnchor(rowKey(ruleTitle(rule))) {
                            ListRow(
                                title = ruleTitle(rule),
                                subtitle = ruleSubtitle(rule),
                                onPress = { editing = Editing(rule, isNew = false) },
                            )
                        }
                    }
                }
            }
            Button(
                SchedulingCopy.addRule,
                icon = "plus",
                variant = ButtonVariant.Secondary,
                onPress = { editing = Editing(pauseRule(freshRuleId(), "09:00", "17:00"), isNew = true) },
            )
        }
    }

    val open = editing
    if (open != null) {
        RuleSheet(
            rule = open.rule,
            isNew = open.isNew,
            onClose = { editing = null },
            onSave = { rule ->
                change { saved ->
                    saved.copy(
                        rules =
                            if (saved.rules.any { it.id == rule.id }) {
                                saved.rules.map { if (it.id == rule.id) rule else it }
                            } else {
                                saved.rules + rule
                            },
                    )
                }
                editing = null
            },
            onDelete =
                if (open.isNew) {
                    null
                } else {
                    {
                        change { saved -> saved.copy(rules = saved.rules.filterNot { it.id == open.rule.id }) }
                        editing = null
                    }
                },
        )
    }
}
