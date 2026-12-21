package com.maglev.engine.platform.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Compose navigation layer against the rules of the React Native facade (navigationState.ts, navigation.tsx). */
class ComposeNavigatorTest {
    private val rules = NavRules(
        mainOnly = setOf("transfers", "settings", "/settings/tips"),
        onboardingOnly = setOf("onboarding"),
    )
    private val start = NavigationState()
    private fun navigator(mode: NavMode = NavMode.MAIN) = ComposeNavigator(rules, start.setMode(mode))

    @Test
    fun `starts on the main root`() {
        val nav = navigator()
        assertEquals("transfers", nav.state.top.destination)
        assertEquals("transfers", nav.state.tab)
        assertEquals("/", nav.state.destinationId)
    }

    @Test
    fun `push and back are the model's`() {
        val nav = navigator()
        assertTrue(nav.push(Href.Path("settings")))
        assertEquals(listOf("transfers", "/settings"), nav.state.stack.map { it.destination })
        assertTrue(nav.back())
        assertEquals(listOf("transfers"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `back at the root reports not handled`() {
        assertTrue(!navigator().back())
    }

    @Test
    fun `the guard refuses without moving`() {
        val nav = navigator(NavMode.ONBOARDING)
        assertTrue(!nav.push(Href.Path("settings")))
        assertEquals("onboarding", nav.state.top.destination)
    }

    @Test
    fun `a refused tab open leaves the stack and the tab`() {
        val strict = NavRules(mainOnly = setOf("transfers", "/search"), onboardingOnly = setOf("onboarding"))
        val nav = ComposeNavigator(strict, start.setMode(NavMode.ONBOARDING))
        assertTrue(!nav.openTab("/search"))
        assertEquals("onboarding", nav.state.top.destination)
        assertEquals("transfers", nav.state.tab)
    }

    @Test
    fun `back returns to the entry underneath with its own params`() {
        val nav = navigator()
        nav.push(Href.Named("/settings/tips", mapOf("topic" to "one")))
        nav.push(Href.Named("/torrent/[id]", mapOf("id" to "abc")))
        assertTrue(nav.back())
        assertEquals("/settings/tips", nav.state.top.destination)
        assertEquals(mapOf("topic" to "one"), nav.state.top.params)
        assertEquals("/settings/tips", nav.state.pathname())
        assertEquals(listOf("settings", "tips"), nav.state.segments())
    }

    @Test
    fun `the Router interface is the navigator`() {
        val router: Router = navigator()
        assertTrue(router.push(Href.Path("settings")))
        assertTrue(router.canGoBack())
        assertTrue(router.back())
        assertTrue(!router.back())
        assertTrue(!router.canGoBack())
    }

    @Test
    fun `replace keeps the depth`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        assertTrue(nav.replace(Href.Path("/settings/tips")))
        assertEquals(listOf("transfers", "/settings/tips"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `dismissTo pops back to the target and keeps the stack above it`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        nav.push(Href.Path("/settings/tips"))
        assertTrue(nav.dismissTo(Href.Path("settings")))
        assertEquals(listOf("transfers", "/settings"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `dismissTo replaces only the top when the target is absent`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        assertTrue(nav.dismissTo(Href.Path("/search")))
        assertEquals(listOf("transfers", "/search"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `dismissAll keeps the root`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        nav.push(Href.Path("/settings/tips"))
        assertTrue(nav.dismissAll())
        assertEquals(listOf("transfers"), nav.state.stack.map { it.destination })
        assertTrue(!nav.dismissAll())
    }

    @Test
    fun `named href fills its slots and keeps the params`() {
        val nav = navigator()
        nav.push(Href.Named("/settings/tips", mapOf("topic" to "downloads")))
        assertEquals("/settings/tips", nav.state.top.destination)
        assertEquals(mapOf("topic" to "downloads"), nav.state.top.params)
        assertEquals("/settings/tips", nav.state.pathname())
    }

    @Test
    fun `setParams changes the top only`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        nav.push(Href.Path("/settings/tips"))
        assertTrue(nav.setParams(mapOf("topic" to "net", "gone" to null)))
        assertEquals(mapOf("topic" to "net"), nav.state.top.params)
        assertEquals(emptyMap<String, String>(), nav.state.stack.first().params)
    }

    @Test
    fun `the pathname fills a dynamic segment from params`() {
        val nav = navigator()
        nav.push(Href.Named("/torrent/[id]", mapOf("id" to "abc")))
        // The stack keeps the pattern; only the pathname a screen reads is concrete.
        assertEquals("/torrent/[id]", nav.state.top.destination)
        assertEquals("/torrent/abc", nav.state.pathname())
        assertEquals(listOf("torrent", "[id]"), nav.state.segments())
    }

    @Test
    fun `tab switching leaves the stack`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        assertTrue(nav.switchTab("/search"))
        assertEquals("/search", nav.state.tab)
        assertEquals(listOf("transfers", "/settings"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `opening a tab selects it and drops the stack above`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        assertTrue(nav.openTab("/search"))
        assertEquals(listOf("transfers", "/search"), nav.state.stack.map { it.destination })
        assertEquals("/search", nav.state.tab)
    }

    @Test
    fun `back on another tab returns to the anchor`() {
        val nav = navigator()
        nav.openTab("/search")
        assertTrue(nav.canHandleBack())
        assertTrue(nav.handleBack())
        assertEquals("transfers", nav.state.top.destination)
        assertEquals("transfers", nav.state.tab)
        // The anchor itself: the system finishes.
        assertTrue(!nav.canHandleBack())
        assertTrue(!nav.handleBack())
    }

    @Test
    fun `open selects a tab and pushes anything else with its focus`() {
        val nav = navigator()
        assertTrue(nav.open("/search"))
        assertEquals(listOf("/search"), nav.state.stack.map { it.destination })
        assertTrue(nav.open("/settings/tips", "topic"))
        assertEquals("/settings/tips", nav.state.top.destination)
        assertEquals(mapOf("focus" to "topic"), nav.state.top.params)
    }

    @Test
    fun `back pops a pushed screen before touching the tab`() {
        val nav = navigator()
        nav.openTab("/search")
        nav.push(Href.Path("settings"))
        assertTrue(nav.handleBack())
        assertEquals("/search", nav.state.top.destination)
        assertEquals("/search", nav.state.tab)
    }

    @Test
    fun `the main root and the registry root are the same tab`() {
        val nav = navigator()
        // On Transfers, back leaves the app.
        assertTrue(!nav.canHandleBack())
        nav.openTab("/search")
        assertTrue(nav.canHandleBack())
        assertTrue(nav.handleBack())
        assertEquals("transfers", nav.state.tab)
        assertEquals(listOf("transfers"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `a push to a tab selects it and back returns`() {
        val nav = navigator()
        assertTrue(nav.push(Href.Path("/search")))
        assertEquals("/search", nav.state.tab)
        assertEquals(listOf("transfers", "/search"), nav.state.stack.map { it.destination })
        assertTrue(nav.back())
        assertEquals("transfers", nav.state.tab)
        assertEquals(listOf("transfers"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `a push to a non-tab leaves the tab alone`() {
        val nav = navigator()
        nav.openTab("/search")
        nav.push(Href.Path("/settings/tips"))
        assertEquals("/search", nav.state.tab)
    }

    @Test
    fun `back is never claimed when the anchor is blocked`() {
        val nav = navigator(NavMode.ONBOARDING)
        // The main root is main-only, so a Back press on the onboarding root must go to Android.
        assertTrue(!nav.canHandleBack())
        assertTrue(!nav.handleBack())
        assertEquals("onboarding", nav.state.top.destination)
    }

    @Test
    fun `a tab keeps its params across a switch`() {
        val nav = navigator()
        nav.openTab("/search")
        nav.setParams(mapOf("q" to "compose"))
        nav.openTab("/settings")
        nav.openTab("/search")
        assertEquals("/search", nav.state.top.destination)
        assertEquals("compose", nav.state.top.params["q"])
    }

    @Test
    fun `navigate replaces the screen on top`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        val before = nav.state.top.key
        assertTrue(nav.navigate(Href.Path("settings")))
        assertEquals(listOf("transfers", "/settings"), nav.state.stack.map { it.destination })
        assertNotEquals(before, nav.state.top.key)
    }

    @Test
    fun `navigate to a tab switches instead of stacking its root`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        assertTrue(nav.navigate(Href.Path("/search")))
        assertEquals(listOf("transfers", "/search"), nav.state.stack.map { it.destination })
        assertEquals("/search", nav.state.tab)
    }

    @Test
    fun `navigate to a screen already deeper unwinds to it`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        nav.push(Href.Path("/settings/tips"))
        assertTrue(nav.navigate(Href.Path("settings")))
        assertEquals(listOf("transfers", "/settings"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `navigate elsewhere pushes`() {
        val nav = navigator()
        assertTrue(nav.navigate(Href.Path("/settings/about")))
        assertEquals(listOf("transfers", "/settings/about"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `a link to the root selects Transfers under its model name`() {
        val nav = navigator()
        nav.push(Href.Path("/settings"))
        val result = nav.openDeepLink("/")
        assertEquals(DeepLinkResult.Opened("/", emptyMap()), result)
        assertEquals(listOf("transfers"), nav.state.stack.map { it.destination })
        assertEquals("transfers", nav.state.tab)
    }

    @Test
    fun `a warm deep link pushes`() {
        val nav = navigator()
        val result = nav.openDeepLink("maglev://torrent/abc?x=1")
        assertEquals(DeepLinkResult.Opened("/torrent/[id]", mapOf("id" to "abc", "x" to "1")), result)
        assertEquals(listOf("transfers", "/torrent/[id]"), nav.state.stack.map { it.destination })
    }

    @Test
    fun `an initial deep link keeps the shell underneath`() {
        val nav = navigator()
        val result = nav.openDeepLink("/settings/tips?topic=net", initial = true)
        assertEquals(DeepLinkResult.Opened("/settings/tips", mapOf("topic" to "net")), result)
        assertEquals(listOf("transfers", "/settings/tips"), nav.state.stack.map { it.destination })
        assertEquals("transfers", nav.state.tab)
    }

    @Test
    fun `a warm link to a tab selects it`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        val result = nav.openDeepLink("/search?q=x")
        assertEquals(DeepLinkResult.Opened("/search", mapOf("q" to "x")), result)
        assertEquals(listOf("transfers", "/search"), nav.state.stack.map { it.destination })
        assertEquals("/search", nav.state.tab)
        assertEquals("x", nav.state.top.params["q"])
    }

    @Test
    fun `an initial link to a tab is the whole root screen`() {
        val nav = navigator()
        nav.openTab("/search")
        nav.openDeepLink("/settings", initial = true)
        assertEquals(listOf("/settings"), nav.state.stack.map { it.destination })
        assertEquals("/settings", nav.state.tab)
    }

    @Test
    fun `an initial link to the root is one entry`() {
        val nav = navigator()
        nav.openDeepLink("/", initial = true)
        assertEquals(listOf("transfers"), nav.state.stack.map { it.destination })
        assertEquals("transfers", nav.state.tab)
    }

    @Test
    fun `a blocked link does not move`() {
        val nav = navigator(NavMode.ONBOARDING)
        assertEquals(DeepLinkResult.Blocked, nav.openDeepLink("/settings/tips"))
        assertEquals("onboarding", nav.state.top.destination)
    }

    @Test
    fun `an unknown link names no screen`() {
        val nav = navigator()
        assertEquals(DeepLinkResult.Unmatched, nav.openDeepLink("maglev://from/tile"))
        assertEquals(DeepLinkResult.Unmatched, nav.openDeepLink("https://example.com/torrent/1"))
        assertEquals("transfers", nav.state.top.destination)
    }

    @Test
    fun `the mode guard resets the stack to its root`() {
        val nav = navigator()
        nav.push(Href.Path("settings"))
        nav.setMode(NavMode.ONBOARDING)
        assertEquals("onboarding", nav.state.top.destination)
        assertEquals(NavMode.ONBOARDING, nav.state.mode)
    }

    @Test
    fun `observers hear every change until they stop`() {
        val nav = navigator()
        val seen = mutableListOf<String>()
        val stop = nav.observe { seen += it.top.destination }
        nav.push(Href.Path("settings"))
        nav.back()
        stop()
        nav.push(Href.Path("settings"))
        assertEquals(listOf("/settings", "transfers"), seen)
    }

    @Test
    fun `canGoBack and canDismiss are the stack depth`() {
        val nav = navigator()
        assertTrue(!nav.canGoBack())
        assertTrue(!nav.canDismiss())
        nav.push(Href.Path("settings"))
        assertTrue(nav.canGoBack() && nav.canDismiss())
    }

    @Test
    fun `tabs come from the registry`() {
        val ids = navigator().tabs().map { it.id }
        assertEquals(listOf("/", "/assistant", "/browse", "/feeds", "/search", "/settings"), ids)
    }
}
