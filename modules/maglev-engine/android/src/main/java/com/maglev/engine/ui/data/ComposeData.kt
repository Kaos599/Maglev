package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.permissions.PermissionHelper
import com.maglev.engine.ui.screens.assistant.AssistantHost
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The host-owned data a Compose screen collects: the transfers list, the engine status and the
 * saved settings. One instance per process; the Kotlin host (MaglevEngineModule) feeds it and the
 * Compose layer only reads the flows.
 *
 * The settings-adjacent stores live here once, not on each screen: the settings payload, the tab
 * prefs (the tab bar and Settings › Appearance read the same one), the Assistant gate and the
 * Settings hub's prefs. A screen that opened its own copy would be a second source of truth.
 *
 * The engine events arrive here from the same emitter that sends them to JavaScript, so the two
 * UIs see one answer, not two reads. The settings come from the one payload both stores share.
 */
internal object ComposeData {
    val transfers: TransfersStore = TransfersStore()
    val engineStatus: EngineStatusStore = EngineStatusStore()

    private val assistant = MutableStateFlow(false)

    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var attached: Attached? = null

    /** Everything that needs the app context, created once by [attach]. */
    private class Attached(context: Context) {
        val settings: SettingsStore = SettingsStore.open(context)
        val tabPrefs: TabPrefsStore = TabPrefsStore.open(context)
        val nameLines: NameLinesStore = NameLinesStore.open(context)
        val hub: SettingsHubStore = SettingsHubStore.open(context)
        val assistantPrefs: AssistantPrefsStore = AssistantPrefsStore.open(context)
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

    /** The Assistant prefs (notice accepted, capabilities seen) both UIs share. */
    val assistantPrefs: AssistantPrefsStore?
        get() = attached?.assistantPrefs

    @Volatile
    private var assistantHost: AssistantHost? = null

    /**
     * The Assistant chat host, once the Kotlin chat controller exists. Until then the
     * Assistant tab stays on the React Native screen: a composer with nothing behind it
     * would be a button that does nothing.
     */
    val assistantChat: AssistantHost?
        get() = assistantHost

    /** The module hands the chat host in when it creates one; the screen reads it from here. */
    fun attachAssistant(host: AssistantHost) {
        assistantHost = host
    }

    /** Whether the Assistant exists, the gate on its tab and its settings row. */
    val assistantOn: StateFlow<Boolean> = assistant.asStateFlow()

    private val noTabPrefs = MutableStateFlow<TabPrefs?>(null)

    /** The saved tab prefs, for the tab bar; null before [attach] (the bar then uses registry order). */
    val tabPrefsFlow: StateFlow<TabPrefs?>
        get() = attached?.tabPrefs?.prefs ?: noTabPrefs

    /** Opens the holders on the app context and reads the saved payload. Safe to call twice. */
    fun attach(context: Context) {
        val app = context.applicationContext
        appContext = app
        if (attached == null) {
            synchronized(this) {
                if (attached == null) attached = Attached(app)
            }
        }
        // The Assistant gate can change while the app runs (its own screen writes the key).
        assistant.value = assistantEnabled(app)
        onForeground()
    }

    /** Back in the foreground: the React Native screens may have changed a setting meanwhile. */
    fun onForeground() {
        val now = attached ?: return
        now.settings.reload(systemLight())
        now.hub.reload()
        now.assistantPrefs.reload()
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
            "onStorageStatus" -> engineStatus.onStorageStatus(body)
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
