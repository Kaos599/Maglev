package com.maglev.engine.platform.navigation

/** What a link did: opened a screen, was refused by the mode guard, or named no screen. */
internal sealed interface DeepLinkResult {
    data class Opened(val destination: String, val params: Map<String, String>) : DeepLinkResult
    data object Blocked : DeepLinkResult
    data object Unmatched : DeepLinkResult
}

/**
 * The Compose layer's navigation, 1:1 with the React Native facade (navigationState.ts and
 * navigation.tsx): it owns one [NavigationState] and applies the same actions, so a ported
 * screen that calls push, replace, navigate, back, dismissTo, setParams or a tab lands where
 * it did on the React Native side. There is no second model: every action is a method of the
 * state.
 *
 * This class is also the id boundary: the model names its main root `transfers`, the registry
 * calls it `/`, and every method here converts with [canonicalId] / [modelId] before it reads
 * or writes the state.
 *
 * Pure Kotlin (no Compose types), so JUnit can drive the whole navigation and the host can use
 * it without a composition. Listeners redraw a Compose host; they are called after the state
 * changed, never during a query.
 */
internal class ComposeNavigator(
    private val rules: NavRules = NavRules(emptySet(), emptySet()),
    initialState: NavigationState = NavigationState(),
) : ComposeNavigation {
    var state: NavigationState = initialState
        private set

    private val listeners = mutableListOf<(NavigationState) -> Unit>()

    /** The tab shell's destinations, as registry ids. */
    private val tabIds: Set<String> = tabDestinations().map { it.id }.toSet()

    /**
     * The entry each tab was showing when it was left, so its params are there on return.
     * Only the tab root's entry is kept: the per-tab stack is a model question (the TS side has
     * its own task for it), and this is the smallest retention that stops a switch from
     * throwing the params away.
     */
    private val tabEntries = mutableMapOf<String, NavEntry>()

    /** Calls [listener] on every change; the returned function stops it. */
    fun observe(listener: (NavigationState) -> Unit): () -> Unit {
        listeners += listener
        return { listeners -= listener }
    }

    private fun apply(next: NavigationState?): Boolean {
        if (next == null || next == state) return false
        state = next
        for (listener in listeners.toList()) listener(next)
        return true
    }

    /**
     * Applies [next] the way the React Native provider does: the tab follows the top screen
     * when it is a tab destination, so the pathname, the tab and the stack never disagree.
     */
    private fun applySynced(next: NavigationState?): Boolean = apply(next?.syncTab(tabIds))

    /** Whether [destination] (either name) is one of the tab shell's destinations. */
    private fun isTab(destination: String): Boolean = canonicalId(destination) in tabIds

    override fun push(href: Href): Boolean {
        val resolved = resolveHref(href)
        return applySynced(state.push(rules, modelId(resolved.id), resolved.params))
    }

    override fun replace(href: Href): Boolean {
        val resolved = resolveHref(href)
        return applySynced(state.replace(rules, modelId(resolved.id), resolved.params))
    }

    /**
     * expo-router's navigate, which is not a push: the page already on top is updated in
     * place, a tab destination jumps to that tab instead of opening a second copy of its
     * root, and a screen already deeper in the stack is returned to (the stack unwinds to it)
     * rather than opened twice.
     */
    override fun navigate(href: Href): Boolean {
        val resolved = resolveHref(href)
        val id = canonicalId(resolved.id)
        val next = when {
            state.destinationId == id -> state.replace(rules, modelId(id), resolved.params)
            id in tabIds -> state.switchTab(id).dismissTo(rules, modelId(id))
            state.stack.any { canonicalId(it.destination) == id } ->
                state.dismissTo(rules, modelId(id), resolved.params)
            else -> state.push(rules, modelId(id), resolved.params)
        }
        return applySynced(next)
    }

    override fun back(): Boolean = applySynced(state.back())

    override fun dismissTo(href: Href): Boolean {
        val resolved = resolveHref(href)
        return applySynced(state.dismissTo(rules, modelId(resolved.id), resolved.params))
    }

    override fun dismissAll(): Boolean = applySynced(state.dismissAll())

    override fun setParams(params: Map<String, String?>): Boolean = apply(state.setParams(params))

    override fun canGoBack(): Boolean = state.stack.size > 1

    override fun canDismiss(): Boolean = state.stack.size > 1

    /** The guard resolved (engine ready, onboarding done): the stack restarts at that mode's root. */
    fun setMode(mode: NavMode) {
        applySynced(state.setMode(mode))
    }

    /** The visible tab, without touching the stack. */
    fun switchTab(tab: String): Boolean = apply(state.switchTab(tab))

    /** Opens a tab root, as the tab bar does: select the tab and drop everything above it. */
    fun openTab(tab: String): Boolean {
        val target = canonicalId(tab)
        retainTab()
        val saved = tabEntries[target]
        val next = state.switchTab(target).dismissTo(rules, saved?.destination ?: modelId(target), saved?.params ?: emptyMap())
        return applySynced(next)
    }

    /** Keeps the current tab root's entry (its params) before the stack is replaced. */
    private fun retainTab() {
        val root = state.stack.firstOrNull() ?: return
        val id = canonicalId(root.destination)
        if (isTab(id)) tabEntries[id] = root
    }

    /**
     * Android's back. Pops if there is a screen to pop; at a tab root other than [anchorTab] it
     * returns to the anchor (Issue #77: Back on a tab goes to Transfers, not out of the app);
     * otherwise it returns false and the system finishes the activity. The anchor move is only
     * claimed when the guard allows the anchor, so a press is never consumed for nothing.
     */
    fun handleBack(anchorTab: String = NavigationState.MAIN_ROOT): Boolean {
        if (applySynced(state.back())) return true
        val anchor = canonicalId(anchorTab)
        if (state.mode != NavMode.MAIN || state.destinationId == anchor) return false
        if (!rules.allows(state.mode, anchor)) return false
        return applySynced(state.switchTab(anchor).dismissTo(rules, modelId(anchor)))
    }

    /** Whether [handleBack] has something to do, so a BackHandler knows whether to enable itself. */
    fun canHandleBack(anchorTab: String = NavigationState.MAIN_ROOT): Boolean {
        if (state.stack.size > 1) return true
        val anchor = canonicalId(anchorTab)
        return state.mode == NavMode.MAIN && state.destinationId != anchor && rules.allows(state.mode, anchor)
    }

    /** Opens a screen from a tip or a link: a tab is selected, anything else pushes with its focus. */
    override fun open(route: String, focus: String?): Boolean =
        if (isTab(route)) {
            openTab(route)
        } else {
            push(if (focus == null) Href.Path(route) else Href.Named(route, mapOf("focus" to focus)))
        }

    /** The tabs this build shows, in saved order when the host has the prefs. */
    fun tabs(
        routes: List<Destination> = DESTINATIONS,
        prefs: TabPrefs = TabPrefs(),
        assistantEnabled: Boolean = true,
    ): List<Destination> = visibleTabs(prefs, assistantEnabled, routes)

    /**
     * A link from outside the app. A link to a tab selects that tab (cold or warm); any other
     * link pushes, as a tap inside the app would. An [initial] link is a launch link, seeded
     * exactly as stateForLink seeds the React Native host: a tab is the whole root screen, and
     * any other route sits over [anchor] so Back lands on the tab shell.
     */
    fun openDeepLink(
        link: String,
        initial: Boolean = false,
        anchor: String = NavigationState.MAIN_ROOT,
    ): DeepLinkResult {
        val resolved = DeepLinks.resolve(link) ?: return DeepLinkResult.Unmatched
        val id = resolved.destination.id
        if (!rules.allows(state.mode, id)) return DeepLinkResult.Blocked
        if (initial) {
            val path = DeepLinks.pathOf(link) ?: return DeepLinkResult.Unmatched
            // The launch stack is stateForLink's; only the guard mode belongs to this host.
            apply(NavigationState.stateForLink(path, anchor, tabIds).copy(mode = state.mode))
            return DeepLinkResult.Opened(id, resolved.params)
        }
        val next = if (isTab(id)) {
            retainTab()
            state.dismissTo(rules, modelId(id), resolved.params)?.switchTab(id)
        } else {
            state.push(rules, modelId(id), resolved.params)
        }
        if (next == null) return DeepLinkResult.Blocked
        applySynced(next)
        return DeepLinkResult.Opened(id, resolved.params)
    }
}
