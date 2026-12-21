package com.maglev.engine.platform.navigation

/** Which guard the app is in: a working app, the first run, or no engine. */
internal enum class NavMode { MAIN, ONBOARDING, UNAVAILABLE }

/**
 * One screen on the back stack.
 *
 * [destination] is the registry's route id: a pattern such as `/torrent/[id]`, never the
 * concrete path, because the screen registry is keyed by the pattern. [params] is everything
 * the screen can read (captured path values, query values and later setParams), while
 * [pathParams] is only what the path itself captured: those, and only those, fill the
 * `[name]` slots of [NavigationState.pathname], so a query value or a setParams call never
 * rewrites the path.
 */
internal data class NavEntry(
    val destination: String,
    val params: Map<String, String> = emptyMap(),
    val pathParams: Map<String, String> = params,
)

/**
 * Which screens a mode may show. The sets come from the host's route policy; this is the
 * filter the model calls Allowed, so a blocked screen is never pushed.
 *
 * A set may be written with either name of a route (the model's `transfers` or the registry's
 * `/`), because the policy is generated from the registry while the stack stores model ids.
 */
internal data class NavRules(
    val mainOnly: Set<String>,
    val onboardingOnly: Set<String>,
) {
    fun allows(mode: NavMode, destination: String): Boolean = when (mode) {
        NavMode.MAIN -> !onboardingOnly.names(destination)
        NavMode.ONBOARDING, NavMode.UNAVAILABLE -> !mainOnly.names(destination)
    }

    private fun Set<String>.names(destination: String): Boolean =
        any { canonicalId(it) == canonicalId(destination) }
}

/**
 * The navigation host's state, 1:1 with specs/expo-port/Navigation.tla: a back stack, the
 * guard mode and the visible tab. A navigation the guard forbids returns null, the model's
 * "the action cannot happen", rather than changing the stack.
 */
internal data class NavigationState(
    val mode: NavMode = NavMode.MAIN,
    val stack: List<NavEntry> = listOf(NavEntry(MAIN_ROOT)),
    val tab: String = MAIN_ROOT,
) {
    val top: NavEntry get() = stack.last()

    /** The registry id of the screen on top: the main root reads as the registry's "/". */
    val destinationId: String get() = canonicalId(top.destination)

    /** The href of the top screen, with [name] slots filled from the path's own values. This is what usePathname returned. */
    val pathname: String
        get() {
            val entry = top
            var path = canonicalId(entry.destination)
            for ((key, value) in entry.pathParams) {
                path = path.replace("[$key]", value).replace("[...$key]", value)
            }
            return path
        }

    /** The pathname split on '/', as expo-router's useSegments returned it. */
    val segments: List<String>
        get() {
            val path = pathname.trim('/')
            return if (path.isEmpty()) emptyList() else path.split('/')
        }

    /** The top screen's params: dynamic route values and query values together, as useLocalSearchParams returns them. */
    val localParams: Map<String, String> get() = LinkedHashMap(top.params)

    fun push(
        rules: NavRules,
        destination: String,
        params: Map<String, String> = emptyMap(),
        pathParams: Map<String, String> = params,
    ): NavigationState? =
        if (!rules.allows(mode, destination)) null
        else copy(stack = stack + NavEntry(destination, params, pathParams))

    fun replace(
        rules: NavRules,
        destination: String,
        params: Map<String, String> = emptyMap(),
        pathParams: Map<String, String> = params,
    ): NavigationState? =
        if (!rules.allows(mode, destination)) null
        else copy(stack = stack.dropLast(1) + NavEntry(destination, params, pathParams))

    /** The back button: null at the root, where the host hands the press to Android. */
    fun back(): NavigationState? = if (stack.size <= 1) null else copy(stack = stack.dropLast(1))

    /** Dismiss every screen above the stack root. */
    fun dismissAll(): NavigationState? = if (stack.size <= 1) null else copy(stack = stack.take(1))

    /**
     * Sets params on the top screen without moving the stack. A null value clears the key, as
     * expo-router's setParams({ key: undefined }) did. [pathParams] is not touched: a later
     * setParams cannot rewrite the path the screen was opened with.
     */
    fun setParams(params: Map<String, String?>): NavigationState {
        val entry = top
        val merged = LinkedHashMap(entry.params)
        for ((key, value) in params) {
            if (value == null) merged.remove(key) else merged[key] = value
        }
        return copy(stack = stack.dropLast(1) + entry.copy(params = merged))
    }

    fun dismissTo(
        rules: NavRules,
        destination: String,
        params: Map<String, String> = emptyMap(),
        pathParams: Map<String, String> = params,
    ): NavigationState? =
        if (!rules.allows(mode, destination)) null
        else copy(stack = listOf(NavEntry(destination, params, pathParams)))

    fun switchTab(tab: String): NavigationState = copy(tab = tab)

    /** The guard resolved: the stack restarts at that mode's root. */
    fun setMode(mode: NavMode): NavigationState = copy(mode = mode, stack = listOf(NavEntry(rootFor(mode))))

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
