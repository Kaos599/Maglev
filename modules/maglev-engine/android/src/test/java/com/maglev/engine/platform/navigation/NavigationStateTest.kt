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

    private fun stackOf(vararg destinations: String) = NavigationState(stack = destinations.map { NavEntry(it) })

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
    fun dismissToPopsBackToAnExistingScreen() {
        val three = start.push(rules, "settings")!!.push(rules, "transfers")!!
        assertEquals(listOf("transfers", "settings"), three.dismissTo(rules, "settings")!!.stack.map { it.destination })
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
    fun pathnameFillsDynamicParams() {
        val withParam = start.push(rules, "torrent/[id]", mapOf("id" to "abc"))!!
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
    fun segmentsAreTheFileRoutePattern() {
        val withParam = start.push(rules, "torrent/[id]", mapOf("id" to "abc"))!!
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
        val withParam = start.push(rules, "torrent/[id]", mapOf("id" to "abc"))!!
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
}
