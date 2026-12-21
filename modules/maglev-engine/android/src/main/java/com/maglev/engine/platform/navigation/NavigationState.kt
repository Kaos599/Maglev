package com.maglev.engine.platform.navigation

import java.net.URLDecoder

/** Which guard the app is in: a working app, the first run, or no engine. */
internal enum class NavMode { MAIN, ONBOARDING, UNAVAILABLE }

/**
 * One screen on the back stack.
 *
 * [destination] is the route the entry was opened for, in the model's names: the registry ids
 * (a pattern such as `/torrent/[id]`, never the concrete path, because the screen registry is
 * keyed by the pattern), with the main root stored as [NavigationState.MAIN_ROOT] and read as
 * the registry's `/` at every boundary. [params] is everything the screen can read (captured
 * path values, query values and later setParams), and it is also what fills the `[name]` slots
 * of the pathname, as expo-router fills them.
 *
 * [key] is the entry's identity: a push or a replace allocates a new one (a replace is a new
 * screen even on the same pathname), setParams keeps it. 0 is an entry built by hand.
 */
internal data class NavEntry(
    val destination: String,
    val params: Map<String, String> = emptyMap(),
    val key: Long = 0,
)

/**
 * The stack slot a mounted screen belongs to: the entry it was mounted for. A screen mounts
 * when the host shows it, so its slot is the top entry at that moment. Entries only change at
 * the end of the stack, so the index does not move while the screen stays mounted.
 */
internal data class ScreenSlot(
    val index: Int,
    val destination: String,
    /** The entry at mount, kept for when the slot is later held by another destination. */
    val entry: NavEntry,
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
 * The navigation host's state, 1:1 with specs/expo-port/Navigation.tla and with the
 * TypeScript facade (navigationState.ts): a back stack, the guard mode and the visible tab.
 * A navigation the guard forbids returns null, the model's "the action cannot happen",
 * rather than changing the stack.
 */
internal data class NavigationState(
    val mode: NavMode = NavMode.MAIN,
    val stack: List<NavEntry> = listOf(NavEntry(MAIN_ROOT)),
    val tab: String = MAIN_ROOT,
    val nextKey: Long = 1,
) {
    val top: NavEntry get() = stack.last()

    /** The registry id of the screen on top: the main root reads as the registry's "/". */
    val destinationId: String get() = canonicalId(top.destination)

    /**
     * A key no live entry has: the stored counter, or above the stack's keys when a state
     * was built by hand without one. A key is never reused, so a screen kept for an older
     * entry can never be mistaken for a newer one after a back and a push.
     */
    private fun allocateKey(): Pair<Long, Long> {
        val highest = stack.maxOfOrNull { it.key } ?: 0L
        val key = maxOf(nextKey, highest + 1)
        return key to key + 1
    }

    fun push(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? {
        if (!rules.allows(mode, destination)) return null
        val (key, next) = allocateKey()
        return copy(nextKey = next, stack = stack + NavEntry(destination, params, key))
    }

    /** Swaps the top screen for a new entry: the new screen never reuses the old one's identity. */
    fun replace(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? {
        if (!rules.allows(mode, destination)) return null
        val (key, next) = allocateKey()
        return copy(nextKey = next, stack = stack.dropLast(1) + NavEntry(destination, params, key))
    }

    /** The back button: null at the root, where the host hands the press to Android. */
    fun back(): NavigationState? = if (stack.size <= 1) null else copy(stack = stack.dropLast(1))

    /** Dismiss every screen above the stack root. */
    fun dismissAll(): NavigationState? = if (stack.size <= 1) null else copy(stack = stack.take(1))

    /**
     * Pops back to [destination] when it is already in the stack (the nearest one to the top),
     * otherwise replaces only the current screen with it, as expo-router's dismissTo does.
     */
    fun dismissTo(rules: NavRules, destination: String, params: Map<String, String> = emptyMap()): NavigationState? {
        if (!rules.allows(mode, destination)) return null
        val index = stack.indexOfLast { canonicalId(it.destination) == canonicalId(destination) }
        if (index >= 0) return copy(stack = stack.take(index + 1))
        val (key, next) = allocateKey()
        return copy(nextKey = next, stack = stack.dropLast(1) + NavEntry(destination, params, key))
    }

    fun switchTab(tab: String): NavigationState = copy(tab = modelId(tab))

    /**
     * The tab follows the top screen when it is a tab destination, so the pathname, the tab
     * and the stack agree. The shell reads the shown tab from the pathname, so the state must
     * too; a screen that is not a tab leaves the tab where it was.
     */
    fun syncTab(tabIds: Set<String>): NavigationState {
        val id = destinationId
        return if (id in tabIds && canonicalId(tab) != id) switchTab(id) else this
    }

    /** The guard resolved: the stack restarts at that mode's root, as a new entry. */
    fun setMode(mode: NavMode): NavigationState {
        val (key, next) = allocateKey()
        return copy(mode = mode, stack = listOf(NavEntry(rootFor(mode), key = key)), nextKey = next)
    }

    /**
     * One screen's href, with [name] slots filled from its params: what usePathname returns
     * for it. Always rooted, whatever form the destination was stored in, and never carrying
     * search or hash.
     */
    fun pathname(entry: NavEntry = top): String {
        var path = canonicalId(entry.destination)
        path = path.substringBefore('#').substringBefore('?')
        for ((key, value) in entry.params) path = path.replaceFirst("[$key]", value)
        return path
    }

    /**
     * One screen's pathname split the way useSegments returns it: the file-route pattern with
     * its group directories, not the values. "/torrent/abc" -> ["torrent", "[id]"],
     * "/settings" -> ["(tabs)", "settings"], and the tab index -> ["(tabs)"].
     */
    fun segments(entry: NavEntry = top): List<String> {
        val path = pathname(entry)
        val destination = RouteMatcher.match(path)?.destination
            ?: DESTINATIONS.firstOrNull { it.id == canonicalId(entry.destination) }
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

    /** One path segment, decoded like decodeURIComponent: '+' stays literal, a bad escape stays as written. */
    private fun decodeSegment(value: String): String = try {
        URLDecoder.decode(value.replace("+", "%2B"), "UTF-8")
    } catch (_: IllegalArgumentException) {
        value
    }

    /**
     * One screen's params: dynamic route values and query values together, as
     * useLocalSearchParams returns them for that route. The entry's stored params win, as
     * expo-router's route.params do: resolveHref already let the path win over a same-named
     * query when the entry was made, and setParams writes here. A path value only fills a name
     * the entry does not store, and a stored value that is still the raw path segment becomes
     * the decoded one, because expo-router decodes a path segment before storing it. A query
     * or setParams value is already decoded and is kept exactly as stored.
     */
    fun localParams(entry: NavEntry = top): Map<String, String> {
        val params = entry.params.toMutableMap()
        for ((name, value) in capturedParams(pathname(entry))) {
            if (params[name] == null || params[name] == value) params[name] = decodeSegment(value)
        }
        return params
    }

    /**
     * Sets params on the top screen without moving the stack or changing the screen's
     * identity. A null value clears the key.
     */
    fun setParams(params: Map<String, String?>): NavigationState {
        val entry = top
        val merged = entry.params.toMutableMap()
        for ((key, value) in params) {
            if (value == null) merged.remove(key) else merged[key] = value
        }
        return copy(stack = stack.dropLast(1) + entry.copy(params = merged))
    }

    /** The slot of a screen mounting now: it is the shown one, so the top entry is its own. */
    fun mountSlot(): ScreenSlot = ScreenSlot(stack.size - 1, top.destination, top)

    /**
     * The entry a slot shows: its own stack entry while that entry still holds the slot (the
     * same key, so setParams stays live and a replace does not), otherwise the entry it
     * mounted with.
     */
    fun slotEntry(slot: ScreenSlot): NavEntry {
        val entry = stack.getOrNull(slot.index)
        return if (entry != null && sameEntry(entry, slot.entry)) entry else slot.entry
    }

    /**
     * Whether [entry] is the one a slot mounted for: the same key, or the same destination
     * when either entry has no key (one built by hand).
     */
    private fun sameEntry(entry: NavEntry, mounted: NavEntry): Boolean {
        if (entry.key != 0L && mounted.key != 0L) return entry.key == mounted.key
        return entry.destination == mounted.destination
    }

    /**
     * Whether a slot is the shown screen. A stack screen is shown only when it is the top
     * entry itself. A tab is shown by destination: the shell reads the shown tab from the
     * pathname and keeps every visited tab mounted, so the active tab is the one on top.
     */
    fun slotFocused(slot: ScreenSlot, tabIds: Set<String>): Boolean {
        val shown = slotEntry(slot)
        if (canonicalId(shown.destination) != canonicalId(top.destination)) return false
        return canonicalId(slot.destination) in tabIds || slot.index == stack.size - 1
    }

    companion object {
        /**
         * The root destinations. The model names the main root `transfers`
         * (specs/expo-port/Navigation.tla); the registry's id for that tab is `/`, which is
         * what every boundary reads and writes through [canonicalId].
         */
        const val MAIN_ROOT = "transfers"
        const val ONBOARDING_ROOT = "onboarding"
        const val ERROR_ROOT = "engine-error"

        fun rootFor(mode: NavMode): String = when (mode) {
            NavMode.MAIN -> MAIN_ROOT
            NavMode.ONBOARDING -> ONBOARDING_ROOT
            NavMode.UNAVAILABLE -> ERROR_ROOT
        }

        /**
         * The navigation state a launch path starts from, 1:1 with the TypeScript facade's
         * stateForLink. A tab is the whole root screen (the tabs layout holds it); any other
         * screen is pushed over [anchor] so Back lands on the tab shell. The path is parsed
         * like any href, so a path value wins over a same-named query value. [anchor] and
         * [tabIds] are registry ids; the returned stack stores the model's names.
         */
        fun stateForLink(path: String, anchor: String, tabIds: Set<String>): NavigationState {
            val anchorId = canonicalId(anchor)
            val match = RouteMatcher.match(path)
            if (match != null && match.destination.id in tabIds) {
                val id = match.destination.id
                val params = resolveHref(Href.Path(path)).params
                return seeded(modelId(id), NavEntry(modelId(id), params))
            }
            val tab = modelId(if (anchorId in tabIds) anchorId else canonicalId(MAIN_ROOT))
            if (match == null) return seeded(tab, NavEntry(modelId(anchorId)))
            val resolved = resolveHref(Href.Path(path))
            return seeded(tab, NavEntry(modelId(anchorId)), NavEntry(modelId(resolved.id), resolved.params))
        }

        /** A launch stack: entries 1..n, and the counter after them. */
        private fun seeded(tab: String, vararg entries: NavEntry): NavigationState {
            val stack = entries.mapIndexed { i, entry -> entry.copy(key = (i + 1).toLong()) }
            return NavigationState(tab = tab, stack = stack, nextKey = stack.size + 1L)
        }
    }
}
