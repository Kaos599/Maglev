package com.maglev.engine.platform.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NavigationStateTest {
    private val rules = NavRules(
        mainOnly = setOf("/", "/settings"),
        onboardingOnly = setOf("/onboarding"),
    )
    private val start = NavigationState()

    private fun stackOf(vararg destinations: String) = NavigationState(stack = destinations.map { NavEntry(it) })

    @Test
    fun startsWithOneScreen() {
        assertEquals(1, start.stack.size)
        assertEquals("/", start.top.destination)
        assertEquals("/", start.tab)
    }

    @Test
    fun pushOpensOnTop() {
        val next = start.push(rules, "/settings")!!
        assertEquals(listOf("/", "/settings"), next.stack.map { it.destination })
    }

    @Test
    fun guardRefusesOnboardingInMainMode() {
        assertNull(start.push(rules, "/onboarding"))
    }

    @Test
    fun guardRefusesMainScreenWhileOnboarding() {
        val onboarding = start.setMode(NavMode.ONBOARDING)
        assertNull(onboarding.push(rules, "/settings"))
        assertEquals("/onboarding", onboarding.push(rules, "/onboarding")!!.top.destination)
    }

    @Test
    fun backAtRootIsNull() {
        assertNull(start.back())
    }

    @Test
    fun backRemovesOnlyTheTop() {
        val two = start.push(rules, "/settings")!!
        assertEquals(listOf("/"), two.back()!!.stack.map { it.destination })
    }

    @Test
    fun dismissAllPopsToTheStackRoot() {
        val three = start.push(rules, "/settings")!!.push(rules, "/settings/about")!!
        assertEquals(listOf("/"), three.dismissAll()!!.stack.map { it.destination })
    }

    @Test
    fun dismissAllAtRootIsNull() {
        assertNull(start.dismissAll())
    }

    @Test
    fun replaceKeepsTheDepth() {
        val two = start.push(rules, "/settings")!!
        val replaced = two.replace(rules, "/")!!
        assertEquals(listOf("/", "/"), replaced.stack.map { it.destination })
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
        val a = start.push(rules, "/settings")!!
        val again = a.back()!!.push(rules, "/settings")!!
        assertNotEquals(a.top.key, again.top.key)
    }

    @Test
    fun liveEntriesNeverShareAKey() {
        val state = start.push(rules, "/settings")!!.push(rules, "/search")!!
        assertEquals(state.stack.size, state.stack.map { it.key }.toSet().size)
    }

    @Test
    fun dismissToPopsBackToAnExistingScreen() {
        val three = start.push(rules, "/settings")!!.push(rules, "/")!!
        assertEquals(listOf("/", "/settings"), three.dismissTo(rules, "/settings")!!.stack.map { it.destination })
    }

    @Test
    fun dismissToKeepsTheStackUpToTheTarget() {
        val three = stackOf("/", "/settings", "/settings/about")
        assertEquals(listOf("/", "/settings"), three.dismissTo(rules, "/settings")!!.stack.map { it.destination })
    }

    @Test
    fun dismissToUsesTheLastOccurrence() {
        val four = stackOf("/settings", "/", "/settings", "/x")
        assertEquals(
            listOf("/settings", "/", "/settings"),
            four.dismissTo(rules, "/settings")!!.stack.map { it.destination },
        )
    }

    @Test
    fun dismissToReplacesOnlyTheTopWhenTheTargetIsAbsent() {
        assertEquals(listOf("/", "/y"), stackOf("/", "/x").dismissTo(rules, "/y")!!.stack.map { it.destination })
    }

    @Test
    fun dismissToKeepsTheTargetsStoredParams() {
        val state = NavigationState(
            stack = listOf(NavEntry("/"), NavEntry("/settings", mapOf("tab" to "network")), NavEntry("/about")),
        )
        val back = state.dismissTo(rules, "/settings", mapOf("tab" to "ignored"))!!
        assertEquals(listOf("/", "/settings"), back.stack.map { it.destination })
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
        val state = NavigationState(stack = listOf(NavEntry("/settings")), tab = "/")
        assertEquals("/settings", state.syncTab(setOf("/", "/settings")).tab)
    }

    @Test
    fun syncTabLeavesANonTabTop() {
        val state = NavigationState(stack = listOf(NavEntry("/settings/about")), tab = "/settings")
        assertEquals("/settings", state.syncTab(setOf("/", "/settings")).tab)
    }

    @Test
    fun setModeResetsToThatRoot() {
        assertEquals("/onboarding", start.setMode(NavMode.ONBOARDING).top.destination)
        assertEquals("/engine-error", start.setMode(NavMode.UNAVAILABLE).top.destination)
        assertEquals("/", start.setMode(NavMode.MAIN).top.destination)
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
    fun aMalformedUtf8SequenceStaysAsWritten() {
        assertEquals("a%FFb", start.localParams(NavEntry("/download/[id]", mapOf("id" to "a%FFb")))["id"])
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
    fun aSlotMountsAtTheTop() {
        val two = start.push(rules, "/settings")!!
        val slot = two.mountSlot()
        assertEquals(1, slot.index)
        assertEquals("/settings", slot.destination)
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
    fun setParamsClearsAKeyWithNull() {
        val a = start.push(rules, "/settings", mapOf("tab" to "network"))!!
        assertTrue(a.setParams(mapOf<String, String?>("tab" to null)).top.params.isEmpty())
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
        assertTrue(a.slotFocused(slot, setOf("/")))
        val b = a.push(rules, "/settings/backup")!!
        assertFalse(b.slotFocused(slot, setOf("/")))
        assertTrue(b.back()!!.slotFocused(slot, setOf("/")))
    }

    @Test
    fun aTabSlotIsFocusedByDestination() {
        val tabs = setOf("/", "/search", "/settings")
        val search = NavigationState(stack = listOf(NavEntry("/search")), tab = "/search")
        val slot = search.mountSlot()
        val settings = NavigationState(stack = listOf(NavEntry("/settings")), tab = "/settings")
        assertFalse(settings.slotFocused(slot, tabs))
        assertTrue(search.slotFocused(slot, tabs))
    }
}
