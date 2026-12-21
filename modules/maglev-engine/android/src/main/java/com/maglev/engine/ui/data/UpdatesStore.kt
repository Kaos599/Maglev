package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The key-value surface the update prefs need: the app uses the shared SQLite kv store, a test
 * uses memory (the same shape as [SettingsKv]).
 */
internal interface UpdateKv {
    fun read(key: String): String?
    fun write(key: String, value: String)
}

/**
 * What a person can ask the updater to do from the Compose screen. The updater stays the
 * React Native machine for now, so the host implements these by handing the request to it;
 * the screen never calls the updater itself. A host without an implementation passes null,
 * and a control that would only call one is drawn disabled instead of silently doing nothing.
 */
internal interface UpdateActions {
    fun check()
    fun checkUnsigned()
    fun download()
    fun install()
    fun openInstallPermission()
    fun recheck()
    fun dismissFailure()
    fun skip()
    fun checkLists(which: String)
    /** The mode or auto-check changed: re-schedule the daily background check. */
    fun syncSchedule()
    /** "Update lists automatically" changed: schedule or cancel the daily list job. */
    fun syncLists()
    /** Back on the screen: a download that waited on Wi-Fi may start now (useFocusEffect in the RN). */
    fun recheckWifiWait()
}

/**
 * The one update state a Compose screen collects, published by the host.
 *
 * It is not a second updater: [publishState] takes the state the one machine already decided,
 * and every field here is a read of that state. The preference setters write into the same kv
 * payload the React Native store writes (one field at a time, everything else kept), so both
 * UIs read one saved answer.
 */
internal class UpdatesStore(private val kv: UpdateKv) {
    private val _state = MutableStateFlow<UpdateState>(UpdateState.Idle)
    val state: StateFlow<UpdateState> = _state.asStateFlow()

    private val _managedCheck = MutableStateFlow<ManagedCheck>(ManagedCheck.Idle)
    val managedCheck: StateFlow<ManagedCheck> = _managedCheck.asStateFlow()

    private val _checkNote = MutableStateFlow(CheckNote())
    val checkNote: StateFlow<CheckNote> = _checkNote.asStateFlow()

    private val _prefs = MutableStateFlow(UpdatePrefs())
    val prefs: StateFlow<UpdatePrefs> = _prefs.asStateFlow()

    private val _listPrefs = MutableStateFlow(ListPrefs())
    val listPrefs: StateFlow<ListPrefs> = _listPrefs.asStateFlow()

    private val _lists = MutableStateFlow(ListsUiState())
    val lists: StateFlow<ListsUiState> = _lists.asStateFlow()

    private val _newestFilterAt = MutableStateFlow<Long?>(null)

    /** The newest filter list in use, epoch ms, or null (newestUpdate over FilterStore's status). */
    val newestFilterAt: StateFlow<Long?> = _newestFilterAt.asStateFlow()

    private val _blockedBy = MutableStateFlow<String?>(null)

    /** Which network rule holds the download: `wifiOnly` or `vpnOnly`, or null. */
    val blockedBy: StateFlow<String?> = _blockedBy.asStateFlow()

    private val _wifiOnly = MutableStateFlow(false)

    /** Wi-Fi only as the setting is now, so the card never shows a rule since turned off. */
    val wifiOnly: StateFlow<Boolean> = _wifiOnly.asStateFlow()

    private val _installStalled = MutableStateFlow(false)
    val installStalled: StateFlow<Boolean> = _installStalled.asStateFlow()

    private val _failure = MutableStateFlow<UpdateFailure?>(null)
    val failure: StateFlow<UpdateFailure?> = _failure.asStateFlow()

    private val _rechecking = MutableStateFlow(false)
    val rechecking: StateFlow<Boolean> = _rechecking.asStateFlow()

    private val _firstUpdate = MutableStateFlow(false)

    /** True when something other than Maglev installed it, so the first update needs a tap. */
    val firstUpdate: StateFlow<Boolean> = _firstUpdate.asStateFlow()

    private val _recheckResult = MutableStateFlow(RecheckResult.None)

    /** The answer to the card's "Check again", worded by the screen. */
    val recheckResult: StateFlow<RecheckResult> = _recheckResult.asStateFlow()

    private val _managedBy = MutableStateFlow<String?>(null)

    /** The app that owns updates (`fdroid`, `obtainium`, `play`, `accrescent`, `store`), or null. */
    val managedBy: StateFlow<String?> = _managedBy.asStateFlow()

    private val _foreign = MutableStateFlow(false)

    /** This copy is signed with another key than the releases, so it can't update itself. */
    val foreign: StateFlow<Boolean> = _foreign.asStateFlow()

    private val _actions = MutableStateFlow<UpdateActions?>(null)

    /** The host's update actions; null until the host wires them. A screen collects it, so a late set still shows. */
    val actions: StateFlow<UpdateActions?> = _actions.asStateFlow()

    fun setActions(actions: UpdateActions?) {
        _actions.value = actions
    }

    /** Re-reads the two saved payloads. Never throws: an unreadable payload is every default. */
    fun reload() {
        _prefs.value = updatePrefsOf(kv.read(UPDATE_PREFS_KEY))
        _listPrefs.value = listPrefsOf(kv.read(LIST_PREFS_KEY))
    }

    // region what the host publishes (reads of the one updater)

    fun publishState(state: UpdateState) {
        _state.value = state
    }

    fun publishState(raw: Map<String, Any?>) {
        publishState(updateStateOf(raw))
    }

    fun publishManagedCheck(raw: Map<String, Any?>?) {
        _managedCheck.value = managedCheckOf(raw)
    }

    fun publishCheckNote(raw: Map<String, Any?>?) {
        _checkNote.value = checkNoteOf(raw)
    }

    fun publishLists(raw: Map<String, Any?>) {
        _lists.value = listsStateOf(raw)
    }

    fun publishNewestFilter(at: Long?) {
        _newestFilterAt.value = at
    }

    fun publishBlockedBy(rule: String?, wifiOnly: Boolean) {
        _blockedBy.value = rule
        _wifiOnly.value = wifiOnly
    }

    fun publishInstallStalled(stalled: Boolean) {
        _installStalled.value = stalled
    }

    fun publishFailure(failure: UpdateFailure?) {
        _failure.value = failure
    }

    fun publishRechecking(on: Boolean) {
        _rechecking.value = on
    }

    fun publishFirstUpdate(asks: Boolean) {
        _firstUpdate.value = asks
    }

    fun publishRecheckResult(result: RecheckResult) {
        _recheckResult.value = result
    }

    /** A new recheck (or a closed card): the last answer no longer applies. */
    fun clearRecheckResult() {
        _recheckResult.value = RecheckResult.None
    }

    fun publishInstallSource(managedBy: String?, foreign: Boolean) {
        _managedBy.value = managedBy
        _foreign.value = foreign
    }

    // endregion

    // region what a person changes (one field of the one saved payload)

    fun setUpdateMode(mode: String) {
        if (mode !in UPDATE_MODES || mode == _prefs.value.updateMode) return
        writePref(UPDATE_PREFS_KEY, "updateMode", mode)
        _prefs.value = _prefs.value.copy(updateMode = mode)
        _actions.value?.syncSchedule()
    }

    fun setAutoCheck(on: Boolean) {
        if (on == _prefs.value.updateAutoCheck) return
        writePref(UPDATE_PREFS_KEY, "updateAutoCheck", on)
        _prefs.value = _prefs.value.copy(updateAutoCheck = on)
        _actions.value?.syncSchedule()
    }

    fun setShowHighlights(on: Boolean) {
        if (on == _prefs.value.showHighlights) return
        writePref(UPDATE_PREFS_KEY, "showHighlights", on)
        _prefs.value = _prefs.value.copy(showHighlights = on)
    }

    fun setListsAutoCheck(on: Boolean) {
        if (on == _listPrefs.value.listsAutoCheck) return
        writePref(LIST_PREFS_KEY, "listsAutoCheck", on)
        _listPrefs.value = _listPrefs.value.copy(listsAutoCheck = on)
        _actions.value?.syncLists()
    }

    private fun writePref(key: String, field: String, value: Any?) {
        kv.write(key, prefsWith(kv.read(key), field, value))
    }

    // endregion
}
