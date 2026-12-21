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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.storage.FolderPick
import com.maglev.engine.storage.GalleryHide
import com.maglev.engine.storage.StorageManager
import com.maglev.engine.ui.data.BoostIntroStore
import com.maglev.engine.ui.data.ComposeData
import com.maglev.engine.ui.data.AndroidAddLinksHost
import com.maglev.engine.ui.data.NameLinesStore
import com.maglev.engine.ui.data.SpeedEngineStore
import com.maglev.engine.ui.data.StorageActions
import com.maglev.engine.ui.data.TabId
import com.maglev.engine.ui.data.TabPrefsStore
import com.maglev.engine.ui.data.UiDownloadFolder
import com.maglev.engine.ui.data.UiStorageStatus
import com.maglev.engine.ui.data.storageStatusOf
import com.maglev.engine.ui.screens.add.links.AddLinksScreen
import com.maglev.engine.ui.screens.download.DownloadScreen
import com.maglev.engine.ui.screens.engineerror.EngineErrorScreen
import com.maglev.engine.ui.screens.feeds.FeedsEngine
import com.maglev.engine.ui.screens.feeds.FeedsScreen
import com.maglev.engine.ui.screens.onboarding.OnboardingScreen
import com.maglev.engine.ui.screens.search.SearchActions
import com.maglev.engine.ui.screens.search.SearchScreen
import com.maglev.engine.ui.screens.search.SearchSession
import com.maglev.engine.ui.screens.settings.about.AboutScreen
import com.maglev.engine.ui.screens.settings.appearance.InterfaceScreen
import com.maglev.engine.ui.screens.settings.browser.BrowserSettingsScreen
import com.maglev.engine.ui.screens.settings.licenses.LicensesScreen
import com.maglev.engine.ui.screens.settings.downloads.DownloadsScreen
import com.maglev.engine.ui.screens.settings.hub.SettingsHubScreen
import com.maglev.engine.ui.screens.settings.notifications.NotificationsScreen
import com.maglev.engine.ui.screens.settings.power.PowerScreen
import com.maglev.engine.ui.screens.settings.speed.SpeedScreen
import com.maglev.engine.ui.screens.settings.storage.StorageScreen
import com.maglev.engine.ui.screens.settings.updates.UpdatesScreen
import com.maglev.engine.ui.screens.settings.whatsnew.WhatsNewScreen
import com.maglev.engine.ui.screens.tips.TipsPositionStore
import com.maglev.engine.ui.screens.tips.TipsScreen
import com.maglev.engine.ui.screens.transfers.DebridItem
import com.maglev.engine.ui.screens.transfers.QueuedRow
import com.maglev.engine.ui.screens.transfers.TransfersActions
import com.maglev.engine.ui.screens.transfers.TransfersHomeScreen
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
internal fun maglevComposeScreens(context: Context): ComposeScreenRegistry {
    val transfersActions = HostTransfersActions()
    val screens =
        mutableMapOf<String, ComposeScreen>(
            // A debug destination, not in DESTINATIONS: the host pushes it in debug builds to prove the layer.
            "/compose-spike" to ComposeScreen { params, navigation -> ComposeSpikeScreen(params, navigation) },
            // The Transfers home, first tab (US04). It reads the one transfers store the host feeds.
            "/" to ComposeScreen { params, navigation ->
                TransfersHomeScreen(params, navigation, ComposeData.transfers, transfersActions)
            },
            // The Feeds tab (US03): the one FeedsStore, the Transfers list for the added marks, the Wi-Fi-only setting.
            "/feeds" to ComposeScreen { _, navigation ->
                val feeds = ComposeData.feeds
                if (feeds != null) {
                    val transfers by ComposeData.transfers.state.collectAsState()
                    // Keyed by the ids, not the array: telemetry ticks every second, and a new Set would re-render every row.
                    val inListKey = transfers.torrents.joinToString(",") { it.id.lowercase() }
                    val inList = remember(inListKey) { if (inListKey.isEmpty()) emptySet() else inListKey.split(",").toSet() }
                    val engine = remember {
                        FeedsEngine(
                            add = { source -> withContext(Dispatchers.IO) { EngineHost.addTorrent(source, emptyMap()) } },
                            restart = { withContext(Dispatchers.IO) { EngineHost.restartEngine() } },
                            metered = { withContext(Dispatchers.IO) { EngineHost.networkState()["metered"] == true } },
                        )
                    }
                    val wifiOnly = remember { { ComposeData.hub?.data?.value?.wifiOnly == true } }
                    FeedsScreen(navigation, feeds, engine, inList = inList, wifiOnly = wifiOnly)
                }
            },
            // Settings › Tips, the pilot screen (US54).
            "/settings/tips" to ComposeScreen { params, navigation ->
                TipsScreen(params, navigation, TipsPositionStore(context))
            },
            // First run (US19). The steps read the host's one settings payload and the folder and
            // permission answers; finishing writes `onboarded`, which the root guard follows.
            "/onboarding" to ComposeScreen { _, _ ->
                val settings = ComposeData.settings
                if (settings != null) OnboardingScreen(settings, ComposeData.engineStatus)
            },
            // The engine-error shell (US17): the downloader failed to start. It reads the one
            // status store the host fills, and restarts through EngineHost.
            "/engine-error" to ComposeScreen { _, _ -> EngineErrorScreen(ComposeData.engineStatus) },
            // The Settings hub (US06). Every row opens its page; a search result carries the focus id.
            "/settings" to ComposeScreen { _, navigation ->
                val hub = ComposeData.hub
                if (hub != null) {
                    val assistant by ComposeData.assistantOn.collectAsState()
                    SettingsHubScreen(navigation, hub, ComposeData.engineStatus, assistantOn = assistant)
                }
            },
            // Settings › Appearance (US39). The stores are the host's one each; a screen never opens its own.
            "/settings/interface" to ComposeScreen { _, navigation ->
                val settings = ComposeData.settings
                val nameLines = ComposeData.nameLines
                val tabPrefs = ComposeData.tabPrefs
                if (settings != null && nameLines != null && tabPrefs != null) {
                    InterfaceScreen(navigation, settings, nameLines, tabPrefs)
                }
            },
            // Settings › Downloads (US37). The payload comes from SettingsStore, the two auxiliary
            // prefs from the host's DownloadsPrefsStore.
            "/settings/downloads" to ComposeScreen { _, navigation ->
                val settings = ComposeData.settings
                val downloadsPrefs = ComposeData.downloadsPrefs
                if (settings != null && downloadsPrefs != null) {
                    DownloadsScreen(navigation, settings, downloadsPrefs)
                }
            },
            // Download detail (US16): one link download's page, from the host's transfers and blocks.
            "/download/[id]" to ComposeScreen { params, navigation -> DownloadScreen(params, navigation) },
            // Settings › About (US20). The update row waits for the update state (US55).
            "/settings/about" to ComposeScreen { _, navigation -> AboutScreen(navigation, context) },
            // Settings › Licenses (US40): the generated rows, no store of its own.
            "/settings/licenses" to ComposeScreen { _, navigation -> LicensesScreen(navigation) },
            // Settings › Notifications (US43). The Live Updates row reads the one permission answer.
            "/settings/notifications" to ComposeScreen { _, navigation ->
                val settings = ComposeData.settings
                if (settings != null) {
                    val permissions by ComposeData.engineStatus.permissions.collectAsState()
                    NotificationsScreen(navigation, settings, permissions)
                }
            },
            // Settings › Power (US45): reads and writes the same settings payload.
            "/settings/power" to ComposeScreen { _, navigation ->
                ComposeData.settings?.let { settings -> PowerScreen(navigation, settings) }
            },
            // Settings › Speed and sharing (US49), over the same settings holder and the engine.
            "/settings/speed" to ComposeScreen { _, navigation ->
                val settings = ComposeData.settings
                if (settings != null) {
                    val boostIntro = remember { BoostIntroStore.open(context) }
                    val engine = remember { SpeedEngineStore(HostSpeedEngine()) }
                    SpeedScreen(navigation, settings, boostIntro, engine)
                }
            },
            // Settings › Storage (US50): the one settings payload, the engine's status and the host's actions.
            "/settings/storage" to ComposeScreen { _, navigation ->
                val settings = ComposeData.settings
                if (settings != null) {
                    StorageScreen(navigation, settings, ComposeData.storageStatus, ComposeStorageActions(context))
                }
            },
            // Settings › Updates (US55). The update holder is the host's one; the updater's actions are
            // wired by the host that owns the one machine (none yet), so network buttons stay disabled.
            "/settings/updates" to ComposeScreen { _, navigation ->
                val updates = ComposeData.updates
                if (updates != null) UpdatesScreen(navigation, updates)
            },
            // Settings › What's New (US59).
            "/settings/whats-new" to ComposeScreen { _, navigation ->
                WhatsNewScreen(navigation, version = installedVersion(context))
            },
            // Add Links (US08): the review list of a shared or pasted batch of links.
            "/add-links" to ComposeScreen { _, navigation ->
                AddLinksScreen(navigation, AndroidAddLinksHost(context))
            },
            // Settings › Browser (US35). The store is the host's one; the screen never opens its own.
            "/settings/browser" to ComposeScreen { _, navigation ->
                val browser = ComposeData.browserSettings
                if (browser != null) BrowserSettingsScreen(navigation, browser)
            },
        )
    // Search (US05). Drawn only once the host can run the one search stack: a box that cannot
    // search is not shown, and the React Native tab keeps the route until then.
    val searchPrefs = ComposeData.search
    val searchRunner = ComposeData.searchRunner
    if (searchPrefs != null && searchRunner != null) {
        // Non-null locals: a smart cast does not cross into the screen lambda below.
        val store = searchPrefs
        val runner = searchRunner
        screens["/search"] = ComposeScreen { _, navigation ->
            val session = remember(runner) { SearchSession(runner) }
            val transfers by ComposeData.transfers.state.collectAsState()
            val tabPrefs by ComposeData.tabPrefsFlow.collectAsState()
            val browserTabShown = tabPrefs?.hidden?.contains(TabId.BROWSE) != true
            SearchScreen(
                prefs = store,
                session = session,
                addedHashes = remember(transfers.torrents) { transfers.torrents.map { it.id.lowercase() }.toSet() },
                actions =
                    SearchActions(
                        onOpenProviders = { navigation.open("/settings/search-providers") },
                        onOpenBrowser = if (browserTabShown) null else ({ navigation.push(Href.Path("/browser")) }),
                        onOpenUrl = { url -> navigation.push(Href.Named("/browser", mapOf("url" to url))) },
                        onAdd = { r ->
                            val magnet = r.magnet
                            val direct = r.directUrl
                            if (magnet.isNotEmpty()) {
                                navigation.push(Href.Named("/add-torrent", mapOf("source" to magnet)))
                            } else if (direct != null) {
                                navigation.push(Href.Named("/add-download", mapOf("source" to direct)))
                            }
                        },
                    ),
            )
        }
    }
    return ComposeScreenRegistry(screens)
}

/**
 * The Transfers home's actions, over the one engine host. The screen only sees the interface;
 * every call here is the same native call the React Native bridge makes.
 */
private class HostTransfersActions : TransfersActions {
    override fun pauseTorrent(id: String) {
        EngineHost.call { NativeCore.nativePause(id) }.also { EngineHost.pollNow() }
    }

    override fun resumeTorrent(id: String) {
        EngineHost.resumeTorrent(id)
    }

    override fun pauseDownload(id: String) {
        EngineHost.pauseDownload(id)
    }

    override fun resumeDownload(id: String) {
        EngineHost.resumeDownload(id)
    }

    override fun resumeAnyway(id: String) {
        EngineHost.resumeDownloadAnyway(id)
    }

    override fun retryDownload(id: String) {
        EngineHost.retryDownload(id)
    }

    override fun openDownload(id: String) {
        EngineHost.openDownload(id)
    }

    override fun allowDevice(id: String) {
        EngineHost.allowLanHost(id)
        EngineHost.retryDownload(id)
    }

    override fun removeTorrent(id: String, deleteFiles: Boolean) {
        EngineHost.deleteTorrent(id, deleteFiles)
    }

    override fun removeDownload(id: String, deleteFiles: Boolean) {
        EngineHost.removeDownload(id, deleteFiles)
    }

    override fun removeDebridJob(row: DebridItem, deleteFiles: Boolean) {
        // The RN hook's order: a finished job loses its files first, then the job; a running one is
        // cancelled first and its finished files leave after.
        val over = row.job.phase == "done"
        fun drop() = row.children.filter { over || it.state == "finished" }.forEach { EngineHost.removeDownload(it.id, deleteFiles) }
        if (over) drop()
        EngineHost.call { NativeCore.nativeDebridJobAction(row.job.id, if (over) "forget" else "cancel") }.also { EngineHost.pollNow() }
        if (!over) drop()
    }

    override fun refreshDebridLink(jobId: String) {
        EngineHost.call { NativeCore.nativeDebridRefreshLink(jobId) }.also { EngineHost.pollNow() }
    }

    override fun pauseAll() {
        EngineHost.pauseAll()
    }

    override fun resumeAll() {
        EngineHost.resumeAll()
    }

    override fun openDownloadFolder() {
        EngineHost.openDefaultFolder()
    }

    override fun startQueued(rows: List<QueuedRow>) {
        EngineHost.startQueued(rows.map { mapOf("kind" to it.kind, "id" to it.id) }, EngineHost.pauseAllsSoFar())
    }
}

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

/** The version expo-constants reports on the React Native side: the installed package's versionName. */
private fun installedVersion(context: Context): String =
    try {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
    } catch (_: Throwable) {
        ""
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
