package com.maglev.engine.ui.screens.settings.downloads

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.AUTO_RETRY_STOPS
import com.maglev.engine.ui.data.DownloadsPrefsStore
import com.maglev.engine.ui.data.PART_CHOICES
import com.maglev.engine.ui.data.STREAM_CHUNK_CHOICES
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.SliderCaption
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.screens.settings.SliderSetting
import com.maglev.engine.ui.screens.settings.SliderTyping
import com.maglev.engine.ui.screens.settings.FocusAnchor
import com.maglev.engine.ui.screens.settings.rowKey

/**
 * Settings › Downloads (app/settings/downloads.tsx): the shared-link and copied-link switches,
 * the link-download counts, the automatic retry, and the two switches for when downloads finish.
 *
 * The payload rows read and write the one saved settings payload through [SettingsStore] (the
 * same read-modify-write the React Native store does); the link counts and the copied-link prompt
 * keep their own kv keys through [DownloadsPrefsStore], exactly as their hooks do. Nothing here
 * keeps a copy of a setting.
 */
@Composable
internal fun DownloadsScreen(navigation: ComposeNavigation, settings: SettingsStore, prefs: DownloadsPrefsStore) {
    val downloads by settings.downloads.collectAsState()
    val link by prefs.link.collectAsState()
    val catchCopiedLinks by prefs.catchCopiedLinks.collectAsState()

    SettingsPage(title = DownloadsCopy.title, onBack = { navigation.back() }) {
        SectionHeader(DownloadsCopy.addingSection)
        SettingsCard {
            ToggleRow(
                title = DownloadsCopy.shareTitle,
                subtitle = DownloadsCopy.shareSubtitle,
                value = downloads.addWithoutAsking,
                onChange = { on -> settings.updateDownloads { it.copy(addWithoutAsking = on) } },
            )
            ToggleRow(
                title = DownloadsCopy.clipboardTitle,
                subtitle = DownloadsCopy.clipboardSubtitle,
                value = catchCopiedLinks,
                onChange = prefs::setCatchCopiedLinks,
            )
        }

        SectionHeader(DownloadsCopy.linkSection)
        SettingsCard {
            SliderSetting(
                label = DownloadsCopy.partsLabel,
                caption = DownloadsCopy.partsCaption,
                stops = PART_CHOICES,
                value = link.downloadParts,
                format = { it.toString() },
                onChange = { parts -> prefs.updateLink { it.copy(downloadParts = parts) } },
            )
            SliderSetting(
                label = DownloadsCopy.streamLabel,
                caption = DownloadsCopy.streamCaption,
                stops = STREAM_CHUNK_CHOICES,
                value = link.streamChunks,
                format = { it.toString() },
                onChange = { chunks -> prefs.updateLink { it.copy(streamChunks = chunks) } },
            )
        }
        SettingsCard {
            SliderSetting(
                label = DownloadsCopy.retryTitle,
                stops = AUTO_RETRY_STOPS,
                value = retryValue(downloads),
                format = ::retryWaitText,
                onChange = { minutes -> settings.updateDownloads { retryUpdate(it, minutes) } },
                typing =
                    SliderTyping(
                        title = DownloadsCopy.retryTitle,
                        subtitle = DownloadsCopy.retryTypeSubtitle,
                        unit = DownloadsCopy.retryUnit,
                        toText = { it.toString() },
                        parse = ::parseRetryMinutes,
                        error = DownloadsCopy.retryTypeError,
                    ),
                customLabel = DownloadsCopy.custom,
                exactPosition = true,
            )
            if (downloads.autoRetry != "off") {
                ToggleRow(
                    title = DownloadsCopy.retryKeepTitle,
                    subtitle = DownloadsCopy.retryKeepSubtitle,
                    value = downloads.autoRetryAlways,
                    onChange = { on -> settings.updateDownloads { it.copy(autoRetryAlways = on) } },
                )
            }
        }
        SliderCaption(DownloadsCopy.retryCaption)

        SectionHeader(DownloadsCopy.finishSection)
        SettingsCard {
            ToggleRow(
                title = DownloadsCopy.closeTitle,
                subtitle = DownloadsCopy.closeSubtitle,
                value = downloads.autoExitOnComplete,
                onChange = { on -> settings.updateDownloads { it.copy(autoExitOnComplete = on) } },
            )
            ToggleRow(
                title = DownloadsCopy.resumeTitle,
                subtitle = DownloadsCopy.resumeSubtitle,
                value = downloads.resumeAfterRestart,
                onChange = { on -> settings.updateDownloads { it.copy(resumeAfterRestart = on) } },
            )
        }
    }
}

/** A row whose trailing control is a switch; the row is not merged so the switch keeps its own node. */
@Composable
private fun ToggleRow(title: String, subtitle: String, value: Boolean, onChange: (Boolean) -> Unit) {
    FocusAnchor(anchorKey = rowKey(title)) {
        ListRow(
            title = title,
            subtitle = subtitle,
            accessory = { Toggle(value = value, onValueChange = onChange, accessibilityLabel = title) },
        )
    }
}
