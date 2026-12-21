package com.maglev.engine.ui.screens.settings.storage

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.data.StorageActions
import com.maglev.engine.ui.data.StorageStatusStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.theme.LocalHapticsEnabled
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How long a notice stays, as the RN screen's 2500 ms. */
internal const val NOTICE_MILLIS = 2500L

/**
 * Settings › Storage (app/settings/storage.tsx): the storage banners, the download folder,
 * Sort by type and its seven folders, saved folders and Hide from gallery.
 *
 * The settings are the one saved payload through [SettingsStore]; the engine's answer is the
 * host's [StorageStatusStore]; the folder picker, the default folder and the two engine switches
 * are [StorageActions]. The screen keeps no copy of any of them.
 */
@Composable
internal fun StorageScreen(
    navigation: ComposeNavigation,
    settings: SettingsStore,
    statusStore: StorageStatusStore,
    actions: StorageActions,
) {
    val storage by settings.storage.collectAsState()
    val engineStatus by statusStore.status.collectAsState()
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val hapticsEnabled = LocalHapticsEnabled.current
    // The RN screen's haptic('done') and haptic('fail'); the kit's current platform mapping is one long press.
    val buzz: () -> Unit = { if (hapticsEnabled) haptics.performHapticFeedback(HapticFeedbackType.LongPress) }
    var editingCategory by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<StorageError?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(notice) {
        if (notice != null) {
            delay(NOTICE_MILLIS)
            notice = null
        }
    }

    // The engine pushes a status whenever the folder's state changes; a change on this screen
    // also asks for a fresh read, exactly the RN effect's dependencies.
    LaunchedEffect(
        storage.downloadFolder?.uri,
        storage.downloadFolder?.displayName,
        storage.sortByTypeEnabled,
        storage.sortFolders,
    ) {
        // The RN refresh swallows a failed read: the last status stays.
        val fresh = try {
            actions.readStatus()
        } catch (_: Exception) {
            null
        }
        fresh?.let { statusStore.set(it) }
    }

    val picker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
            // Cancelled: nothing to say, as the RN screen.
            if (uri == null) return@rememberLauncherForActivityResult
            scope.launch {
                val picked =
                    try {
                        actions.applyPickedFolder(uri.toString())
                    } catch (_: Exception) {
                        null
                    }
                buzz()
                if (picked == null) {
                    error = StorageError(StorageErrorKind.Pick, StorageCopy.folderPickerFailed)
                } else {
                    settings.updateStorage { it.copy(downloadFolder = picked) }
                    notice = StorageCopy.folderUpdated
                }
            }
        }

    val change: () -> Unit = {
        error = null
        try {
            picker.launch(null)
        } catch (_: Exception) {
            error = StorageError(StorageErrorKind.Pick, StorageCopy.folderPickerFailed)
        }
    }
    val useDefault: () -> Unit = {
        error = null
        scope.launch {
            try {
                actions.useDefaultFolder()
                settings.updateStorage { it.copy(downloadFolder = null) }
                notice = StorageCopy.defaultFolderRestored
                buzz()
            } catch (_: Exception) {
                error = StorageError(StorageErrorKind.Reset, StorageCopy.defaultFolderFailed)
                buzz()
            }
        }
    }

    val folderDisplay = rootDisplay(storage.downloadFolder, engineStatus?.path, storage.defaultPath)
    val folderLeaf = rootLeaf(storage.downloadFolder, folderDisplay)

    SettingsPage(title = StorageCopy.title, onBack = { navigation.back() }) {
        val banner = storageBanner(engineStatus, storage.sortByTypeEnabled)
        if (banner != null) {
            when (banner.kind) {
                StorageBannerKind.AccessLost ->
                    Banner(
                        title = StorageCopy.accessLostTitle,
                        tone = BannerTone.Danger,
                        body = StorageCopy.accessLostBody,
                        actionLabel = StorageCopy.pickAgain,
                        onAction = change,
                        actionBeside = true,
                    )
                StorageBannerKind.Fallback ->
                    Banner(
                        title = StorageCopy.fallbackTitle,
                        tone = BannerTone.Info,
                        body = StorageCopy.fallbackBody,
                        actionLabel = StorageCopy.chooseFolder,
                        onAction = change,
                        actionBeside = true,
                    )
                StorageBannerKind.Unwritable -> {
                    val folder = banner.folder
                    if (folder != null) {
                        Banner(
                            title = StorageCopy.unwritableTitle(folder.name),
                            tone = BannerTone.Warning,
                            body = StorageCopy.unwritableBody(folderLeaf),
                            actionLabel = StorageCopy.unwritableAction,
                            onAction = { editingCategory = folder.id },
                            actionBeside = true,
                        )
                    }
                }
            }
        }
        error?.let { current ->
            Banner(
                title = current.message,
                tone = BannerTone.Danger,
                actionLabel = StorageCopy.retry,
                onAction = if (current.kind == StorageErrorKind.Reset) useDefault else change,
            )
        }
        // The RN toast comes from the global notice host; this screen shows its own line until one exists.
        notice?.let { text -> Banner(title = text, tone = BannerTone.Neutral, compact = true) }
        SettingsCard {
            ListRow(
                icon = "folder",
                title = StorageCopy.downloadFolder,
                subtitle = folderDisplay,
                onPress = change,
            )
        }
        StorageCaption(folderCaption(storage.downloadFolder))
        Button(StorageCopy.changeFolder, change, fullWidth = true)
        if (storage.downloadFolder != null) {
            Button(StorageCopy.useDefaultFolder, useDefault, variant = ButtonVariant.Ghost, fullWidth = true)
        }
        SettingsCard {
            ListRow(
                title = StorageCopy.sortByType,
                subtitle = StorageCopy.sortByTypeSubtitle,
                accessory = {
                    Toggle(
                        value = storage.sortByTypeEnabled,
                        onValueChange = { on ->
                            settings.updateStorage { it.copy(sortByTypeEnabled = on) }
                            actions.setSortByType(on, storage.sortFolders)
                        },
                        accessibilityLabel = StorageCopy.sortByType,
                    )
                },
            )
        }
        // Always shown, greyed out while Sort by type is off, so the rows keep their place.
        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            SectionHeader(StorageCopy.typeFolders)
            SettingsCard {
                typeFolderRows(storage.sortFolders).forEach { (id, name) ->
                    ListRow(
                        title = name,
                        subtitle = StorageCopy.subtitle(id),
                        disabled = !storage.sortByTypeEnabled,
                        onPress = { editingCategory = id },
                    )
                }
            }
            StorageCaption(
                if (storage.sortByTypeEnabled) StorageCopy.typeFoldersCaption else StorageCopy.typeFoldersCaptionOff,
            )
        }
        SettingsCard {
            ListRow(
                icon = "folder",
                title = StorageCopy.savedFolders,
                subtitle = StorageCopy.savedFoldersSubtitle,
                value = storage.savedFolders.size.toString(),
                onPress = { navigation.push(Href.Path("/settings/saved-folders")) },
            )
        }
        SettingsCard {
            ListRow(
                title = StorageCopy.hideFromGallery,
                subtitle = StorageCopy.hideFromGallerySubtitle,
                accessory = {
                    Toggle(
                        value = storage.hideFromGallery,
                        onValueChange = { on ->
                            settings.updateStorage { it.copy(hideFromGallery = on) }
                            actions.setHideFromGallery(on)
                        },
                        accessibilityLabel = StorageCopy.hideFromGallery,
                    )
                },
            )
        }
        StorageCaption(StorageCopy.hideFromGalleryCaption)
    }

    RenameTypeFolderSheet(
        visible = editingCategory != null,
        categoryId = editingCategory,
        folders = storage.sortFolders,
        onClose = { editingCategory = null },
        onSave = { id, name ->
            val next = storage.sortFolders + (id to name)
            settings.updateStorage { it.copy(sortFolders = next) }
            actions.setSortByType(storage.sortByTypeEnabled, next)
            editingCategory = null
        },
    )
}

/** Small muted explanation under a control (Caption in SettingsParts.tsx). */
@Composable
private fun StorageCaption(text: String, modifier: Modifier = Modifier) {
    KitText(text, MaglevTheme.type.body, MaglevTheme.colors.textMuted, modifier, MaglevTypeSize.sm)
}
