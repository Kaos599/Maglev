package com.maglev.engine.ui.screens.settings.speed

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.data.SpeedDirection
import com.maglev.engine.ui.data.UiBandwidth
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsChipGroup
import com.maglev.engine.ui.screens.settings.SettingsInputSheet

/** The speed-limit slider's typing sheet: MB/s with one decimal place. */
private fun speedTyping(title: String): SliderTyping =
    SliderTyping(
        title = title,
        subtitle = SpeedCopy.speedSheetSubtitle,
        unit = SpeedCopy.speedUnit,
        decimal = true,
        toText = { mb -> if (mb == Double.POSITIVE_INFINITY) "" else toFixed2(mb) },
        parse = ::parseMb,
        error = SpeedCopy.speedError,
    )

/** The queue-count slider's typing sheet: a whole number from 1 to 100. */
private fun countTyping(title: String): SliderTyping =
    SliderTyping(
        title = title,
        subtitle = SpeedCopy.countSheetSubtitle,
        toText = { n -> jsNumber(n) },
        parse = { raw -> parseIntIn(raw, 1, COUNT_MAX)?.toDouble() },
        error = SpeedCopy.countError,
    )

/**
 * Download and upload limits and connections per torrent: port of `SpeedSection` in
 * components/settings/SpeedSection.tsx. A named preset keeps its number in SPEED_PRESET_MAP;
 * only Custom stores the bytes itself.
 */
@Composable
internal fun SpeedSection(bandwidth: UiBandwidth, settings: SettingsStore) {
    var connections by rememberSaveable { mutableStateOf(false) }
    SettingsCard {
        SpeedSlider(
            label = SpeedCopy.downloadLimit,
            stops = SPEED_STOPS,
            value = sliderMbOf(bandwidth.downloadPreset, bandwidth.downloadLimitBytesPerSec),
            format = ::formatMb,
            exactPosition = true,
            onChange = { mb ->
                val (preset, bps) = presetForSave(mb)
                settings.setSpeedPreset(SpeedDirection.DOWNLOAD, preset, bps)
            },
            typing = speedTyping(SpeedCopy.downloadLimit),
        )
        SpeedSlider(
            label = SpeedCopy.uploadLimit,
            stops = SPEED_STOPS,
            value = sliderMbOf(bandwidth.uploadPreset, bandwidth.uploadLimitBytesPerSec),
            format = ::formatMb,
            exactPosition = true,
            onChange = { mb ->
                val (preset, bps) = presetForSave(mb)
                settings.setSpeedPreset(SpeedDirection.UPLOAD, preset, bps)
            },
            typing = speedTyping(SpeedCopy.uploadLimit),
        )
    }
    SettingsCard {
        ListRow(
            title = SpeedCopy.connections,
            value = bandwidth.maxConnectionsPerTorrent.toString(),
            onPress = { connections = true },
        )
    }
    SettingsInputSheet(
        visible = connections,
        title = SpeedCopy.connections,
        subtitle = SpeedCopy.connectionsSheetSubtitle,
        initial = bandwidth.maxConnectionsPerTorrent.toString(),
        numeric = true,
        validate = { raw -> if (parseIntIn(raw, 10, 500) == null) SpeedCopy.connectionsError else null },
        onClose = { connections = false },
        onSubmit = { raw ->
            parseIntIn(raw, 10, 500)?.let { n -> settings.updateBandwidth { it.copy(maxConnectionsPerTorrent = n) } }
            connections = false
        },
    )
}

/**
 * Active downloads, sharing at once and seeding limits: port of `QueueSection` in
 * components/settings/QueueSection.tsx. The seeding rows stay changeable while Stop when done
 * is on, because a torrent set to keep sharing in its own options still stops at them.
 */
@Composable
internal fun QueueSection(bandwidth: UiBandwidth, settings: SettingsStore) {
    SettingsCard {
        SpeedSlider(
            label = SpeedCopy.activeDownloads,
            caption = SpeedCopy.activeDownloadsCaption,
            stops = COUNT_STOPS,
            value = bandwidth.maxActiveDownloads.toDouble(),
            format = { n -> jsNumber(n) },
            onChange = { n -> settings.updateBandwidth { it.copy(maxActiveDownloads = n.toInt()) } },
            typing = countTyping(SpeedCopy.activeDownloads),
        )
        SpeedSlider(
            label = SpeedCopy.sharingAtOnce,
            stops = COUNT_STOPS,
            value = bandwidth.maxActiveUploads.toDouble(),
            format = { n -> jsNumber(n) },
            onChange = { n -> settings.updateBandwidth { it.copy(maxActiveUploads = n.toInt()) } },
            typing = countTyping(SpeedCopy.sharingAtOnce),
        )
        SettingsChipGroup(
            label = SpeedCopy.peerTimeout,
            caption = SpeedCopy.peerTimeoutCaption,
            options = SpeedCopy.peerTimeoutOptions,
            value = bandwidth.peerTimeoutMins,
            onChange = { mins -> settings.updateBandwidth { it.copy(peerTimeoutMins = mins) } },
        )
    }
    SettingsCard {
        ListRow(
            title = SpeedCopy.stopWhenDone,
            subtitle = SpeedCopy.stopWhenDoneSubtitle,
            accessory = {
                Toggle(
                    value = bandwidth.stopWhenDone,
                    onValueChange = { on -> settings.updateBandwidth { it.copy(stopWhenDone = on) } },
                    accessibilityLabel = SpeedCopy.stopWhenDone,
                )
            },
        )
        SettingsChipGroup(
            label = SpeedCopy.ratioLabel,
            caption = if (bandwidth.stopWhenDone) SpeedCopy.limitsWhileOn else SpeedCopy.ratioCaption,
            options = SpeedCopy.ratioOptions,
            value = bandwidth.seedingRatioLimit,
            onChange = { ratio -> settings.updateBandwidth { it.copy(seedingRatioLimit = ratio) } },
        )
        SettingsChipGroup(
            label = SpeedCopy.durationLabel,
            caption = if (bandwidth.stopWhenDone) SpeedCopy.limitsWhileOn else SpeedCopy.durationCaption,
            options = SpeedCopy.durationOptions,
            value = bandwidth.seedingDurationLimitSeconds,
            onChange = { seconds -> settings.updateBandwidth { it.copy(seedingDurationLimitSeconds = seconds) } },
        )
    }
}
