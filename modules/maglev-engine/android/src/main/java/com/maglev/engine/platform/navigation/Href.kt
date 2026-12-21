package com.maglev.engine.platform.navigation

/**
 * What expo-router called an Href: a path, or a path plus params. Kept as the same union so a
 * call site such as `push({ pathname: '/add-torrent', params: { source } })` still reads the
 * same after the port.
 */
internal sealed interface Href {
    /** A bare path, taken as the destination id exactly as written. */
    data class Path(val path: String) : Href

    /** A destination id whose `[name]` slots are filled from [params], which travel with it. */
    data class Named(val pathname: String, val params: Map<String, String> = emptyMap()) : Href
}

/** A destination id and the params that go with it, after [resolveHref]. */
internal data class ResolvedHref(val id: String, val params: Map<String, String>)

/**
 * Splits an Href into the destination id and its params, filling [name] slots from params.
 * The TypeScript facade (nav.ts, resolveHref) follows the same rule.
 */
internal fun resolveHref(href: Href): ResolvedHref = when (href) {
    is Href.Path -> ResolvedHref(href.path, emptyMap())
    is Href.Named -> {
        var id = href.pathname
        for ((key, value) in href.params) {
            id = id.replace("[$key]", value).replace("[...$key]", value)
        }
        ResolvedHref(id, href.params)
    }
}
