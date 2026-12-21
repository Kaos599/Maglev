package com.maglev.engine.ui.screens.onboarding

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The onboarding rules against app/onboarding.tsx: which steps this phone sees, the folder
 * row's line, the progress rail, the stepped clocks and the flow's moves.
 */
class OnboardingLogicTest {
    @Test
    fun `the notification step appears from Android 13`() {
        assertFalse(needsNotificationStep(32))
        assertTrue(needsNotificationStep(33))
        assertTrue(needsNotificationStep(36))
    }

    @Test
    fun `legacy storage is asked only up to Android 10`() {
        assertTrue(needsLegacyStorage(24))
        assertTrue(needsLegacyStorage(29))
        assertFalse(needsLegacyStorage(30))
    }

    @Test
    fun `the steps keep the RN order`() {
        assertEquals(
            listOf(
                OnboardingStep.Welcome,
                OnboardingStep.Notifications,
                OnboardingStep.Folder,
                OnboardingStep.Background,
                OnboardingStep.MobileData,
            ),
            onboardingSteps(33),
        )
        assertEquals(
            listOf(OnboardingStep.Welcome, OnboardingStep.Folder, OnboardingStep.Background, OnboardingStep.MobileData),
            onboardingSteps(32),
        )
        assertEquals(onboardingSteps(32), onboardingSteps(29))
    }

    @Test
    fun `the folder row prefers the saved name`() {
        assertEquals("Downloads", folderLabel("Downloads", storageFallback = true, legacyAccessPending = true))
        assertEquals("App storage", folderLabel(null, storageFallback = true, legacyAccessPending = false))
        assertEquals("Download/Maglev", folderLabel(null, storageFallback = true, legacyAccessPending = true))
        assertEquals("Download/Maglev", folderLabel(null, storageFallback = false, legacyAccessPending = false))
    }

    @Test
    fun `legacy access is pending only on old Android without the grant`() {
        assertTrue(legacyAccessPending(29, null))
        assertTrue(legacyAccessPending(29, "denied"))
        assertFalse(legacyAccessPending(29, "granted"))
        assertFalse(legacyAccessPending(30, null))
    }

    @Test
    fun `the rail marks passed, current and to come`() {
        assertEquals(ProgressSquare.Done, progressSquare(0, 2))
        assertEquals(ProgressSquare.Current, progressSquare(2, 2))
        assertEquals(ProgressSquare.Todo, progressSquare(3, 2))
        assertEquals("Step 3 of 5", progressLabel(2, 5))
    }

    @Test
    fun `a stepped clock holds each value for its slice`() {
        val values = listOf(0.5f, 0.75f, 1f)
        assertEquals(0.5f, stepped(0f, values))
        assertEquals(0.5f, stepped(0.32f, values))
        assertEquals(0.75f, stepped(0.34f, values))
        assertEquals(1f, stepped(0.99f, values))
        assertEquals(1f, stepped(1f, values))
        assertEquals(0f, stepped(0.5f, emptyList()))
    }

    @Test
    fun `the current square pops and the others stay full`() {
        assertEquals(0.5f, squareScale(ProgressSquare.Current, 0f))
        assertEquals(1f, squareScale(ProgressSquare.Current, 1f))
        assertEquals(1f, squareScale(ProgressSquare.Done, 0f))
    }

    @Test
    fun `the slide comes from the right forward and the left back`() {
        assertEquals(24f, slideOffset(1, 0f))
        assertEquals(-24f, slideOffset(-1, 0f))
        assertEquals(0f, slideOffset(1, 1f))
        assertEquals(0.6f, slideAlpha(0.5f), 0.0001f)
    }

    @Test
    fun `the chunks stagger, and the actions wait for an extra`() {
        assertEquals(0, chunkDelay(ChunkKind.Hero, hasExtra = false))
        assertEquals(70, chunkDelay(ChunkKind.Text, hasExtra = false))
        assertEquals(140, chunkDelay(ChunkKind.Extra, hasExtra = true))
        assertEquals(140, chunkDelay(ChunkKind.Actions, hasExtra = false))
        assertEquals(210, chunkDelay(ChunkKind.Actions, hasExtra = true))
    }

    @Test
    fun `the flow moves one step at a time and clears the note`() {
        val start = OnboardingFlow(onboardingSteps(33))
        assertEquals(OnboardingStep.Welcome, start.step)
        var flow = start.withNote("storage refused").next()
        assertEquals(1, flow.index)
        assertEquals(1, flow.direction)
        assertNull(flow.folderNote)
        flow = flow.back()
        assertEquals(0, flow.index)
        assertEquals(-1, flow.direction)
        assertTrue(start.withBusy(true).busy)
        assertFalse(start.withBusy(true).withBusy(false).busy)
    }

    @Test
    fun `the flow never leaves its ends`() {
        val start = OnboardingFlow(onboardingSteps(33))
        assertEquals(0, start.back().index)
        val last = start.copy(index = onboardingSteps(33).lastIndex)
        assertTrue(last.last)
        assertEquals(last, last.next())
    }

    @Test
    fun `wifi only starts off and is only a choice`() {
        val flow = OnboardingFlow(onboardingSteps(33))
        assertFalse(flow.wifiOnly)
        assertTrue(flow.chooseWifiOnly(true).wifiOnly)
        assertEquals(OnboardingStep.Welcome, flow.chooseWifiOnly(true).step)
    }
}
