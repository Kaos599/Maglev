package com.maglev.engine.platform.navigation

/**
 * What a screen reads about its own place in the stack: its destination and params (from its
 * slot's entry, like useLocalSearchParams), and the focused route's pathname, segments and
 * tab (like usePathname, useSegments and the shell's tab, which expo-router defines globally).
 */
internal data class RouteContext(
    val destination: String,
    val params: Map<String, String>,
    val pathname: String,
    val segments: List<String>,
    val tab: String,
) {
    companion object {
        fun of(state: NavigationState, slot: ScreenSlot = state.mountSlot()): RouteContext {
            val entry = state.slotEntry(slot)
            return RouteContext(
                destination = canonicalId(entry.destination),
                params = state.localParams(entry),
                pathname = state.pathname(),
                segments = state.segments(),
                tab = canonicalId(state.tab),
            )
        }
    }
}

/**
 * The operations a screen may ask of the host: expo-router's Router. Each returns true when
 * the move happened; a guard that refuses leaves the stack as it is and returns false.
 */
internal interface Router {
    fun push(href: Href): Boolean
    fun replace(href: Href): Boolean
    fun navigate(href: Href): Boolean
    fun back(): Boolean
    fun dismissTo(href: Href): Boolean
    fun dismissAll(): Boolean
    fun setParams(params: Map<String, String?>): Boolean
    fun canGoBack(): Boolean
    fun canDismiss(): Boolean
}

/**
 * What a Compose screen may ask of the host: the Router, plus [open], the port's one-call way
 * to follow a tip's action. A tab destination is selected (the tab bar stays); anything else
 * opens on top, carrying [focus] so a settings screen can highlight the row it names.
 */
internal interface ComposeNavigation : Router {
    fun open(route: String, focus: String? = null): Boolean
}
