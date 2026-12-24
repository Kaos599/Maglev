package com.maglev.engine.ui.data

import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import com.maglev.engine.EngineHost
import com.maglev.engine.permissions.PermissionHelper
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.service.NoticeFollow
import com.maglev.engine.service.NoticePrefs
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * The host-owned data a Compose screen collects: the transfers list, the engine status, the
 * saved settings and the update state. One instance per process; the Kotlin host
 * (MaglevEngineModule) feeds it and the Compose layer only reads the flows.
 *
 * The settings-adjacent stores live here once, not on each screen: the settings payload, the tab
 * prefs (the tab bar and Settings › Appearance read the same one), the Assistant gate and the
 * Settings hub's prefs. A screen that opened its own copy would be a second source of truth.
 *
 * The engine events arrive here from the same emitter that sends them to JavaScript, so the two
 * UIs see one answer, not two reads. The settings and the update preferences come from the one
 * payloads both stores share.
 */
internal object ComposeData {
    val transfers: TransfersStore = TransfersStore()
    val engineStatus: EngineStatusStore = EngineStatusStore()
    val blocks: BlocksStore = BlocksStore()
    val storageStatus: StorageStatusStore = StorageStatusStore()

    private val assistant = MutableStateFlow(false)

    @Volatile
    private var updatesHolder: UpdatesStore? = null

    /** The app context [attach] saw, for the phone's light/dark scheme on every reload. */
    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var attached: Attached? = null

    /** The configuration watcher registered by [attach], and where it was registered. */
    private var watcher: ComponentCallbacks? = null
    private var watcherContext: Context? = null

    /** Everything that needs the app context, created once by [attach]. */
    private class Attached(context: Context) {
        // A notifications change is also written where the foreground service reads it with no JS
        // running (the same keys setGovernance saves), then the notice is redrawn now.
        val settings: SettingsStore =
            SettingsStore.open(context) { notices ->
                NoticePrefs.save(
                    context,
                    mapOf("downloadNotices" to notices.downloads, NoticeFollow.KEY_BIG_OWN to notices.bigOwn),
                )
                EngineHost.pollNow()
            }
        val tabPrefs: TabPrefsStore = TabPrefsStore.open(context)
        val nameLines: NameLinesStore = NameLinesStore.open(context)
        val hub: SettingsHubStore = SettingsHubStore.open(context)
        val downloadsPrefs: DownloadsPrefsStore = DownloadsPrefsStore.open(context)
        val search: SearchStore = SearchStore.open(context)
        // The Feeds tab reads and writes the same three keys as the React Native screen (utils/feeds.ts).
        val feeds: FeedsStore = FeedsStore(
            read = { key -> com.maglev.engine.platform.kv.KvStore.get(context, key) },
            write = { key, value -> com.maglev.engine.platform.kv.KvStore.set(context, key, value) },
            fetch = { url -> FeedFetcher.fetch(url) },
            onFeedsChanged = { list ->
                // The background feed check reads the feed list from the automation config
                // (syncFeedAutomationToNative in utils/prefs/feedAutomation.ts). Off the main thread, as the module does.
                EngineHost.ioScope.launch {
                    try {
                        val prefs = prefsObject(com.maglev.engine.platform.kv.KvStore.get(context, FEEDS_AUTOMATION_KEY))
                        EngineHost.setFeedAutomation(feedAutomationConfig(prefs, list))
                    } catch (_: Exception) {
                        // The next change or app start retries.
                    }
                }
            },
        ).also { it.reload() }
        val browserSettings: BrowserSettingsStore = BrowserSettingsStore.open(context)
    }

    /** The settings holder, or null before [attach] ran (no host, no settings). */
    val settings: SettingsStore?
        get() = attached?.settings

    /** The one tab-prefs store: the tab bar and every settings screen read it. */
    val tabPrefs: TabPrefsStore?
        get() = attached?.tabPrefs

    /** The name-line prefs (Transfers and file lists). */
    val nameLines: NameLinesStore?
        get() = attached?.nameLines

    /** The Settings hub's payload reads. */
    val hub: SettingsHubStore?
        get() = attached?.hub

    /** The Feeds tab's followed feeds, seen ids and load states. */
    val feeds: FeedsStore?
        get() = attached?.feeds

    /** The Browser settings page's prefs and bookmark reads (and its one bookmark writer). */
    val browserSettings: BrowserSettingsStore?
        get() = attached?.browserSettings

    /** Settings › Downloads' two auxiliary prefs (link counts and the copied-link prompt). */
    val downloadsPrefs: DownloadsPrefsStore?
        get() = attached?.downloadsPrefs

    /** The search preferences and their one kv writer. */
    val search: SearchStore?
        get() = attached?.search

    /** Whether the Assistant exists, the gate on its tab and its settings row. */
    val assistantOn: StateFlow<Boolean> = assistant.asStateFlow()

    /**
     * The host's bridge to the one search stack, set by the host when it exists. Null keeps the
     * Search tab on the React Native side: a Compose search box that cannot search is not shown.
     */
    @Volatile
    var searchRunner: SearchRunner? = null

    private val noTabPrefs = MutableStateFlow<TabPrefs?>(null)

    /** The saved tab prefs, for the tab bar; null before [attach] (the bar then uses registry order). */
    val tabPrefsFlow: StateFlow<TabPrefs?>
        get() = attached?.tabPrefs?.prefs ?: noTabPrefs

    /** The update holder, or null before [attach] ran. The updater state is published into it. */
    val updates: UpdatesStore?
        get() = updatesHolder

    /** Opens the holders on the app context and reads the saved payload. Safe to call twice. */
    fun attach(context: Context) {
        val app = context.applicationContext
        appContext = app
        if (attached == null) {
            synchronized(this) {
                if (attached == null) {
                    attached = Attached(app)
                    // A `system` mode follows the phone: the night-mode bit changes with a configuration change.
                    val watch =
                        object : ComponentCallbacks {
                            override fun onConfigurationChanged(newConfig: Configuration) {
                                attached?.settings?.onSystemThemeChanged()
                            }

                            @Suppress("OVERRIDE_DEPRECATION")
                            override fun onLowMemory() {}
                        }
                    app.registerComponentCallbacks(watch)
                    watcher = watch
                    watcherContext = app
                }
                if (updatesHolder == null) updatesHolder = UpdatesStore(KvUpdateKv(app))
            }
        }
        // The Assistant gate can change while the app runs (its own screen writes the key).
        assistant.value = assistantEnabled(app)
        onForeground()
    }

    /** Releases the attached holders and the configuration watcher, for the module's teardown. */
    fun detach() {
        synchronized(this) {
            watcher?.let { watcherContext?.unregisterComponentCallbacks(it) }
            watcher = null
            watcherContext = null
            attached = null
        }
    }

    /** Back in the foreground: the React Native screens may have changed a setting meanwhile. */
    fun onForeground() {
        val now = attached ?: return
        now.settings.reload()
        now.hub.reload()
        now.downloadsPrefs.reload()
        now.search.reload()
        now.browserSettings.reload()
        now.nameLines.reload()
        now.tabPrefs.reload()
        now.feeds.reload()
        updatesHolder?.reload()
        appContext?.let {
            assistant.value = assistantEnabled(it)
            // The person may have changed a permission in the system settings; the answer is read again, not cached.
            engineStatus.onPermissionStatus(PermissionHelper.status(it))
        }
    }

    /** The phone's scheme now, or dark before [attach] (no context). */
    private fun systemLight(): Boolean = appContext?.let { isSystemLight(it.resources.configuration.uiMode) } ?: false

    /** One event from EngineHost, the same body JavaScript gets. */
    fun onEngineEvent(name: String, body: Map<String, Any?>) {
        when (name) {
            "onTelemetry" -> transfers.onTelemetry(body)
            // Two readers of the one body: the engine status (Settings facts) and the Storage screen.
            "onStorageStatus" -> {
                engineStatus.onStorageStatus(body)
                storageStatus.onStatus(body)
            }
            "onBlocksChanged" -> blocks.onBlocksChanged(body)
        }
    }

    /** The answer of an engine start or restart, for the status and the Settings facts a screen shows. */
    fun onInitResult(result: Map<String, Any?>?) {
        engineStatus.onInitResult(result)
    }

    /** The getPermissionStatus answer, the same one JavaScript gets. */
    fun onPermissionStatus(result: Map<String, Any?>?) {
        engineStatus.onPermissionStatus(result)
    }
}

/** The update prefs through the same SQLite kv store the React Native store writes. */
private class KvUpdateKv(context: Context) : UpdateKv {
    private val app: Context = context.applicationContext

    override fun read(key: String): String? = KvStore.get(app, key)

    override fun write(key: String, value: String) {
        KvStore.set(app, key, value)
    }
}
