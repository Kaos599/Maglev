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

/** The label of a tab: Transfers for the root, else its first path segment, capitalised. */
internal fun tabLabel(id: String): String {
    if (id == "/") return "Transfers"
    val name = id.trim('/').substringBefore('/')
    return name.replaceFirstChar { it.uppercase() }
}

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
