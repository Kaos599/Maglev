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

    /** The destination id of the screen on top. */
    val destinationId: String get() = top.destination

    /** The href of the top screen, with [name] slots filled. This is what usePathname returned. */
    val pathname: String
        get() {
            val entry = top
            // expo-router's pathname is always rooted, whatever form the destination was stored in.
            var path = if (entry.destination.startsWith("/")) entry.destination else "/${entry.destination}"
            for ((key, value) in entry.params) path = path.replace("[$key]", value)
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

    fun push(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? =
        if (!rules.allows(mode, destination)) null else copy(stack = stack + NavEntry(destination, params))

    fun replace(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? =
        if (!rules.allows(mode, destination)) null
        else copy(stack = stack.dropLast(1) + NavEntry(destination, params))

    /** The back button: null at the root, where the host hands the press to Android. */
    fun back(): NavigationState? = if (stack.size <= 1) null else copy(stack = stack.dropLast(1))

    /** Dismiss every screen above the stack root. */
    fun dismissAll(): NavigationState? = if (stack.size <= 1) null else copy(stack = stack.take(1))

    /**
     * Sets params on the top screen without moving the stack. A null value clears the key, as
     * expo-router's setParams({ key: undefined }) did.
     */
    fun setParams(params: Map<String, String?>): NavigationState {
        val entry = top
        val merged = LinkedHashMap(entry.params)
        for ((key, value) in params) {
            if (value == null) merged.remove(key) else merged[key] = value
        }
        return copy(stack = stack.dropLast(1) + entry.copy(params = merged))
    }

    fun dismissTo(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? =
        if (!rules.allows(mode, destination)) null else copy(stack = listOf(NavEntry(destination, params)))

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
