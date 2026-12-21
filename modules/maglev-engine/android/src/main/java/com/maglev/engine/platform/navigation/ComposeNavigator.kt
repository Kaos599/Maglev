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

    override fun push(href: Href): Boolean {
        val resolved = resolveHref(href)
        return apply(state.push(rules, resolved.id, resolved.params))
    }

    override fun replace(href: Href): Boolean {
        val resolved = resolveHref(href)
        return apply(state.replace(rules, resolved.id, resolved.params))
    }

    /** expo-router's navigate is a push in this port (navigation.tsx, useRouter). */
    override fun navigate(href: Href): Boolean = push(href)

    override fun back(): Boolean = apply(state.back())

    override fun dismissTo(href: Href): Boolean {
        val resolved = resolveHref(href)
        return apply(state.dismissTo(rules, resolved.id, resolved.params))
    }

    override fun dismissAll(): Boolean = apply(state.dismissAll())

    override fun setParams(params: Map<String, String?>): Boolean = apply(state.setParams(params))

    override fun canGoBack(): Boolean = state.stack.size > 1

    override fun canDismiss(): Boolean = state.stack.size > 1

    /** The guard resolved (engine ready, onboarding done): the stack restarts at that mode's root. */
    fun setMode(mode: NavMode) {
        apply(state.setMode(mode))
    }

    /** The visible tab, without touching the stack. */
    fun switchTab(tab: String): Boolean = apply(state.switchTab(tab))

    /** Opens a tab root, as the tab bar does: select the tab and drop everything above it. */
    fun openTab(tab: String): Boolean = apply(state.switchTab(tab).dismissTo(rules, tab))

    /**
     * Android's back. Pops if there is a screen to pop; at a tab root other than [anchorTab] it
     * returns to the anchor (Issue #77: Back on a tab goes to Transfers, not out of the app);
     * otherwise it returns false and the system finishes the activity.
     */
    fun handleBack(anchorTab: String = NavigationState.MAIN_ROOT): Boolean {
        if (apply(state.back())) return true
        if (tabIdFor(state.tab) != tabIdFor(anchorTab)) return openTab(anchorTab)
        return false
    }

    /** Whether [handleBack] has something to do, so a BackHandler knows whether to enable itself. */
    fun canHandleBack(anchorTab: String = NavigationState.MAIN_ROOT): Boolean =
        state.stack.size > 1 || tabIdFor(state.tab) != tabIdFor(anchorTab)

    /** Opens a screen from a tip or a link: a tab is selected, anything else pushes with its focus. */
    override fun open(route: String, focus: String?): Boolean =
        if (tabs().any { it.id == route }) {
            openTab(route)
        } else {
            push(if (focus == null) Href.Path(route) else Href.Named(route, mapOf("focus" to focus)))
        }

    /** The tabs this build knows, in registry order. */
    fun tabs(routes: List<Destination> = DESTINATIONS): List<Destination> = tabDestinations(routes)

    /**
     * A link from outside the app. A link to a tab selects that tab (cold or warm); any other
     * link pushes, as a tap inside the app would. An [initial] link is a launch link, and
     * expo-router's anchor applies (unstable_settings.anchor = '(tabs)' in app/_layout.tsx):
     * it gets the mode's root underneath it so Back lands on the shell instead of leaving the
     * app.
     */
    fun openDeepLink(link: String, initial: Boolean = false): DeepLinkResult {
        val resolved = DeepLinks.resolve(link) ?: return DeepLinkResult.Unmatched
        val id = resolved.destination.id
        if (!rules.allows(state.mode, id)) return DeepLinkResult.Blocked
        val isTab = tabs().any { it.id == id }
        val next = when {
            // A tab is selected, not stacked, whether the link is cold or warm.
            isTab -> state.dismissTo(rules, id, resolved.params)?.switchTab(id)
            initial -> state.setMode(state.mode).push(rules, id, resolved.params)
            else -> state.push(rules, id, resolved.params)
        }
        if (next == null) return DeepLinkResult.Blocked
        apply(next)
        return DeepLinkResult.Opened(id, resolved.params)
    }
}
