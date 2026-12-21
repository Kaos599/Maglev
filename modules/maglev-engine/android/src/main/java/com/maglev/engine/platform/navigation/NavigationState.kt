package com.maglev.engine.platform.navigation

/** Which guard the app is in: a working app, the first run, or no engine. */
internal enum class NavMode { MAIN, ONBOARDING, UNAVAILABLE }

/** One screen on the back stack. */
internal data class NavEntry(val destination: String, val params: Map<String, String> = emptyMap())

/**
 * Which screens a mode may show. The sets come from the host's route policy; this is the
 * filter the model calls Allowed, so a blocked screen is never pushed.
 */
internal data class NavRules(
    val mainOnly: Set<String>,
    val onboardingOnly: Set<String>,
) {
    fun allows(mode: NavMode, destination: String): Boolean = when (mode) {
        NavMode.MAIN -> destination !in onboardingOnly
        NavMode.ONBOARDING, NavMode.UNAVAILABLE -> destination !in mainOnly
    }
}

/**
 * The navigation host's state, 1:1 with specs/expo-port/Navigation.tla: a back stack, the
 * guard mode and the visible tab. A navigation the guard forbids returns null, the model's
 * "the action cannot happen", rather than changing the stack.
 */
internal data class NavigationState(
    val mode: NavMode = NavMode.MAIN,
    val stack: List<NavEntry> = listOf(NavEntry(MAIN_ROOT)),
    val tab: String = "transfers",
) {
    val top: NavEntry get() = stack.last()

    fun push(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? =
        if (!rules.allows(mode, destination)) null else copy(stack = stack + NavEntry(destination, params))

    fun replace(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? =
        if (!rules.allows(mode, destination)) null
        else copy(stack = stack.dropLast(1) + NavEntry(destination, params))

    /** The back button: null at the root, where the host hands the press to Android. */
    fun back(): NavigationState? = if (stack.size <= 1) null else copy(stack = stack.dropLast(1))

    /**
     * Pops back to [destination] when it is already in the stack (the nearest one to the top),
     * otherwise replaces only the current screen with it, as expo-router's dismissTo does.
     */
    fun dismissTo(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? {
        if (!rules.allows(mode, destination)) return null
        val index = stack.indexOfLast { it.destination == destination }
        if (index >= 0) return copy(stack = stack.take(index + 1))
        return copy(stack = stack.dropLast(1) + NavEntry(destination, params))
    }

    fun switchTab(tab: String): NavigationState = copy(tab = tab)

    /** The guard resolved: the stack restarts at that mode's root. */
    fun setMode(mode: NavMode): NavigationState = copy(mode = mode, stack = listOf(NavEntry(rootFor(mode))))

    /**
     * The href of the top screen, with [name] slots filled: what usePathname returns. Always
     * rooted, whatever form the destination was stored in, and never carrying search or hash.
     */
    fun pathname(): String {
        val entry = top
        var path = if (entry.destination.startsWith("/")) entry.destination else "/${entry.destination}"
        path = path.substringBefore('#').substringBefore('?')
        for ((key, value) in entry.params) path = path.replaceFirst("[$key]", value)
        return path
    }

    /**
     * The pathname split the way useSegments returns it: the file-route pattern with its group
     * directories, not the values. "/torrent/abc" -> ["torrent", "[id]"], "/settings" ->
     * ["(tabs)", "settings"], and the tab index -> ["(tabs)"].
     */
    fun segments(): List<String> {
        val path = pathname()
        val destination = RouteMatcher.match(path)?.destination ?: DESTINATIONS.firstOrNull { it.id == top.destination }
        if (destination == null) return path.trim('/').split('/').filter { it.isNotEmpty() }
        val parts = destination.file
            .removePrefix("app/")
            .replace(Regex("\\.(tsx|ts|jsx|js)$"), "")
            .split('/')
            .toMutableList()
        if (parts.lastOrNull() == "index") parts.removeAt(parts.lastIndex)
        return parts
    }

    /** The path's [name] values, ignoring a slot the destination left as its own placeholder. */
    private fun capturedParams(path: String): Map<String, String> {
        val match = RouteMatcher.match(path) ?: return emptyMap()
        val captured = linkedMapOf<String, String>()
        for ((name, value) in match.params) {
            if (value != "[$name]" && value != "[...$name]") captured[name] = value
        }
        return captured
    }

    /**
     * The top screen's params: dynamic route values and query values together, as
     * useLocalSearchParams returns them. Stored params win: the pathname already resolved the
     * [name] slots with them, and they are the explicit ones (query or setParams).
     */
    fun localParams(): Map<String, String> = capturedParams(pathname()) + top.params

    companion object {
        const val MAIN_ROOT = "transfers"
        const val ONBOARDING_ROOT = "onboarding"
        const val ERROR_ROOT = "engine-error"

        fun rootFor(mode: NavMode): String = when (mode) {
            NavMode.MAIN -> MAIN_ROOT
            NavMode.ONBOARDING -> ONBOARDING_ROOT
            NavMode.UNAVAILABLE -> ERROR_ROOT
        }
    }
}
