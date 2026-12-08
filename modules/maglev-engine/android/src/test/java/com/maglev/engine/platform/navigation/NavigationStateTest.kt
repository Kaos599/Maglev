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
}
