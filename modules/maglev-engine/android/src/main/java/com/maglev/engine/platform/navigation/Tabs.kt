package com.maglev.engine.platform.navigation

/**
 * The tab shell's entries, as expo-router's Tabs layout declared them: the screens whose file
 * sits under app/(tabs)/, read from the route registry so a new tab file shows up without a
 * second list. The order is the registry's; the visible order and the hidden tabs are a saved
 * setting (tabPrefs on the React Native side), so a caller that has them passes its own list.
 */
internal fun tabDestinations(routes: List<Destination> = DESTINATIONS): List<Destination> =
    routes.filter { it.kind == "screen" && it.file.startsWith("app/(tabs)/") }

/**
 * The destination ids a declared screen name covers. `(tabs)` covers every tab file, and a
 * plain name covers itself and everything under it. This is what the stack's guard allows.
 */
internal fun hrefsForScreen(name: String, routes: List<Destination> = DESTINATIONS): List<String> {
    if (name == "(tabs)") return routes.filter { it.file.startsWith("app/(tabs)/") }.map { it.id }
    val id = if (name.startsWith("/")) name else "/$name"
    return routes.filter { it.id == id || it.id.startsWith("$id/") }.map { it.id }
}

/**
 * Tab preferences as the React Native side saved them (components/tabs/tabPrefs.ts): the bar
 * order, the tabs turned off and any title override. Ids are registry ids; the React Native
 * store names the root "index", which is "/" here.
 */
internal data class TabPrefs(
    val order: List<String> = emptyList(),
    val hidden: Set<String> = emptySet(),
    val titles: Map<String, String> = emptyMap(),
)

/** Tabs that cannot be hidden, as tabPrefs.ts keeps them: Transfers and Settings. */
internal val LOCKED_TABS: List<String> = listOf("/", "/settings")

/**
 * The tabs on the bar: the saved order first (a tab the install has not seen is appended in
 * registry order, as tabPrefs.ts normalizes it), the hidden ones dropped (the Assistant tab
 * also needs Settings > Assistant on), and never empty: the locked tabs are always there.
 */
internal fun visibleTabs(
    prefs: TabPrefs = TabPrefs(),
    assistantEnabled: Boolean = true,
    routes: List<Destination> = DESTINATIONS,
): List<Destination> {
    val all = tabDestinations(routes)
    val byId = all.associateBy { it.id }
    val ordered = prefs.order.distinct().mapNotNull { byId[it] } + all.filter { it.id !in prefs.order }
    val shown = ordered.filter { it.id !in prefs.hidden && (it.id != "/assistant" || assistantEnabled) }
    return LOCKED_TABS.fold(shown) { acc, id ->
        val tab = byId[id]
        if (tab == null || acc.any { it.id == id }) acc else acc + tab
    }
}

/** The title of each tab in app/(tabs)/_layout.tsx, before any saved title. */
private val DEFAULT_TAB_TITLES = mapOf(
    "/" to "Transfers",
    "/search" to "Search",
    "/feeds" to "Feeds",
    "/settings" to "Settings",
    "/assistant" to "Assistant",
    "/browse" to "Browser",
)

/**
 * The label of a tab: a saved title, else the layout's title, else the id without its slash,
 * capitalised. The root is Transfers, and /browse is Browser, as the app names it.
 */
internal fun tabLabel(id: String, titles: Map<String, String> = emptyMap()): String {
    titles[id]?.let { return it }
    DEFAULT_TAB_TITLES[id]?.let { return it }
    return id.trimStart('/').replaceFirstChar { it.uppercase() }
}

/**
 * The registry id of a destination: rooted, and the main root is the registry's "/".
 *
 * The model names the main root "transfers" (the Navigation.tla name) and stores that name in
 * its stack; every boundary (route context, pathname, screen lookup, tab bar, links) speaks
 * registry ids, so this is the one place the two names meet. The TypeScript facade compares the
 * names directly (state.tab === tab.id, destinationId === 'transfers'), which is the bug this
 * avoids on the Kotlin side.
 */
internal fun canonicalId(destination: String): String = when {
    destination == NavigationState.MAIN_ROOT -> "/"
    destination.startsWith("/") -> destination
    else -> "/$destination"
}

/** The model id of a registry id: "/" is the main root, transfers. Every other id is its own. */
internal fun modelId(destination: String): String =
    if (destination == "/") NavigationState.MAIN_ROOT else destination

/**
 * The pixel icon of a tab, by the names in the generated icon set. The browse tab's animated
 * RN glyph has no Compose icon yet, so it uses the browser page icon until the glyph is ported.
 */
internal fun tabIcon(id: String): String = when (id) {
    "/" -> "tab-transfers"
    "/search" -> "tab-search"
    "/feeds" -> "tab-feeds"
    "/settings" -> "tab-settings"
    "/assistant" -> "tab-assistant"
    "/browse" -> "browser"
    else -> "grid"
}
