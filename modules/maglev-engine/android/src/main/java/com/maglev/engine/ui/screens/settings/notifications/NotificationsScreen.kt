package com.maglev.engine.ui.screens.settings.notifications

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.maglev.engine.permissions.PermissionHelper
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.service.Notifications
import com.maglev.engine.ui.data.EnginePermissions
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.SegmentOption
import com.maglev.engine.ui.kit.SegmentedControl
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.Caption
import com.maglev.engine.ui.screens.settings.FocusAnchor
import com.maglev.engine.ui.screens.settings.GroupLabel
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.screens.settings.rowKey
import com.maglev.engine.ui.theme.MaglevSpacing

/**
 * Settings › Notifications (app/settings/notifications.tsx): how downloads look in the shade,
 * the big-download switch, the finished-alert shortcut and, on Android 16+, Live Updates.
 *
 * The two choices go through [SettingsStore] (the one saved payload); the permission facts come
 * from the host's one engine status, never a second read. Every row is an anchor so a Settings
 * search result can find it (utils/settingsIndex.ts).
 */
@Composable
internal fun NotificationsScreen(
    navigation: ComposeNavigation,
    settings: SettingsStore,
    permissions: EnginePermissions?,
    sdkInt: Int = Build.VERSION.SDK_INT,
) {
    val notices by settings.notifications.collectAsState()
    val context = LocalContext.current
    SettingsPage(title = NotificationsCopy.title, onBack = { navigation.back() }) {
        SettingsCard {
            FocusAnchor(rowKey(NotificationsCopy.downloadsTitle)) {
                Column(
                    Modifier.padding(MaglevSpacing.lg),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    GroupLabel(NotificationsCopy.downloadsTitle)
                    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                        NotificationPreview(
                            kind = previewKind(notices.downloads),
                            bigOwn = bigOwnPreview(notices.downloads, notices.bigOwn),
                            sdkInt = sdkInt,
                        )
                        SegmentedControl(
                            options = NotificationsCopy.downloadChoices.map { SegmentOption(value = it.value, label = it.label) },
                            value = previewKind(notices.downloads),
                            onChange = { mode -> settings.updateNotifications { it.copy(downloads = mode) } },
                            accessibilityLabel = NotificationsCopy.downloadsTitle,
                            testID = "download-notices-choice",
                        )
                    }
                    Caption(downloadsCaption(notices.downloads))
                }
            }
        }
        if (bigOwnVisible(notices.downloads)) {
            SettingsCard {
                FocusAnchor(rowKey(NotificationsCopy.bigTitle)) {
                    ListRow(
                        title = NotificationsCopy.bigTitle,
                        subtitle = NotificationsCopy.bigBody,
                        accessory = {
                            Toggle(
                                value = notices.bigOwn,
                                onValueChange = { on -> settings.updateNotifications { it.copy(bigOwn = on) } },
                                accessibilityLabel = NotificationsCopy.bigTitle,
                            )
                        },
                    )
                }
            }
        }
        SettingsCard {
            FocusAnchor(rowKey(NotificationsCopy.finishedTitle)) {
                ListRow(
                    title = NotificationsCopy.finishedTitle,
                    subtitle = NotificationsCopy.finishedBody,
                    onPress = { Notifications.openChannelSettings(context, Notifications.CH_COMPLETED) },
                    accessibilityHint = NotificationsCopy.opensAndroidSettings,
                )
            }
        }
        if (liveUpdatesVisible(sdkInt)) {
            SettingsCard {
                FocusAnchor(rowKey(NotificationsCopy.liveTitle)) {
                    ListRow(
                        title = NotificationsCopy.liveTitle,
                        subtitle = NotificationsCopy.liveBody,
                        value = liveUpdatesValue(liveUpdatesOn(permissions?.liveUpdates)),
                        onPress = { PermissionHelper.openLiveUpdateSettings(context) },
                        accessibilityHint = NotificationsCopy.opensAndroidSettings,
                    )
                }
            }
        }
    }
}
