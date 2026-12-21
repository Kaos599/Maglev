package com.maglev.engine.platform.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The navigation state against the same rules as the TypeScript facade
 * (scripts/test-navigation-state.js) and specs/expo-port/Navigation.tla.
 */
class NavigationStateTest {
    private val rules = NavRules(
        mainOnly = setOf("transfers", "settings"),
        onboardingOnly = setOf("onboarding"),
    )
    private val tabs = setOf("/", "/search", "/settings")
    private val start = NavigationState()

    private fun stackOf(vararg destinations: String) = NavigationState(stack = destinations.map { NavEntry(it) })

    private fun mainRoot() = NavigationState.MAIN_ROOT

    @Test
    fun startsWithOneScreen() {
        assertEquals(1, start.stack.size)
        assertEquals(mainRoot(), start.top.destination)
        assertEquals(mainRoot(), start.tab)
        assertEquals("/", start.destinationId)
    }

    @Test
    fun pushOpensOnTop() {
        val next = start.push(rules, "settings")!!
        assertEquals(listOf(mainRoot(), "settings"), next.stack.map { it.destination })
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
        assertEquals(listOf(mainRoot()), two.back()!!.stack.map { it.destination })
    }

    @Test
    fun replaceKeepsTheDepth() {
        val two = start.push(rules, "settings")!!
        val replaced = two.replace(rules, "transfers")!!
        assertEquals(listOf(mainRoot(), mainRoot()), replaced.stack.map { it.destination })
    }

    @Test
    fun replaceMakesANewEntryEvenOnTheSamePathname() {
        val a = start.push(rules, "/download/[id]", mapOf("id" to "a"))!!
        val replaced = a.replace(rules, "/download/[id]", mapOf("id" to "a"))!!
        assertEquals(a.pathname(), replaced.pathname())
        assertNotEquals(a.top.key, replaced.top.key)
    }

    @Test
    fun aKeyIsNeverReusedAfterBack() {
        val a = start.push(rules, "settings")!!
        val again = a.back()!!.push(rules, "settings")!!
        assertNotEquals(a.top.key, again.top.key)
    }

    @Test
    fun liveEntriesNeverShareAKey() {
        val state = start.push(rules, "settings")!!.push(rules, "/search")!!
        assertEquals(state.stack.size, state.stack.map { it.key }.toSet().size)
    }

    @Test
    fun dismissToPopsBackToAnExistingScreen() {
        val three = start.push(rules, "settings")!!.push(rules, mainRoot())!!
        assertEquals(
            listOf(mainRoot(), "settings"),
            three.dismissTo(rules, "settings")!!.stack.map { it.destination },
        )
    }

    @Test
    fun dismissToKeepsTheStackUpToTheTarget() {
        val three = stackOf(mainRoot(), "/settings", "/settings/about")
        assertEquals(
            listOf(mainRoot(), "/settings"),
            three.dismissTo(rules, "/settings")!!.stack.map { it.destination },
        )
    }

    @Test
    fun dismissToUsesTheLastOccurrence() {
        val four = stackOf("/settings", mainRoot(), "/settings", "/x")
        assertEquals(
            listOf("/settings", mainRoot(), "/settings"),
            four.dismissTo(rules, "/settings")!!.stack.map { it.destination },
        )
    }

    @Test
    fun dismissToReplacesOnlyTheTopWhenTheTargetIsAbsent() {
        assertEquals(
            listOf(mainRoot(), "/y"),
            stackOf(mainRoot(), "/x").dismissTo(rules, "/y")!!.stack.map { it.destination },
        )
    }

    @Test
    fun dismissToKeepsTheTargetsStoredParams() {
        val state = NavigationState(
            stack = listOf(NavEntry(mainRoot()), NavEntry("/settings", mapOf("tab" to "network")), NavEntry("/about")),
        )
        val back = state.dismissTo(rules, "/settings", mapOf("tab" to "ignored"))!!
        assertEquals(listOf(mainRoot(), "/settings"), back.stack.map { it.destination })
        assertEquals(mapOf("tab" to "network"), back.top.params)
    }

    @Test
    fun switchTabLeavesTheStack() {
        val next = start.switchTab("/search")
        assertEquals("/search", next.tab)
        assertEquals(start.stack, next.stack)
    }

    @Test
    fun syncTabFollowsTheTopTab() {
        val state = NavigationState(stack = listOf(NavEntry("/settings")), tab = mainRoot())
        assertEquals("/settings", canonicalId(state.syncTab(tabs).tab))
    }

    @Test
    fun syncTabLeavesANonTabTop() {
        val state = NavigationState(stack = listOf(NavEntry("/settings/about")), tab = "/settings")
        assertEquals("/settings", state.syncTab(tabs).tab)
    }

    @Test
    fun setModeResetsToThatRoot() {
        assertEquals("onboarding", start.setMode(NavMode.ONBOARDING).top.destination)
        assertEquals("engine-error", start.setMode(NavMode.UNAVAILABLE).top.destination)
        assertEquals(mainRoot(), start.setMode(NavMode.MAIN).top.destination)
    }

    @Test
    fun everyModeShowsAnAllowedTop() {
        for (mode in NavMode.values()) {
            val state = start.setMode(mode)
            assertTrue("$mode shows ${state.top.destination}", rules.allows(mode, state.top.destination))
        }
    }

    @Test
    fun pathnameFillsDynamicParams() {
        val withParam = start.push(rules, "/torrent/[id]", mapOf("id" to "abc"))!!
        assertEquals("/torrent/abc", withParam.pathname())
    }

    @Test
    fun pathnameIsRootedAndDropsSearchAndHash() {
        assertEquals("/settings", stackOf("settings").pathname())
        assertEquals("/add-torrent", stackOf("/add-torrent?source=x#top").pathname())
    }

    @Test
    fun pathnameReplacesOneSlotPerParam() {
        // JS String.replace with a string pattern replaces the first occurrence only.
        assertEquals("/a/[id]", NavigationState(stack = listOf(NavEntry("/[id]/[id]", mapOf("id" to "a")))).pathname())
    }

    @Test
    fun entryHelpersReadThatEntry() {
        val entry = NavEntry("/download/[id]", mapOf("id" to "dl_1"))
        assertEquals("/download/dl_1", start.pathname(entry))
        assertEquals(listOf("download", "[id]"), start.segments(entry))
        assertEquals("dl_1", start.localParams(entry)["id"])
    }

    @Test
    fun segmentsAreTheFileRoutePattern() {
        val withParam = start.push(rules, "/torrent/[id]", mapOf("id" to "abc"))!!
        assertEquals(listOf("torrent", "[id]"), withParam.segments())
    }

    @Test
    fun segmentsKeepTheTabGroup() {
        assertEquals(listOf("(tabs)", "settings"), start.push(rules, "/settings")!!.segments())
    }

    @Test
    fun tabIndexIsItsGroupAlone() {
        assertEquals(listOf("(tabs)"), stackOf(mainRoot()).segments())
        assertEquals(listOf("(tabs)"), stackOf("/").segments())
    }

    @Test
    fun nestedScreenHasNoGroup() {
        assertEquals(listOf("settings", "about"), stackOf("/settings/about").segments())
    }

    @Test
    fun segmentsFallBackToThePathWhenUnknown() {
        assertEquals(listOf("no", "such"), stackOf("/no/such").segments())
    }

    @Test
    fun localParamsAreTheTopEntryParams() {
        val withParam = start.push(rules, "/torrent/[id]", mapOf("id" to "abc"))!!
        assertEquals("abc", withParam.localParams()["id"])
    }

    @Test
    fun localParamsKeepTheCapturedPathValue() {
        val mounted = start.push(rules, "/download/[id]", mapOf("id" to "dl_abc"))!!
        assertEquals("dl_abc", mounted.localParams()["id"])
    }

    @Test
    fun localParamsCaptureARawDynamicPath() {
        assertEquals("dl_abc", start.push(rules, "/download/dl_abc")!!.localParams()["id"])
    }

    @Test
    fun localParamsIgnoreAPlaceholderLeftUnfilled() {
        assertTrue(start.push(rules, "/download/[id]")!!.localParams().isEmpty())
    }

    @Test
    fun storedParamsWinOverThePath() {
        val state = NavigationState(stack = listOf(NavEntry("/download/dl_abc", mapOf("id" to "stored"))))
        assertEquals("stored", state.localParams()["id"])
    }

    @Test
    fun aPathSegmentIsDecoded() {
        val entry = NavEntry("/download/[id]", mapOf("id" to "a%20b"))
        assertEquals("a b", start.localParams(entry)["id"])
    }

    @Test
    fun aValueThePathDoesNotNameIsNotDecodedTwice() {
        val entry = NavEntry("/download/[id]", mapOf("id" to "dl_1", "q" to "100%"))
        assertEquals("100%", start.localParams(entry)["q"])
    }

    @Test
    fun aMalformedEscapeStaysAsWritten() {
        assertEquals("a%2", start.localParams(NavEntry("/download/[id]", mapOf("id" to "a%2")))["id"])
    }

    @Test
    fun aPathValueFillsANameTheEntryDoesNotStore() {
        val entry = NavEntry("/download/dl_abc", mapOf("q" to "1"))
        assertEquals("dl_abc", start.localParams(entry)["id"])
        assertEquals("1", start.localParams(entry)["q"])
    }

    @Test
    fun setParamsWinsOverTheCapturedPathValue() {
        val mounted = start.push(rules, "/download/[id]", mapOf("id" to "dl_abc"))!!
        assertEquals("xyz", mounted.setParams(mapOf("id" to "xyz")).localParams()["id"])
    }

    @Test
    fun setParamsClearsAKeyWithNull() {
        val a = start.push(rules, "settings", mapOf("tab" to "network"))!!
        assertTrue(a.setParams(mapOf<String, String?>("tab" to null)).top.params.isEmpty())
    }

    @Test
    fun aSlotMountsAtTheTop() {
        val two = start.push(rules, "settings")!!
        val slot = two.mountSlot()
        assertEquals(1, slot.index)
        assertEquals("settings", slot.destination)
    }

    @Test
    fun aRetainedSlotKeepsItsEntry() {
        val a = start.push(rules, "/download/[id]", mapOf("id" to "a"))!!
        val slot = a.mountSlot()
        val b = a.push(rules, "/download/[id]", mapOf("id" to "b"))!!
        assertEquals("a", b.slotEntry(slot).params["id"])
    }

    @Test
    fun setParamsKeepsTheEntryIdentity() {
        val a = start.push(rules, "/download/[id]", mapOf("id" to "a"))!!
        val changed = a.setParams(mapOf("id" to "b"))
        assertEquals(a.top.key, changed.top.key)
        assertEquals("b", changed.localParams()["id"])
    }

    @Test
    fun aParamChangeKeepsTheSlotOnTheSameScreen() {
        val a = start.push(rules, "/download/[id]", mapOf("id" to "a"))!!
        val slot = a.mountSlot()
        assertEquals("b", a.setParams(mapOf("id" to "b")).slotEntry(slot).params["id"])
    }

    @Test
    fun aReplaceMovesTheSlotOffTheReplacedScreen() {
        val a = start.push(rules, "/download/[id]", mapOf("id" to "a"))!!
        val slot = a.mountSlot()
        assertEquals("a", a.replace(rules, "/download/[id]", mapOf("id" to "b"))!!.slotEntry(slot).params["id"])
    }

    @Test
    fun aSlotIsFocusedOnlyOnTop() {
        val a = start.push(rules, "/settings/about")!!
        val slot = a.mountSlot()
        assertTrue(a.slotFocused(slot, tabs))
        val b = a.push(rules, "/settings/backup")!!
        assertFalse(b.slotFocused(slot, tabs))
        assertTrue(b.back()!!.slotFocused(slot, tabs))
    }

    @Test
    fun aTabSlotIsFocusedByDestination() {
        val search = NavigationState(stack = listOf(NavEntry("/search")), tab = "/search")
        val slot = search.mountSlot()
        val settings = NavigationState(stack = listOf(NavEntry("/settings")), tab = "/settings")
        assertFalse(settings.slotFocused(slot, tabs))
        assertTrue(search.slotFocused(slot, tabs))
    }

    @Test
    fun aLaunchIntoATabIsOneRootScreenWithItsQuery() {
        val launch = NavigationState.stateForLink("/search?q=expo", "/", tabs)
        assertEquals(1, launch.stack.size)
        assertEquals("/search", canonicalId(launch.top.destination))
        assertEquals("/search", canonicalId(launch.tab))
        assertEquals("expo", launch.top.params["q"])
    }

    @Test
    fun aLaunchIntoAScreenSitsOverTheAnchor() {
        val launch = NavigationState.stateForLink("/download/dl_abc?id=zzz&tab=files", "/", tabs)
        assertEquals(2, launch.stack.size)
        assertEquals(mainRoot(), launch.stack[0].destination)
        assertEquals("/download/[id]", launch.top.destination)
    }

    @Test
    fun aLaunchPathValueWinsOverASameNamedQuery() {
        val launch = NavigationState.stateForLink("/download/dl_abc?id=zzz&tab=files", "/", tabs)
        assertEquals("dl_abc", launch.top.params["id"])
        assertEquals("files", launch.top.params["tab"])
    }

    @Test
    fun anUnknownLaunchPathKeepsTheAnchor() {
        val launch = NavigationState.stateForLink("/no-such-route", "/", tabs)
        assertEquals(1, launch.stack.size)
        assertEquals(mainRoot(), launch.top.destination)
    }

    @Test
    fun aLaunchStackHasKeysAndACounter() {
        val launch = NavigationState.stateForLink("/download/dl_abc", "/", tabs)
        assertEquals(listOf(1L, 2L), launch.stack.map { it.key })
        assertEquals(3L, launch.nextKey)
    }

    @Test
    fun aLaunchAnchorThatIsNotATabLeavesTheMainTab() {
        val launch = NavigationState.stateForLink("/download/dl_abc", "/not-a-tab", tabs)
        assertEquals(mainRoot(), launch.tab)
        assertEquals("/not-a-tab", launch.stack[0].destination)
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
        val three = start.push(rules, "settings")!!.push(rules, mainRoot())!!
        assertEquals(listOf(mainRoot()), three.dismissAll()!!.stack.map { it.destination })
        assertNull(start.dismissAll())
    }

    @Test
    fun localParamsIsACopy() {
        val state = start.push(rules, "/torrent/[id]", mapOf("id" to "abc"))!!
        @Suppress("UNCHECKED_CAST")
        val read = state.localParams() as MutableMap<String, String>
        read["id"] = "changed"
        assertEquals("abc", state.top.params["id"])
    }

    @Test
    fun routeContextIsTheSlotEntry() {
        val state = start.push(rules, "/torrent/[id]", mapOf("id" to "abc"))!!.switchTab("search")
        val context = RouteContext.of(state)
        assertEquals("/torrent/[id]", context.destination)
        assertEquals(mapOf("id" to "abc"), context.params)
        assertEquals("/torrent/abc", context.pathname)
        assertEquals(listOf("torrent", "[id]"), context.segments)
        assertEquals("/search", context.tab)
    }

    @Test
    fun aRetainedScreenKeepsItsOwnRouteContext() {
        val a = start.push(rules, "/download/[id]", mapOf("id" to "a"))!!
        val slot = a.mountSlot()
        val b = a.push(rules, "/download/[id]", mapOf("id" to "b"))!!
        assertEquals("a", RouteContext.of(b, slot).params["id"])
        assertEquals("b", RouteContext.of(b).params["id"])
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
}
