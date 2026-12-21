package com.maglev.engine.ui.screens.onboarding

import android.Manifest
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maglev.engine.R
import com.maglev.engine.permissions.PermissionHelper
import com.maglev.engine.ui.data.DownloadFolder
import com.maglev.engine.ui.data.EngineStatusStore
import com.maglev.engine.ui.data.SettingsStore
import com.maglev.engine.ui.data.markHighlightsSeen
import com.maglev.engine.ui.data.savePickedFolder
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitMotion
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.platformType
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.theme.LocalHapticsEnabled
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.launch

/**
 * First run (app/onboarding.tsx): welcome, the notification permission where Android asks for
 * it, the download folder, keeping the app alive in the background, and the mobile-data choice.
 * The last step saves the choice and marks setup done.
 *
 * The copy and the rules are [OnboardingCopy] and [OnboardingLogic]; the settings are the host's
 * one [SettingsStore] payload and the folder/permission answers the host's [EngineStatusStore].
 * Finishing writes `onboarded` into that payload and nothing else: the root guard (React Native's
 * today, a host observer later) is what leaves the flow, exactly as in the RN screen.
 */
@Composable
internal fun OnboardingScreen(
    settings: SettingsStore,
    engineStatus: EngineStatusStore,
) {
    val colors = MaglevTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val hapticsEnabled = LocalHapticsEnabled.current
    val apiLevel = Build.VERSION.SDK_INT
    val steps = remember(apiLevel) { onboardingSteps(apiLevel) }
    var flow by remember(steps) { mutableStateOf(OnboardingFlow(steps)) }

    val saved by settings.onboarding.collectAsState()
    val storage by engineStatus.storage.collectAsState()
    val permissions by engineStatus.permissions.collectAsState()
    val legacyPending = legacyAccessPending(apiLevel, permissions?.legacyStorage)
    val folderLabel = folderLabel(saved.folder?.displayName, storage?.fallback == true, legacyPending)

    fun buzz(haptic: MaglevHaptic) {
        if (hapticsEnabled) haptics.performHapticFeedback(haptic.platformType())
    }

    fun refreshPermissions() {
        engineStatus.onPermissionStatus(PermissionHelper.status(context))
    }

    fun finish() {
        markHighlightsSeen(context)
        settings.updateOnboarding { it.copy(onboarded = true) }
    }

    fun saveNetwork() {
        buzz(MaglevHaptic.Commit)
        markHighlightsSeen(context)
        settings.updateOnboarding { it.copy(wifiOnly = flow.wifiOnly, onboarded = true) }
    }

    // Back goes to the previous step; on the first step the host/system default applies.
    BackHandler(enabled = flow.index > 0) { flow = flow.back() }

    val notifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        refreshPermissions()
        if (granted) buzz(MaglevHaptic.Done)
        flow = flow.withBusy(false).next()
    }

    val legacyStorage = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        refreshPermissions()
        val status = engineStatus.permissions.value?.legacyStorage
        if (!granted || status == "denied") {
            flow = flow.withBusy(false).withNote(OnboardingCopy.storageRefused)
        } else {
            flow = flow.withBusy(false).next()
        }
    }

    val folderPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { tree ->
        if (tree == null) {
            flow = flow.withBusy(false)
            return@rememberLauncherForActivityResult
        }
        scope.launch {
            val folder: DownloadFolder? = savePickedFolder(context, tree)
            flow =
                if (folder != null) {
                    settings.updateOnboarding { it.copy(folder = folder) }
                    flow.withBusy(false).withNote(null)
                } else {
                    flow.withBusy(false)
                }
        }
    }

    fun useFolder() {
        buzz(MaglevHaptic.Tap)
        if (legacyPending) {
            flow = flow.withBusy(true)
            legacyStorage.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        } else {
            flow = flow.next()
        }
    }

    fun allowBackground() {
        flow = flow.withBusy(true)
        // Opens the phone's battery screen; the answer is the person's to make there.
        PermissionHelper.openBatterySettings(context)
        refreshPermissions()
        flow = flow.withBusy(false).next()
    }

    Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding().testTag("onboarding")) {
        Column(
            Modifier.fillMaxWidth().padding(top = MaglevSpacing.xl, bottom = MaglevSpacing.sm),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            ProgressSquares(flow.index, steps.size)
        }
        key(flow.step) {
            StepSlide(direction = flow.direction) {
                val step = flow.step
                when (step) {
                    OnboardingStep.Welcome ->
                        StepLayout(
                            hero = { BrandMark() },
                            title = OnboardingCopy.welcomeTitle,
                            body = OnboardingCopy.welcomeBody,
                            detail = OnboardingCopy.welcomeDetail,
                            actions = {
                                Button(
                                    label = OnboardingCopy.getStarted,
                                    onPress = { flow = flow.next() },
                                    size = ButtonSize.Lg,
                                    fullWidth = true,
                                )
                                Button(
                                    label = OnboardingCopy.skipSetup,
                                    onPress = { finish() },
                                    variant = ButtonVariant.Ghost,
                                    fullWidth = true,
                                )
                            },
                        )
                    OnboardingStep.Notifications ->
                        StepLayout(
                            hero = { IconTile("bell") },
                            title = OnboardingCopy.notificationsTitle,
                            body = OnboardingCopy.notificationsBody,
                            actions = {
                                Button(
                                    label = OnboardingCopy.allow,
                                    onPress = {
                                        flow = flow.withBusy(true)
                                        notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
                                    },
                                    size = ButtonSize.Lg,
                                    fullWidth = true,
                                    loading = flow.busy,
                                )
                                Button(
                                    label = OnboardingCopy.notNow,
                                    onPress = { flow = flow.next() },
                                    variant = ButtonVariant.Ghost,
                                    fullWidth = true,
                                    disabled = flow.busy,
                                )
                            },
                        )
                    OnboardingStep.Folder ->
                        StepLayout(
                            hero = { IconTile("folder") },
                            title = OnboardingCopy.folderTitle,
                            body = OnboardingCopy.folderBody,
                            extra = {
                                Column(
                                    Modifier.padding(top = MaglevSpacing.xl),
                                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                                ) {
                                    FolderRow(folderLabel)
                                    if (saved.folder?.mode == "staging") StagingCaption()
                                    flow.folderNote?.let { note -> Banner(title = note, tone = BannerTone.Warning) }
                                }
                            },
                            actions = {
                                Button(
                                    label = OnboardingCopy.useThisFolder,
                                    onPress = { useFolder() },
                                    size = ButtonSize.Lg,
                                    fullWidth = true,
                                    loading = flow.busy,
                                )
                                Button(
                                    label = OnboardingCopy.chooseAnother,
                                    onPress = {
                                        flow = flow.withBusy(true)
                                        folderPicker.launch(null)
                                    },
                                    variant = ButtonVariant.Secondary,
                                    fullWidth = true,
                                    disabled = flow.busy,
                                )
                                Button(
                                    label = OnboardingCopy.skip,
                                    onPress = { flow = flow.next() },
                                    variant = ButtonVariant.Ghost,
                                    fullWidth = true,
                                    disabled = flow.busy,
                                )
                            },
                        )
                    OnboardingStep.Background ->
                        StepLayout(
                            hero = { IconTile("power") },
                            title = OnboardingCopy.backgroundTitle,
                            body = OnboardingCopy.backgroundBody,
                            actions = {
                                Button(
                                    label = OnboardingCopy.allow,
                                    onPress = { allowBackground() },
                                    size = ButtonSize.Lg,
                                    fullWidth = true,
                                    loading = flow.busy,
                                )
                                Button(
                                    label = OnboardingCopy.skip,
                                    onPress = { flow = flow.next() },
                                    variant = ButtonVariant.Ghost,
                                    fullWidth = true,
                                    disabled = flow.busy,
                                )
                            },
                        )
                    OnboardingStep.MobileData ->
                        StepLayout(
                            hero = { IconTile("wifi") },
                            title = OnboardingCopy.mobileDataTitle,
                            body = OnboardingCopy.mobileDataBody,
                            extra = {
                                Column(
                                    Modifier.padding(top = MaglevSpacing.xl),
                                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                                ) {
                                    ListRow(
                                        title = OnboardingCopy.wifiOnly,
                                        subtitle = OnboardingCopy.wifiOnlySubtitle,
                                        selected = flow.wifiOnly,
                                        onPress = {
                                            if (!flow.wifiOnly) buzz(MaglevHaptic.Select)
                                            flow = flow.chooseWifiOnly(true)
                                        },
                                    )
                                    ListRow(
                                        title = OnboardingCopy.mobileData,
                                        subtitle = OnboardingCopy.mobileDataSubtitle,
                                        selected = !flow.wifiOnly,
                                        onPress = {
                                            if (flow.wifiOnly) buzz(MaglevHaptic.Select)
                                            flow = flow.chooseWifiOnly(false)
                                        },
                                    )
                                }
                            },
                            actions = {
                                Button(
                                    label = OnboardingCopy.continueLabel,
                                    onPress = { saveNetwork() },
                                    size = ButtonSize.Lg,
                                    fullWidth = true,
                                )
                            },
                        )
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The step's shared layout (components/onboarding/)
// ---------------------------------------------------------------------------------------------

/** One chunk fades in and rises 8 dp; chunks are staggered by 70 ms. A new step replays it. */
@Composable
private fun Chunk(delay: Int, modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
    val reduce = rememberReduceMotion()
    val clock = remember { Animatable(0f) }
    LaunchedEffect(reduce) {
        clock.animateTo(
            targetValue = 1f,
            animationSpec =
                tween(
                    durationMillis = if (reduce) KitMotion.exit else KitMotion.base,
                    delayMillis = if (reduce) 0 else delay,
                    // A steeper ease-out than the cubic: the rise lands softly and stops dead.
                    easing = CubicBezierEasing(0.2f, 0f, 0f, 1f),
                ),
        )
    }
    Box(
        modifier.graphicsLayer {
            alpha = clock.value
            if (!reduce) translationY = (1f - clock.value) * 8.dp.toPx()
        },
        content = content,
    )
}

/**
 * One onboarding step: hero, title, body, optional detail and extra, then the buttons
 * (StepLayout.tsx). The main column takes the height it can and centres; the actions sit at the
 * bottom.
 */
@Composable
private fun StepLayout(
    hero: @Composable () -> Unit,
    title: String,
    body: String,
    detail: String? = null,
    extra: (@Composable () -> Unit)? = null,
    actions: @Composable ColumnScope.() -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(Modifier.fillMaxSize().padding(start = MaglevSpacing.xxl, end = MaglevSpacing.xxl, bottom = MaglevSpacing.xxl)) {
        Column(
            Modifier.weight(1f),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Chunk(delay = chunkDelay(ChunkKind.Hero, hasExtra = extra != null)) {
                Box(Modifier.padding(bottom = MaglevSpacing.xxl)) { hero() }
            }
            Chunk(delay = chunkDelay(ChunkKind.Text, hasExtra = extra != null)) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    KitText(
                        title,
                        type.bodyStrong,
                        colors.text,
                        Modifier.semantics { heading() },
                        MaglevTypeSize.xxl,
                        textAlign = TextAlign.Center,
                        lineHeight = 28.sp,
                    )
                    KitText(
                        body,
                        type.body,
                        colors.textMuted,
                        Modifier.padding(top = MaglevSpacing.md).widthIn(max = 320.dp),
                        MaglevTypeSize.lg,
                        textAlign = TextAlign.Center,
                        lineHeight = 22.sp,
                    )
                    if (detail != null) {
                        KitText(
                            detail,
                            type.body,
                            colors.textMuted,
                            Modifier.padding(top = MaglevSpacing.sm).widthIn(max = 300.dp),
                            MaglevTypeSize.base,
                            textAlign = TextAlign.Center,
                            lineHeight = 20.sp,
                        )
                    }
                }
            }
            if (extra != null) {
                // The main column centres its children, so the extra takes the full width itself;
                // otherwise rows inside it collapse to a sliver.
                Chunk(delay = chunkDelay(ChunkKind.Extra, hasExtra = true), modifier = Modifier.fillMaxWidth()) { extra() }
            }
        }
        Chunk(delay = chunkDelay(ChunkKind.Actions, hasExtra = extra != null)) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm), content = actions)
        }
    }
}

/**
 * Moving between steps: the content slides in from the side in four whole-pixel steps and fades
 * in. With reduce motion it only fades. It never delays anything: the content is tappable from
 * the first frame.
 */
@Composable
private fun StepSlide(direction: Int, content: @Composable () -> Unit) {
    val reduce = rememberReduceMotion()
    val clock = remember { Animatable(0f) }
    LaunchedEffect(reduce) {
        clock.animateTo(
            targetValue = 1f,
            animationSpec = tween(
                durationMillis = if (reduce) KitMotion.exit else KitMotion.base,
                easing = LinearEasing,
            ),
        )
    }
    Box(
        Modifier.fillMaxSize().graphicsLayer {
            alpha = slideAlpha(clock.value)
            if (!reduce) translationX = slideOffset(direction, clock.value).dp.toPx()
        },
    ) {
        content()
    }
}

/** Pixel progress rail: one square per step. Passed steps are muted, the current one is the accent. */
@Composable
private fun ProgressSquares(index: Int, total: Int) {
    val colors = MaglevTheme.colors
    Row(
        Modifier.semantics(mergeDescendants = true) {
            contentDescription = OnboardingCopy.progress(index + 1, total)
            progressBarRangeInfo = ProgressBarRangeInfo(index + 1f, 1f..total.toFloat())
        },
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(total) { position ->
            Square(progressSquare(position, index))
        }
    }
}

/** A square that becomes current pops from half size to full in whole steps. */
@Composable
private fun Square(square: ProgressSquare) {
    val colors = MaglevTheme.colors
    val reduce = rememberReduceMotion()
    val clock = remember { Animatable(if (square == ProgressSquare.Current) 0f else 1f) }
    LaunchedEffect(square, reduce) {
        if (square != ProgressSquare.Current || reduce) {
            clock.snapTo(1f)
            return@LaunchedEffect
        }
        clock.snapTo(0f)
        // Linear on purpose: the clock feeds a stepped scale, so the steps carry the easing.
        clock.animateTo(1f, tween(KitMotion.release, easing = LinearEasing))
    }
    val fill = when (square) {
        ProgressSquare.Current -> colors.accent
        ProgressSquare.Done -> colors.textMuted
        ProgressSquare.Todo -> colors.border
    }
    Box(
        Modifier.size(8.dp).graphicsLayer {
            val scale = squareScale(square, clock.value)
            scaleX = scale
            scaleY = scale
        }.background(fill),
    )
}

/** The 56 dp rounded tile behind a step's icon. */
@Composable
private fun IconTile(icon: String) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Box(
        Modifier.size(56.dp).background(colors.surfaceRaised, shape).border(1.dp, colors.border, shape),
        contentAlignment = Alignment.Center,
    ) {
        PixelIcon(icon, size = 24.dp, color = colors.accentText)
    }
}

/**
 * The welcome hero: the app's own mark drawable. The animated arrival and cruise
 * (MaglevMark.tsx) are not ported, so this is the still mark, labelled like the RN image.
 */
@Composable
private fun BrandMark() {
    val painter = painterResource(R.drawable.maglev_mark)
    Image(
        painter = painter,
        contentDescription = OnboardingCopy.brandLabel,
        modifier = Modifier.height(96.dp).aspectRatio(painter.intrinsicSize.width / painter.intrinsicSize.height),
        contentScale = ContentScale.Fit,
    )
}

/** The current folder, one line, with the middle cut off when it does not fit. */
@Composable
private fun FolderRow(label: String) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .background(colors.surface, shape)
            .border(1.dp, colors.border, shape)
            .semantics(mergeDescendants = true) { contentDescription = OnboardingCopy.currentFolder(label) }
            .padding(horizontal = MaglevSpacing.lg),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PixelIcon("folder", size = 20.dp, color = colors.textMuted)
        KitText(
            label,
            type.mono,
            colors.text,
            Modifier.weight(1f, fill = false),
            MaglevTypeSize.md,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** A staging folder gets its files copied in when a download finishes. */
@Composable
private fun StagingCaption() {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    KitText(
        OnboardingCopy.stagingCaption,
        type.body,
        colors.textMuted,
        Modifier.fillMaxWidth(),
        MaglevTypeSize.sm,
        textAlign = TextAlign.Center,
        lineHeight = 17.sp,
    )
}
