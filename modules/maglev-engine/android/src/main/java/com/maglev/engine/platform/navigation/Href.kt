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
     * (`/torrent/[id]`) or a concrete path; its `[name]` slots are filled from [params].
     */
    data class Named(val pathname: String, val params: Map<String, String> = emptyMap()) : Href
}

/** A destination id and everything a screen reads for it. */
internal data class ResolvedHref(
    val id: String,
    val params: Map<String, String>,
)

/** An object Href's pathname with its [name] slots filled. */
private fun fillSlots(pathname: String, params: Map<String, String>): String {
    var path = pathname
    for ((key, value) in params) path = path.replace("[$key]", value).replace("[...$key]", value)
    return path
}

/**
 * Splits an Href into the destination id and its params, 1:1 with the TypeScript facade's
 * resolveHref (nav.ts): a string is a path plus its decoded query, an object fills its
 * `[name]` slots from its params, and the path is then matched, so `/download/dl_abc`
 * becomes the `/download/[id]` destination with `{ id: 'dl_abc' }`.
 *
 * The path's own values win over a same-named query value, as expo-router's parseQueryParams
 * skips a name the route already captured, and a repeated query key keeps its first value,
 * as URLSearchParams.get reads it. A path no screen matches is kept as written.
 */
internal fun resolveHref(href: Href): ResolvedHref {
    val pathname: String
    val explicit: Map<String, String>
    when (href) {
        is Href.Path -> {
            pathname = href.path.substringBefore('#').substringBefore('?')
            explicit = DeepLinks.queryOf(href.path)
        }
        is Href.Named -> {
            pathname = href.pathname
            explicit = href.params
        }
    }
    val filled = fillSlots(pathname, explicit)
    val match = RouteMatcher.match(filled)
    if (match == null) return ResolvedHref(filled, explicit)
    val params = LinkedHashMap(explicit)
    // The path's captured values override the query (or an object param of the same name).
    params.putAll(match.params)
    return ResolvedHref(match.destination.id, params)
}
