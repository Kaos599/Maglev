package com.maglev.engine.ui.screens.settings.speed

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.data.BoostIntroStore
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.data.SpeedEngineStore
import com.maglev.engine.ui.data.UiBoost
import com.maglev.engine.ui.data.UiNetwork
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.ProgressTone
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.SettingsCaption
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsChipGroup
import com.maglev.engine.ui.screens.settings.SettingsInputSheet
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.launch

/**
 * Settings › Speed and sharing › Boost: port of components/settings/BoostCard.tsx. The switch,
 * the mobile data limit, what Boost used, and the one-time cost sheet.
 *
 * The used line and meter come from the engine's Boost status, polled by the screen while the
 * card is shown and Boost is on. A blocked Boost (Wi-Fi only, VPN only, a proxy) keeps its
 * switch off and says why.
 */
@Composable
internal fun BoostCard(
    boost: UiBoost,
    network: UiNetwork,
    usedBytes: Long,
    settings: SettingsStore,
    boostIntro: BoostIntroStore,
    engine: SpeedEngineStore,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val scope = rememberCoroutineScope()
    val introSeen by boostIntro.seen.collectAsState()
    var intro by rememberSaveable { mutableStateOf(false) }
    var dayInput by rememberSaveable { mutableStateOf(false) }
    val blocked = boostBlockedReason(network.wifiOnly, network.vpnOnly, network.proxyEnabled)
    val month = boost.period == "month"
    val capped = boost.limitMb > 0
    val pct = boostPercent(capped, usedBytes, boost.limitMb)
    val usedLine = boostUsedLine(capped, usedBytes, boost.limitMb)
    val periodLabel = if (month) SpeedCopy.usedThisMonth else SpeedCopy.usedToday

    SettingsCard {
        ListRow(
            icon = "boost",
            title = SpeedCopy.boostTitle,
            subtitle = SpeedCopy.boostSubtitle,
            accessory = {
                Toggle(
                    value = boost.enabled && blocked == null,
                    onValueChange = { next ->
                        // The first turn-on shows the cost sheet once per install.
                        if (next && !introSeen) intro = true else settings.updateBoost { it.copy(enabled = next) }
                    },
                    accessibilityLabel = SpeedCopy.boostTitle,
                    disabled = blocked != null,
                )
            },
        )
        if (boost.enabled && blocked == null) {
            BoostLimitPicker(boost.limitMb) { mb -> settings.updateBoost { it.copy(limitMb = mb) } }
            if (capped) {
                SettingsChipGroup(
                    label = SpeedCopy.periodLabel,
                    options = SpeedCopy.periodOptions,
                    value = boost.period,
                    onChange = { period -> settings.updateBoost { it.copy(period = period) } },
                )
            }
            if (capped && month) {
                ListRow(
                    title = SpeedCopy.monthStart,
                    value = ordinalDay(boost.monthStartDay),
                    onPress = { dayInput = true },
                )
            }
            ListRow(
                title = SpeedCopy.chargingOnly,
                subtitle = SpeedCopy.chargingOnlySubtitle,
                accessory = {
                    Toggle(
                        value = boost.chargingOnly,
                        onValueChange = { on -> settings.updateBoost { it.copy(chargingOnly = on) } },
                        accessibilityLabel = SpeedCopy.chargingOnly,
                    )
                },
            )
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .padding(start = MaglevSpacing.lg, end = MaglevSpacing.sm),
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    KitText("$periodLabel: ", type.body, colors.text, fontSize = MaglevTypeSize.base)
                    KitText(usedLine, type.mono, colors.textMuted, fontSize = MaglevTypeSize.base)
                }
                Button(
                    SpeedCopy.resetCount,
                    onPress = { scope.launch { engine.resetBoostCount() } },
                    variant = ButtonVariant.Ghost,
                )
            }
            if (capped) {
                ProgressBar(
                    progress = (pct / 100).toFloat(),
                    tone = ProgressTone.Accent,
                    accessibilityLabel = "$periodLabel: $usedLine",
                    modifier = Modifier.padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.md),
                )
            }
        }
    }
    when {
        blocked != null -> SettingsCaption(blocked)
        boost.enabled -> SettingsCaption(SpeedCopy.boostCaption)
    }

    SettingsInputSheet(
        visible = dayInput,
        title = SpeedCopy.monthStart,
        subtitle = SpeedCopy.monthStartSheetBody,
        initial = boost.monthStartDay.toString(),
        numeric = true,
        validate = { raw -> if (parseIntIn(raw, 1, 31) == null) SpeedCopy.monthStartInvalid else null },
        onClose = { dayInput = false },
        onSubmit = { raw ->
            parseIntIn(raw, 1, 31)?.let { day -> settings.updateBoost { it.copy(monthStartDay = day) } }
            dayInput = false
        },
    )
    Sheet(visible = intro, onClose = { intro = false }, title = SpeedCopy.boostSheetTitle) {
        Column(
            Modifier.padding(bottom = MaglevSpacing.md),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            KitText(SpeedCopy.boostSheetBody, type.body, colors.text, fontSize = MaglevTypeSize.base)
            KitText(SpeedCopy.boostSheetNote, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(
                    SpeedCopy.boostSheetConfirm,
                    onPress = {
                        boostIntro.markSeen()
                        intro = false
                        settings.updateBoost { it.copy(enabled = true) }
                    },
                    size = ButtonSize.Lg,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                )
                Button(
                    SpeedCopy.boostSheetCancel,
                    onPress = { intro = false },
                    variant = ButtonVariant.Secondary,
                    size = ButtonSize.Lg,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}
