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
        assertEquals("torrent/[id]", state.destinationId)
        assertEquals(mapOf("id" to "abc"), state.localParams)
        assertEquals("/transfers", start.pathname)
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
        assertEquals("/torrent/[id]", changed.pathname)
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
        assertEquals("/", tabIdFor(NavigationState.MAIN_ROOT))
        assertEquals("/", tabIdFor("/"))
        assertEquals("/search", tabIdFor("/search"))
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
        assertEquals("torrent/[id]", context.destination)
        assertEquals(mapOf("id" to "abc"), context.params)
        assertEquals("/torrent/abc", context.pathname)
        assertEquals(listOf("torrent", "abc"), context.segments)
        assertEquals("search", context.tab)
    }

    @Test
    fun hrefResolutionFillsSlots() {
        assertEquals(ResolvedHref("/settings/about", emptyMap()), resolveHref(Href.Path("/settings/about")))
        assertEquals(
            ResolvedHref("/torrent/abc", mapOf("id" to "abc")),
            resolveHref(Href.Named("/torrent/[id]", mapOf("id" to "abc"))),
        )
        assertEquals(
            ResolvedHref("/docs/a/b", mapOf("rest" to "a/b")),
            resolveHref(Href.Named("/docs/[...rest]", mapOf("rest" to "a/b"))),
        )
    }
}
