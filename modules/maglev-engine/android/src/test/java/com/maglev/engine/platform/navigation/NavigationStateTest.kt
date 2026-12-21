package com.maglev.engine.platform.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NavigationStateTest {
    private val rules = NavRules(
        mainOnly = setOf("transfers", "settings"),
        onboardingOnly = setOf("onboarding"),
    )
    private val start = NavigationState()

    @Test
    fun startsWithOneScreen() {
        assertEquals(1, start.stack.size)
        assertEquals("transfers", start.top.destination)
    }

    @Test
    fun pushOpensOnTop() {
        val next = start.push(rules, "settings")!!
        assertEquals(listOf("transfers", "settings"), next.stack.map { it.destination })
    }

    @Test
    fun guardRefusesOnboardingInMainMode() {
        assertNull(start.push(rules, "onboarding"))
    }

    @Test
    fun guardRefusesMainScreenWhileOnboarding() {
        val onboarding = start.setMode(NavMode.ONBOARDING)
        assertNull(onboarding.push(rules, "settings"))
        assertEquals("onboarding", onboarding.push(rules, "onboarding")!!.top.destination)
    }

    @Test
    fun backAtRootIsNull() {
        assertNull(start.back())
    }

    @Test
    fun backRemovesOnlyTheTop() {
        val two = start.push(rules, "settings")!!
        assertEquals(listOf("transfers"), two.back()!!.stack.map { it.destination })
    }

    @Test
    fun replaceKeepsTheDepth() {
        val two = start.push(rules, "settings")!!
        val replaced = two.replace(rules, "transfers")!!
        assertEquals(listOf("transfers", "transfers"), replaced.stack.map { it.destination })
    }

    @Test
    fun dismissToDropsEverythingAbove() {
        val three = start.push(rules, "settings")!!.push(rules, "transfers")!!
        assertEquals(listOf("settings"), three.dismissTo(rules, "settings")!!.stack.map { it.destination })
    }

    @Test
    fun switchTabLeavesTheStack() {
        val next = start.switchTab("search")
        assertEquals("search", next.tab)
        assertEquals(start.stack, next.stack)
    }

    @Test
    fun setModeResetsToThatRoot() {
        assertEquals("onboarding", start.setMode(NavMode.ONBOARDING).top.destination)
        assertEquals("engine-error", start.setMode(NavMode.UNAVAILABLE).top.destination)
        assertEquals("transfers", start.setMode(NavMode.MAIN).top.destination)
    }

    @Test
    fun everyModeShowsAnAllowedTop() {
        for (mode in NavMode.values()) {
            val state = start.setMode(mode)
            assertTrue("$mode shows ${state.top.destination}", rules.allows(mode, state.top.destination))
        }
    }

    @Test
    fun pathnameIsRootedAndFillsParams() {
        val state = start.push(rules, "torrent/[id]", mapOf("id" to "abc"))!!
        assertEquals("/torrent/abc", state.pathname)
        assertEquals(listOf("torrent", "abc"), state.segments)
        assertEquals("/torrent/[id]", state.destinationId)
        assertEquals(mapOf("id" to "abc"), state.localParams)
        // The main root is the registry's "/" on every boundary, not the model's name.
        assertEquals("/", start.pathname)
        assertEquals("/", start.destinationId)
        assertEquals(emptyList<String>(), start.segments)
    }

    @Test
    fun aQueryValueDoesNotFillAPathSlot() {
        val state = start.push(
            rules,
            "/torrent/[id]",
            params = mapOf("id" to "xyz", "q" to "1"),
            pathParams = mapOf("id" to "abc"),
        )!!
        assertEquals("/torrent/abc", state.pathname)
        assertEquals("xyz", state.localParams["id"])
    }

    @Test
    fun pathnameAndSegmentsKeepThePathAsWritten() {
        val state = start.push(rules, "/a//b")!!
        assertEquals("/a//b", state.pathname)
        assertEquals(listOf("a", "", "b"), state.segments)
    }

    @Test
    fun setParamsMergesAndClearsTheTopOnly() {
        val two = start.push(rules, "settings")!!.push(rules, "torrent/[id]", mapOf("id" to "abc"))!!
        val changed = two.setParams(mapOf("id" to null, "q" to "1"))
        assertEquals(mapOf("q" to "1"), changed.top.params)
        assertEquals(emptyMap<String, String>(), changed.stack.first().params)
        // The path was captured when the screen opened; setParams cannot rewrite it.
        assertEquals("/torrent/abc", changed.pathname)
    }

    @Test
    fun theGuardUnderstandsBothNamesOfARoute() {
        val registryRules = NavRules(mainOnly = setOf("/"), onboardingOnly = setOf("/onboarding"))
        val onboarding = start.setMode(NavMode.ONBOARDING)
        assertNull(onboarding.push(registryRules, "transfers"))
        assertNull(onboarding.push(registryRules, "/"))
        assertEquals("onboarding", onboarding.push(registryRules, "onboarding")!!.top.destination)
        assertNull(start.push(registryRules, "/onboarding"))
    }

    @Test
    fun dismissAllKeepsTheRoot() {
        val three = start.push(rules, "settings")!!.push(rules, "transfers")!!
        assertEquals(listOf("transfers"), three.dismissAll()!!.stack.map { it.destination })
        assertNull(start.dismissAll())
    }

    @Test
    fun tabsAreTheTabsGroup() {
        val routes = listOf(
            Destination("/", "app/(tabs)/index.tsx", emptyList(), "screen"),
            Destination("/search", "app/(tabs)/search.tsx", emptyList(), "screen"),
            Destination("/browser", "app/browser.tsx", emptyList(), "screen"),
            Destination("/+native-intent", "app/+native-intent.tsx", emptyList(), "special"),
        )
        assertEquals(listOf("/", "/search"), tabDestinations(routes).map { it.id })
        assertEquals(
            listOf("/", "/assistant", "/browse", "/feeds", "/search", "/settings"),
            tabDestinations().map { it.id },
        )
    }

    @Test
    fun hrefsForScreenCoversTheDeclaredSubtree() {
        assertEquals(hrefsForScreen("(tabs)"), tabDestinations().map { it.id })
        assertEquals(listOf("/engine-error"), hrefsForScreen("engine-error"))
        assertEquals(listOf("/torrent/[id]"), hrefsForScreen("torrent/[id]"))
        assertTrue(hrefsForScreen("settings").contains("/settings/about"))
        assertTrue(hrefsForScreen("no-such-screen").isEmpty())
    }

    @Test
    fun tabLabelsAndIconsFollowTheIds() {
        assertEquals("Transfers", tabLabel("/"))
        assertEquals("Search", tabLabel("/search"))
        assertEquals("Settings/tips", tabLabel("/settings/tips"))
        assertEquals("tab-transfers", tabIcon("/"))
        assertEquals("tab-search", tabIcon("/search"))
        assertEquals("browser", tabIcon("/browse"))
    }

    @Test
    fun theMainRootAndTheRegistryRootAreOneTab() {
        assertEquals("/", canonicalId(NavigationState.MAIN_ROOT))
        assertEquals("/", canonicalId("/"))
        assertEquals("/settings", canonicalId("settings"))
        assertEquals(NavigationState.MAIN_ROOT, modelId("/"))
        assertEquals("/search", canonicalId("/search"))
        assertEquals("/search", modelId("/search"))
    }

    @Test
    fun localParamsIsACopy() {
        val state = start.push(rules, "torrent/[id]", mapOf("id" to "abc"))!!
        @Suppress("UNCHECKED_CAST")
        val read = state.localParams as MutableMap<String, String>
        read["id"] = "changed"
        assertEquals("abc", state.top.params["id"])
    }

    @Test
    fun routeContextIsTheTopEntry() {
        val state = start.push(rules, "torrent/[id]", mapOf("id" to "abc"))!!.switchTab("search")
        val context = RouteContext.of(state)
        assertEquals("/torrent/[id]", context.destination)
        assertEquals(mapOf("id" to "abc"), context.params)
        assertEquals("/torrent/abc", context.pathname)
        assertEquals(listOf("torrent", "abc"), context.segments)
        assertEquals("search", context.tab)
    }

    @Test
    fun hrefResolutionKeepsThePatternAndSplitsQuery() {
        assertEquals(ResolvedHref("/settings/about", emptyMap(), emptyMap()), resolveHref(Href.Path("/settings/about")))
        // A concrete path resolves to the pattern the screen registry is keyed by.
        assertEquals(
            ResolvedHref("/torrent/[id]", mapOf("id" to "abc", "x" to "1"), mapOf("id" to "abc")),
            resolveHref(Href.Path("/torrent/abc?x=1")),
        )
        // Href.Path's query is params, not part of the id.
        assertEquals(
            ResolvedHref("/search", mapOf("q" to "x"), emptyMap()),
            resolveHref(Href.Path("/search?q=x")),
        )
        // The named pattern stays a pattern: its slots fill the pathname, not the id.
        assertEquals(
            ResolvedHref("/torrent/[id]", mapOf("id" to "abc"), mapOf("id" to "abc")),
            resolveHref(Href.Named("/torrent/[id]", mapOf("id" to "abc"))),
        )
        assertEquals(
            ResolvedHref("/docs/[rest]", mapOf("rest" to "a/b"), mapOf("rest" to "a/b")),
            resolveHref(Href.Named("/docs/[rest]", mapOf("rest" to "a/b"))),
        )
    }
}
