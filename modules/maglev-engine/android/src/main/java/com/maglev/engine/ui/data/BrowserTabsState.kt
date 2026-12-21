package com.maglev.engine.ui.data

/**
 * The browser tab session, read-only: the model and the selectors the browser screen draws from.
 * Port of the pure half of utils/browser/tabs.ts (the state machine's own mutations stay with
 * the host that owns the session).
 *
 * A group always has at least one tab, a tab's group always exists, and a private tab only ever
 * joins a private group: the same rules specs/tab-groups models for the React Native store.
 */

/** At most this many tabs have a native view: the active one and the two most recently active. */
internal const val MAX_LIVE = 3

/** Opening a tab beyond this many shows a notice and opens nothing. */
internal const val MAX_TABS = 50

/** `CLOSING` only appears on the tabs inside an undo payload. */
internal enum class TabState(val wire: String) {
    LIVE("live"),
    ASLEEP("asleep"),
    CLOSING("closing"),
    ;

    companion object {
        fun fromWire(value: String?): TabState = entries.firstOrNull { it.wire == value } ?: LIVE
    }
}

internal data class BrowserTab(
    val id: String,
    /** '' for a blank tab. */
    val url: String = "",
    val title: String = "",
    /** The tab that opened this one, or null. Back closes the tab and returns to its opener. */
    val opener: String? = null,
    /** ms since epoch of the last time the tab was active. Decides which live tab sleeps first. */
    val lastActive: Long = 0L,
    val state: TabState = TabState.LIVE,
    val group: String? = null,
    /** Opened while private browsing was on. Fixed when the tab opens; decides which groups it may join. */
    val private: Boolean = false,
)

internal data class BrowserTabGroup(
    val id: String,
    /** '' when unnamed: the screen shows the tab count instead. */
    val name: String = "",
    val color: String = "blue",
    /** Made while private browsing was on (or around a private tab). Never saved. */
    val private: Boolean = false,
)

internal data class BrowserTabs(
    val tabs: List<BrowserTab>,
    val activeId: String,
    val groups: List<BrowserTabGroup> = emptyList(),
)

/** The groups of a state (an older state built without groups has none). */
internal fun groupsOf(state: BrowserTabs): List<BrowserTabGroup> = state.groups

internal fun getGroup(state: BrowserTabs, id: String?): BrowserTabGroup? = if (id == null) null else groupsOf(state).firstOrNull { it.id == id }

internal fun getTab(state: BrowserTabs, id: String?): BrowserTab? = if (id == null) null else state.tabs.firstOrNull { it.id == id }

/** The tab on screen, or the first tab when the active id is gone. */
internal fun activeTab(state: BrowserTabs): BrowserTab? = getTab(state, state.activeId) ?: state.tabs.firstOrNull()

internal fun liveTabs(state: BrowserTabs): List<BrowserTab> = state.tabs.filter { it.state == TabState.LIVE }

/** A tab with no address: it shows the start page, has no native view. */
internal fun isBlank(tab: BrowserTab): Boolean = tab.url.isEmpty()

/** The tabs of a group in group order. */
internal fun groupTabs(state: BrowserTabs, groupId: String): List<BrowserTab> = state.tabs.filter { it.group == groupId }

/** A tab may join a group only when both are private or both are normal. */
internal fun kindsMatch(tab: BrowserTab, group: BrowserTabGroup): Boolean = tab.private == group.private

/**
 * The tabs a sideways swipe on the address bar moves among, in strip order. Inside a group: that
 * group's tabs, so a swipe never leaves it. Outside: the tabs in no group, in creation order.
 */
internal fun swipeStrip(state: BrowserTabs): List<BrowserTab> {
    val group = getGroup(state, getTab(state, state.activeId)?.group)
    if (group != null) return groupTabs(state, group.id)
    return state.tabs.filter { getGroup(state, it.group) == null }
}

/** The group of the tab on screen, or null. The bottom strip shows exactly while this is not null. */
internal fun activeGroup(state: BrowserTabs): BrowserTabGroup? = getGroup(state, getTab(state, state.activeId)?.group)

/** The answer to Android back after the page has nothing to go back to. */
internal sealed interface BackTarget {
    /** The page itself can go back: the view handles it. */
    data object GoBack : BackTarget

    /** Close this tab and show its opener. */
    data class CloseAndSwitchTo(val id: String) : BackTarget

    /** No tab is left behind: the browser screen leaves. */
    data object Leave : BackTarget
}

/** Back in the page while it can go back; then close the tab and switch to its opener when that opener still exists; else leave. */
internal fun backTarget(state: BrowserTabs, tabId: String, canGoBack: Boolean): BackTarget {
    if (canGoBack) return BackTarget.GoBack
    val tab = getTab(state, tabId)
    if (tab?.opener != null && getTab(state, tab.opener) != null) return BackTarget.CloseAndSwitchTo(tab.opener)
    return BackTarget.Leave
}

/** The title a tab list or swipe hint shows: its own, else the host, else the blank-tab name. */
internal fun titleOf(tab: BrowserTab, blankTitle: String): String =
    tab.title.ifEmpty { if (isBlank(tab)) blankTitle else hostOf(tab.url).ifEmpty { tab.url } }
