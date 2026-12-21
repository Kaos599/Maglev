package com.maglev.engine.ui.screens.onboarding

/**
 * The onboarding flow's decisions as plain Kotlin, so they run on the JVM:
 * which steps this phone sees, where the flow is, what the progress rail shows, and what the
 * folder row says. app/onboarding.tsx is the source; scripts/test-compose-onboarding.js compares
 * the rules with it, and OnboardingLogicTest pins the behaviour.
 */

/** The steps, in the order app/onboarding.tsx shows them (its `StepId` union and STEPS). */
internal enum class OnboardingStep { Welcome, Notifications, Folder, Background, MobileData }

/** Android 13 added the notification runtime permission, so only 33+ shows that step. */
internal const val NOTIFICATIONS_SINCE_API = 33

/** Android 11 (API 30) no longer needs the legacy storage permission for Download/Maglev. */
internal const val LEGACY_STORAGE_UNTIL_API = 29

/** "Download/Maglev": what the folder row says before anything was picked (DEFAULT_FOLDER_LABEL). */
internal const val DEFAULT_FOLDER_LABEL = OnboardingCopy.defaultFolder

/** What the folder row says when the engine fell back to app storage. */
internal const val APP_STORAGE_LABEL = OnboardingCopy.appStorage

/** The notification step exists only where the permission does (NEEDS_NOTIFICATION_STEP). */
internal fun needsNotificationStep(apiLevel: Int): Boolean = apiLevel >= NOTIFICATIONS_SINCE_API

/** Old Android asks for storage access before the public folder works (NEEDS_LEGACY_STORAGE). */
internal fun needsLegacyStorage(apiLevel: Int): Boolean = apiLevel <= LEGACY_STORAGE_UNTIL_API

/** The steps this phone runs, in order: the notification step only where the permission exists. */
internal fun onboardingSteps(apiLevel: Int): List<OnboardingStep> =
    buildList {
        add(OnboardingStep.Welcome)
        if (needsNotificationStep(apiLevel)) add(OnboardingStep.Notifications)
        add(OnboardingStep.Folder)
        add(OnboardingStep.Background)
        add(OnboardingStep.MobileData)
    }

/**
 * On Android 10 and older the public folder only works once storage access is allowed.
 * Until then the engine's fallback flag describes app storage, not the folder this step will use,
 * so the row keeps saying Download/Maglev.
 */
internal fun legacyAccessPending(apiLevel: Int, legacyStorage: String?): Boolean =
    needsLegacyStorage(apiLevel) && legacyStorage != "granted"

/**
 * The folder row's line: the saved folder's name, else "App storage" when the engine fell back
 * (and that fallback is not just the pending permission), else the default.
 */
internal fun folderLabel(savedName: String?, storageFallback: Boolean, legacyAccessPending: Boolean): String =
    savedName ?: if (storageFallback && !legacyAccessPending) APP_STORAGE_LABEL else DEFAULT_FOLDER_LABEL

/** One square of the progress rail (ProgressSquares.tsx). */
internal enum class ProgressSquare { Done, Current, Todo }

internal fun progressSquare(position: Int, current: Int): ProgressSquare =
    when {
        position < current -> ProgressSquare.Done
        position == current -> ProgressSquare.Current
        else -> ProgressSquare.Todo
    }

/** The rail's spoken label and value: "Step 2 of 5", now 2 in 1..5. */
internal fun progressLabel(position: Int, total: Int): String = "Step ${position + 1} of $total"

/**
 * A stepped value: [values] hold one after another over a 0..1 clock, like RN's steppedRanges
 * (each value for its slice, the last at exactly 1). The slide and the square pop use it.
 */
internal fun stepped(clock: Float, values: List<Float>): Float {
    if (values.isEmpty()) return 0f
    val t = clock.coerceIn(0f, 1f)
    val frame = (t * values.size).toInt().coerceAtMost(values.lastIndex)
    return values[frame]
}

/** A square that becomes current pops from half size to full in whole steps (ProgressSquares.tsx POP). */
internal val PROGRESS_POP: List<Float> = listOf(0.5f, 0.75f, 1f)

/** How far the next step travels in from the side, in dp, one pixel-step at a time (StepSlide.tsx TRAVEL). */
internal val SLIDE_TRAVEL: List<Float> = listOf(24f, 14f, 6f, 0f)

/** The pop of the current square; the other states sit at full size. */
internal fun squareScale(square: ProgressSquare, clock: Float): Float =
    if (square == ProgressSquare.Current) stepped(clock, PROGRESS_POP) else 1f

/** The slide offset for a 0..1 clock: from the right going forward, from the left coming back. */
internal fun slideOffset(direction: Int, clock: Float): Float =
    stepped(clock, SLIDE_TRAVEL) * if (direction < 0) -1f else 1f

/** The slide fades from a fifth visible to fully in (StepSlide.tsx opacity 0.2..1). */
internal fun slideAlpha(clock: Float): Float = 0.2f + 0.8f * clock.coerceIn(0f, 1f)

/** One animated chunk of a step, in the order StepLayout.tsx staggers them. */
internal enum class ChunkKind { Hero, Text, Extra, Actions }

/** The stagger: hero, text, extra, then the actions, which wait for the extra only when there is one. */
internal fun chunkDelay(kind: ChunkKind, hasExtra: Boolean): Int =
    when (kind) {
        ChunkKind.Hero -> 0
        ChunkKind.Text -> 70
        ChunkKind.Extra -> 140
        ChunkKind.Actions -> if (hasExtra) 210 else 140
    }

/**
 * Where the flow is: the steps for this phone, the current one, the slide direction, and the
 * per-step flags. The RN screen keeps the same fields in useState; every move clears the folder
 * note, and a busy step cannot be left twice.
 */
internal data class OnboardingFlow(
    val steps: List<OnboardingStep>,
    val index: Int = 0,
    /** +1 when the last move went forward, -1 back: the next step slides in from that side. */
    val direction: Int = 1,
    val busy: Boolean = false,
    /** The folder step's warning under the folder row; null when there is none. */
    val folderNote: String? = null,
    /** Wi-Fi only starts off, like the setting; it changes only when a person picks or continues. */
    val wifiOnly: Boolean = false,
) {
    val step: OnboardingStep get() = steps[index.coerceIn(0, steps.lastIndex)]
    val last: Boolean get() = index >= steps.lastIndex

    /** Forward one step; on the last step it stays (finishing is the screen's call). */
    fun next(): OnboardingFlow = if (last) this else copy(index = index + 1, direction = 1, folderNote = null)

    /** Back one step, never before the first (there the system back leaves the app). */
    fun back(): OnboardingFlow = if (index == 0) this else copy(index = index - 1, direction = -1, folderNote = null)

    fun withBusy(value: Boolean): OnboardingFlow = copy(busy = value)

    fun withNote(note: String?): OnboardingFlow = copy(folderNote = note)

    fun chooseWifiOnly(value: Boolean): OnboardingFlow = copy(wifiOnly = value)
}
