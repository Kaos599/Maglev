package com.maglev.engine.platform.navigation

/**
 * What a screen reads about its own place in the stack: its destination, the params its path
 * carried, the pathname and segments expo-router's hooks returned, and the visible tab.
 */
internal data class RouteContext(
    val destination: String,
    val params: Map<String, String>,
    val pathname: String,
    val segments: List<String>,
    val tab: String,
) {
    companion object {
        fun of(state: NavigationState): RouteContext = RouteContext(
            destination = state.destinationId,
            params = state.localParams,
            pathname = state.pathname,
            segments = state.segments,
            tab = state.tab,
        )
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
