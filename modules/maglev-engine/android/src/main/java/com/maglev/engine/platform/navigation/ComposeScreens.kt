package com.maglev.engine.platform.navigation

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import com.maglev.engine.EngineHost
import com.maglev.engine.storage.FolderPick
import com.maglev.engine.storage.GalleryHide
import com.maglev.engine.storage.StorageManager
import com.maglev.engine.ui.data.ComposeData
import com.maglev.engine.ui.data.NameLinesStore
import com.maglev.engine.ui.data.StorageActions
import com.maglev.engine.ui.data.TabPrefsStore
import com.maglev.engine.ui.data.UiDownloadFolder
import com.maglev.engine.ui.data.UiStorageStatus
import com.maglev.engine.ui.data.storageStatusOf
import com.maglev.engine.ui.screens.settings.appearance.InterfaceScreen
import com.maglev.engine.ui.screens.settings.storage.StorageScreen
import com.maglev.engine.ui.screens.tips.TipsPositionStore
import com.maglev.engine.ui.screens.tips.TipsScreen
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The Compose screens registered in this build, by destination id. A destination that is not here
 * stays on the React Native side, so the port moves one screen at a time.
 */
internal fun maglevComposeScreens(context: Context): ComposeScreenRegistry =
    ComposeScreenRegistry(
        mapOf(
            // A debug destination, not in DESTINATIONS: the host pushes it in debug builds to prove the layer.
            "/compose-spike" to ComposeScreen { params, navigation -> ComposeSpikeScreen(params, navigation) },
            // Settings › Tips, the pilot screen (US54).
            "/settings/tips" to ComposeScreen { params, navigation ->
                TipsScreen(params, navigation, TipsPositionStore(context))
            },
            // Settings › Appearance (US39). The settings holder is the host's one; without it there is nothing to show.
            "/settings/interface" to ComposeScreen { _, navigation ->
                val settings = ComposeData.settings
                if (settings != null) {
                    val nameLines = remember { NameLinesStore.open(context) }
                    val tabPrefs = remember { TabPrefsStore.open(context) }
                    InterfaceScreen(navigation, settings, nameLines, tabPrefs)
                }
            },
            // Settings › Storage (US50): the one settings payload, the engine's status and the host's actions.
            "/settings/storage" to ComposeScreen { _, navigation ->
                val settings = ComposeData.settings
                if (settings != null) {
                    StorageScreen(navigation, settings, ComposeData.storageStatus, ComposeStorageActions(context))
                }
            },
        ),
    )

/**
 * Settings › Storage's actions on the real host: the same folder picker, default folder and
 * engine calls the React Native module uses, never a second copy of them.
 */
private class ComposeStorageActions(context: Context) : StorageActions {
    private val app: Context = context.applicationContext

    override suspend fun readStatus(): UiStorageStatus? =
        withContext(Dispatchers.IO) {
            storageStatusOf(EngineHost.storageStatus())
        }

    override suspend fun applyPickedFolder(treeUri: String): UiDownloadFolder? =
        withContext(Dispatchers.IO) {
            val answer = FolderPick.apply(app, Uri.parse(treeUri), saveAsDefault = true)
            if (answer["ok"] != true) return@withContext null
            UiDownloadFolder(
                uri = answer["uri"] as? String ?: treeUri,
                displayName = answer["displayName"] as? String ?: treeUri,
                mode = answer["mode"] as? String ?: "direct",
            )
        }

    override suspend fun useDefaultFolder() {
        withContext(Dispatchers.IO) {
            StorageManager.clearCustomFolder(app)
            GalleryHide.apply(app)
            EngineHost.emitStorageStatus(probeTypes = true)
        }
    }

    override fun setHideFromGallery(hidden: Boolean) {
        GalleryHide.save(app, mapOf("hideFromGallery" to hidden))
        EngineHost.ioScope.launch { GalleryHide.apply(app) }
    }

    override fun setSortByType(enabled: Boolean, folders: Map<String, String>) {
        // A failed apply leaves the payload and the saved config as they were; the next change retries.
        EngineHost.scope.launch {
            try {
                EngineHost.applySortByType(enabled, folders)
            } catch (_: Throwable) {
                // Nothing to say on the screen: the toggle still shows the saved payload.
            }
        }
    }
}

/** Debug page: the theme's roles, its spacing scale and its type slots, so the bridge is visible. */
@Composable
private fun ComposeSpikeScreen(params: Map<String, String>, navigation: ComposeNavigation) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier.fillMaxSize().background(colors.bg).padding(MaglevSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        BasicText(
            "Compose host is live",
            style = type.heading.merge(TextStyle(color = colors.text, fontSize = MaglevTypeSize.xxl)),
        )
        BasicText(
            if (params.isEmpty()) "No route params" else params.entries.joinToString { "${it.key}=${it.value}" },
            style = type.mono.merge(TextStyle(color = colors.textMuted, fontSize = MaglevTypeSize.md)),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
            listOf(
                colors.bg, colors.surface, colors.border, colors.borderStrong, colors.accent,
                colors.accentText, colors.download, colors.danger, colors.success,
            ).forEach { swatch ->
                Box(
                    Modifier
                        .size(24.dp)
                        .clip(RoundedCornerShape(MaglevRadius.sm))
                        .background(swatch)
                        .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm)),
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
            listOf(MaglevSpacing.xs, MaglevSpacing.sm, MaglevSpacing.md, MaglevSpacing.lg).forEach { gap ->
                Box(Modifier.size(gap, 8.dp).background(colors.accent))
            }
        }
        Box(
            Modifier
                .padding(top = MaglevSpacing.lg)
                .clip(RoundedCornerShape(MaglevRadius.md))
                .background(colors.surface)
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                .clickable(role = Role.Button) { navigation.back() }
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.md),
        ) {
            BasicText(
                "Back",
                style = type.bodyStrong.merge(TextStyle(color = colors.accentText, fontSize = MaglevTypeSize.base)),
            )
        }
    }
}
