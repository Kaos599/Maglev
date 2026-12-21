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
 * screen that calls push, replace, back, dismissTo, setParams or a tab lands where it did on
 * the React Native side. There is no second model: every action is a method of the state.
 *
 * This class is also the id boundary: the model names its main root `transfers`, the registry
 * calls it `/`, and every method here converts with [modelId] / [canonicalId] before it reads
 * or writes the state. The TypeScript facade still compares the two names directly.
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
     * Applies [next] with the visible tab kept on the stack: the tab is the top when the top is
     * a tab root (a push of a tab, a link, Back to one), else the tab the stack sits in. The
     * model leaves the tab alone on a stack move (Navigation.tla: UNCHANGED tab), so the
     * facade syncs it here instead of letting it drift.
     */
    private fun applySynced(next: NavigationState?): Boolean = apply(next?.let(::synced))

    private fun synced(next: NavigationState): NavigationState {
        val top = canonicalId(next.top.destination)
        val root = canonicalId(next.stack.first().destination)
        val tab = when {
            isTab(top) -> top
            isTab(root) -> root
            else -> return next
        }
        return next.switchTab(modelId(tab))
    }

    /** Whether [id] (a registry id) is one of the tab shell's destinations. */
    private fun isTab(id: String): Boolean = tabDestinations().any { it.id == id }

    override fun push(href: Href): Boolean {
        val resolved = resolveHref(href)
        return applySynced(state.push(rules, modelId(resolved.id), resolved.params, resolved.pathParams))
    }

    override fun replace(href: Href): Boolean {
        val resolved = resolveHref(href)
        return applySynced(state.replace(rules, modelId(resolved.id), resolved.params, resolved.pathParams))
    }

    /** expo-router's navigate is a push in this port (navigation.tsx, useRouter). */
    override fun navigate(href: Href): Boolean = push(href)

    override fun back(): Boolean = applySynced(state.back())

    override fun dismissTo(href: Href): Boolean {
        val resolved = resolveHref(href)
        return applySynced(state.dismissTo(rules, modelId(resolved.id), resolved.params, resolved.pathParams))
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
    fun switchTab(tab: String): Boolean = apply(state.switchTab(modelId(tab)))

    /** Opens a tab root, as the tab bar does: select the tab and drop everything above it. */
    fun openTab(tab: String): Boolean {
        val target = modelId(tab)
        retainTab()
        val saved = tabEntries[target]
        val next = state.dismissTo(
            rules,
            saved?.destination ?: target,
            saved?.params ?: emptyMap(),
            saved?.pathParams ?: emptyMap(),
        )
        return applySynced(next?.switchTab(target))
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
        val anchor = modelId(anchorTab)
        if (canonicalId(state.top.destination) == canonicalId(anchor)) return false
        if (!rules.allows(state.mode, anchor)) return false
        return openTab(anchor)
    }

    /** Whether [handleBack] has something to do, so a BackHandler knows whether to enable itself. */
    fun canHandleBack(anchorTab: String = NavigationState.MAIN_ROOT): Boolean {
        if (state.stack.size > 1) return true
        val anchor = modelId(anchorTab)
        return canonicalId(state.top.destination) != canonicalId(anchor) && rules.allows(state.mode, anchor)
    }

    /** Opens a screen from a tip or a link: a tab is selected, anything else pushes with its focus. */
    override fun open(route: String, focus: String?): Boolean =
        if (isTab(canonicalId(route))) {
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
     * link pushes, as a tap inside the app would. An [initial] link is a launch link, and
     * expo-router's anchor applies (unstable_settings.anchor = '(tabs)' in app/_layout.tsx):
     * it gets the mode's root underneath it so Back lands on the shell instead of leaving the
     * app.
     */
    fun openDeepLink(link: String, initial: Boolean = false): DeepLinkResult {
        val resolved = DeepLinks.resolve(link) ?: return DeepLinkResult.Unmatched
        val id = modelId(resolved.destination.id)
        if (!rules.allows(state.mode, id)) return DeepLinkResult.Blocked
        val next = when {
            // A tab is selected, not stacked, whether the link is cold or warm.
            isTab(canonicalId(id)) -> {
                retainTab()
                state.dismissTo(rules, id, resolved.params, resolved.pathParams)?.switchTab(id)
            }
            initial -> state.setMode(state.mode).push(rules, id, resolved.params, resolved.pathParams)
            else -> state.push(rules, id, resolved.params, resolved.pathParams)
        }
        if (next == null) return DeepLinkResult.Blocked
        applySynced(next)
        return DeepLinkResult.Opened(resolved.destination.id, resolved.params)
    }
}
