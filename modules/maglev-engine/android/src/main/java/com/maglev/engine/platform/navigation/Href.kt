package com.maglev.engine.platform.navigation

/**
 * What expo-router called an Href: a path, or a path plus params. Kept as the same union so a
 * call site such as `push({ pathname: '/add-torrent', params: { source } })` still reads the
 * same after the port.
 */
internal sealed interface Href {
    /** A path, maybe concrete (`/torrent/abc?x=1`): it is matched against the registry like a link. */
    data class Path(val path: String) : Href

    /**
     * A pathname and the params that go with it. The pathname may be a route pattern
     * (`/torrent/[id]`) or a concrete path; the destination is always the registry's pattern.
     */
    data class Named(val pathname: String, val params: Map<String, String> = emptyMap()) : Href
}

/**
 * A registry destination and its params. [params] is everything the screen reads; [pathParams]
 * is only what the path captured, which is what fills the `[name]` slots of the pathname.
 */
internal data class ResolvedHref(
    val id: String,
    val params: Map<String, String>,
    val pathParams: Map<String, String>,
)

private fun fillSlots(pattern: String, params: Map<String, String>): String {
    var path = pattern
    for ((key, value) in params) path = path.replace("[$key]", value).replace("[...$key]", value)
    return path
}

/**
 * Splits an Href into the registry destination id and its params.
 *
 * The id is always the pattern the registry keys screens by (`/torrent/[id]`), never the
 * concrete path (`/torrent/abc`): the slots are filled only in the pathname a screen reads.
 * A concrete path resolves through the same matcher as a deep link, so its captured values
 * are the path's params and a query value is not. A pattern with an unfilled slot stays a
 * pattern, and a path no screen matches is kept as written.
 *
 * Href.Path's query is split into params here, as DeepLinks.resolve does.
 *
 * The TypeScript facade (nav.ts, resolveHref) fills the slots into the id instead. That works
 * there only because its host re-matches the pathname before it looks a screen up; the Kotlin
 * host looks the id up directly, so the pattern has to survive.
 */
internal fun resolveHref(href: Href): ResolvedHref {
    val raw = when (href) {
        is Href.Path -> href.path
        is Href.Named -> href.pathname
    }.substringBefore('#')
    val path = raw.substringBefore('?')
    val query = DeepLinks.queryOf(raw)
    val explicit = if (href is Href.Named) href.params else emptyMap()
    val concrete = fillSlots(path, explicit)
    // Only a fully concrete path matches: a leftover slot would be captured as its own literal.
    val match = if ('[' in concrete) null else RouteMatcher.match(concrete)
    val pattern = match?.destination?.id
    // A concrete path for a dynamic route resolves to the pattern the registry keys screens by.
    // A path that already names a screen keeps the form the caller wrote (the model accepts a
    // relative name): destinationId roots it at the boundary.
    if (pattern != null && pattern != canonicalId(path)) {
        return ResolvedHref(
            id = pattern,
            params = match.params + query + explicit,
            pathParams = match.params,
        )
    }
    return ResolvedHref(
        id = path,
        params = query + explicit,
        pathParams = explicit.filterKeys { path.contains("[$it]") || path.contains("[...$it]") },
    )
}
