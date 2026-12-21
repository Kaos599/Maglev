package com.maglev.engine.ui.screens.settings.hub

import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.maglev.engine.EngineHost
import com.maglev.engine.permissions.PermissionHelper
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.EngineStatusStore
import com.maglev.engine.ui.data.SettingsHubStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.FieldSize
import com.maglev.engine.ui.kit.KitMotion
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.screens.settings.FocusAnchor
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsFocusProvider
import com.maglev.engine.ui.screens.settings.rememberFocusDone
import com.maglev.engine.ui.screens.settings.rememberFocusTarget
import com.maglev.engine.ui.screens.settings.rowKey
import com.maglev.engine.ui.screens.settings.sectionKey
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.min

/**
 * Settings, the hub (app/(tabs)/settings.tsx): the search box, the warning banners, and every
 * section that opens a settings page, plus Stop Maglev.
 *
 * The rows come from SettingsHubLogic over the one hub store; a change made elsewhere is seen
 * after the next foreground reload. The search index is the same one a page's focus param reads.
 */
@Composable
internal fun SettingsHubScreen(
    navigation: ComposeNavigation,
    hub: SettingsHubStore,
    engineStatus: EngineStatusStore,
    assistantOn: Boolean,
    stopEngine: suspend () -> Unit = { withContext(Dispatchers.IO) { EngineHost.shutdownFromNotification() } },
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val saved by hub.data.collectAsState()
    val storage by engineStatus.storage.collectAsState()
    val permissions by engineStatus.permissions.collectAsState()
    val warning by engineStatus.configWarning.collectAsState()
    val data = saved.copy(assistantOn = assistantOn, storage = storage, permissions = permissions, configWarning = warning)

    var query by remember { mutableStateOf("") }
    val searching = query.trim().isNotEmpty()
    var stopOpen by remember { mutableStateOf(false) }
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    val context = LocalContext.current
    val focusTarget = rememberFocusTarget()
    val focusDone = rememberFocusDone()
    // The result sits under the search box and the rows are hidden while a query is typed, so leave search first.
    LaunchedEffect(focusTarget) { if (focusTarget != null) query = "" }

    val atEnd by remember {
        derivedStateOf {
            val viewport = scroll.viewportSize
            val content = scroll.maxValue + viewport
            viewport > 0 && content > 0 && nearEnd(scroll.value, viewport, content)
        }
    }
    var hintSeen by remember { mutableStateOf(data.moreHintSeen) }
    LaunchedEffect(data.moreHintSeen) { if (data.moreHintSeen) hintSeen = true }
    val dismissHint = {
        if (!hintSeen) {
            hub.markMoreHintSeen()
            hintSeen = true
        }
    }
    // Seen once the end has been reached by scrolling, not on the first nudge.
    LaunchedEffect(atEnd) { if (atEnd && scroll.value > 0) dismissHint() }

    val legacyStorage =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
            engineStatus.onPermissionStatus(PermissionHelper.status(context))
        }
    val onBannerAction: (HubBannerAction) -> Unit = { action ->
        when (action) {
            HubBannerAction.OpenNotifications -> openAppSettings(context)
            HubBannerAction.AllowBattery -> PermissionHelper.openBatterySettings(context)
            HubBannerAction.GrantLegacyStorage -> legacyStorage.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            HubBannerAction.OpenStorage -> navigation.push(Href.Path("/settings/storage"))
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            KitText(
                SettingsHubCopy.title,
                type.heading,
                colors.text,
                Modifier.padding(start = MaglevSpacing.sm).weight(1f).semantics { heading() },
                MaglevTypeSize.xl,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Box(Modifier.weight(1f)) {
            Column(
                Modifier.fillMaxSize().verticalScroll(scroll).padding(MaglevSpacing.lg).padding(bottom = MaglevSpacing.xxxl),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
            ) {
                TextField(
                    value = query,
                    onValueChange = { query = it },
                    leadingIcon = "search",
                    clearable = true,
                    clearLabel = SettingsHubCopy.clearSearch,
                    size = FieldSize.Lg,
                    placeholder = SettingsHubCopy.searchLabel,
                    accessibilityLabel = SettingsHubCopy.searchLabel,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { keyboard?.hide() }),
                    testID = "settings-search",
                )
                if (searching) {
                    SearchResults(
                        query = query,
                        onOpen = { result ->
                            keyboard?.hide()
                            navigation.push(Href.Named(result.pathname, result.params))
                        },
                    )
                } else {
                    SettingsFocusProvider(target = focusTarget, onDone = focusDone) {
                        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg)) {
                            NeedsAttention(hubBanners(data), onAction = onBannerAction)
                            for (section in hubSections(data)) {
                                HubSectionView(
                                    section = section,
                                    onOpen = { route -> navigation.push(Href.Path(route)) },
                                    onStop = { stopOpen = true },
                                )
                            }
                        }
                    }
                }
            }
            val fade by animateFloatAsState(if (atEnd) 0f else 1f, label = "bottom-fade")
            Box(
                Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .height(72.dp)
                    .alpha(fade)
                    .background(Brush.verticalGradient(listOf(Color.Transparent, colors.bg))),
            )
            if (!hintSeen && !atEnd) {
                MoreBelowPill(
                    modifier = Modifier.align(Alignment.BottomCenter),
                    onPress = {
                        dismissHint()
                        val target = min(scroll.value + scroll.viewportSize * 3 / 5, scroll.maxValue)
                        scope.launch { scroll.animateScrollTo(target) }
                    },
                )
            }
        }
    }
    if (stopOpen) StopMaglevDialog(onClose = { stopOpen = false }, stopEngine = stopEngine)
}

@Composable
private fun NeedsAttention(banners: List<HubBanner>, onAction: (HubBannerAction) -> Unit) {
    if (banners.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        FocusAnchor(sectionKey(SettingsHubCopy.needsAttention)) { SectionHeader(SettingsHubCopy.needsAttention) }
        for (banner in banners) {
            FocusAnchor(rowKey(banner.title)) {
                Banner(
                    title = banner.title,
                    body = banner.body,
                    tone = banner.tone.toKit(),
                    actionLabel = banner.actionLabel,
                    onAction = if (banner.action != null) ({ onAction(banner.action) }) else null,
                    actionBeside = banner.actionBeside,
                )
            }
        }
    }
}

@Composable
private fun HubSectionView(section: HubSection, onOpen: (String) -> Unit, onStop: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        val title = section.title
        if (title != null) FocusAnchor(sectionKey(title)) { SectionHeader(title) }
        SettingsCard {
            for (row in section.rows) {
                FocusAnchor(rowKey(row.title)) {
                    ListRow(
                        icon = row.icon,
                        title = row.title,
                        value = row.value,
                        subtitle = row.subtitle,
                        onPress = {
                            when (val action = row.action) {
                                is HubRowAction.Open -> onOpen(action.route)
                                HubRowAction.Stop -> onStop()
                            }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun SearchResults(query: String, onOpen: (HubSearchResult) -> Unit) {
    val results = remember(query) { hubSearchResults(query) }
    if (results.isEmpty()) {
        KitText(
            SettingsHubCopy.noResults(query),
            MaglevTheme.type.body,
            MaglevTheme.colors.textMuted,
            Modifier.padding(horizontal = MaglevSpacing.xs),
            MaglevTypeSize.base,
        )
        return
    }
    SettingsCard {
        for (result in results) {
            ListRow(title = result.title, subtitle = result.subtitle, onPress = { onOpen(result) })
        }
    }
}

/**
 * First-visit pill: it bobs three times, then rests. Tapping it is the caller's job (scroll
 * down, mark seen). Port of MoreBelowPill in components/settings/MoreBelow.tsx.
 */
@Composable
private fun MoreBelowPill(modifier: Modifier = Modifier, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val reduceMotion = rememberReduceMotion()
    val bob = remember { Animatable(0f) }
    LaunchedEffect(reduceMotion) {
        if (reduceMotion) return@LaunchedEffect
        repeat(3) {
            bob.animateTo(4f, tween(KitMotion.base))
            bob.animateTo(0f, tween(KitMotion.base))
        }
    }
    val shape = RoundedCornerShape(MaglevRadius.pill)
    PressableScale(
        onPress = onPress,
        modifier =
            modifier
                .padding(bottom = MaglevSpacing.md)
                .offset(y = bob.value.dp)
                .semantics { contentDescription = SettingsHubCopy.moreBelowLabel },
        shape = shape,
    ) {
        Row(
            Modifier
                .heightIn(min = MaglevTouch.min)
                .background(colors.surfaceRaised, shape)
                .border(1.dp, colors.border, shape)
                .padding(horizontal = MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            KitText(SettingsHubCopy.moreBelow, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.md)
            PixelIcon("chevron-down", size = 16.dp, color = colors.textMuted)
        }
    }
}

/** A small pause before the fade and the dialog open: the row is in a scrolling list a tap away from stopping everything. */
@Composable
private fun StopMaglevDialog(onClose: () -> Unit, stopEngine: suspend () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val close = {
        if (!busy) {
            failed = false
            onClose()
        }
    }
    Dialog(onDismissRequest = close) {
        Column(
            Modifier
                .fillMaxWidth()
                .background(colors.surface, RoundedCornerShape(MaglevRadius.lg))
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg))
                .padding(MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            KitText(
                SettingsHubCopy.stopConfirmTitle,
                type.heading,
                colors.text,
                Modifier.semantics { heading() },
                MaglevTypeSize.lg,
            )
            KitText(
                if (failed) SettingsHubCopy.stopFailed else SettingsHubCopy.stopConfirmBody,
                type.body,
                if (failed) colors.danger else colors.textMuted,
                fontSize = MaglevTypeSize.md,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(
                    label = if (failed) SettingsHubCopy.stopRetry else SettingsHubCopy.stopConfirmAction,
                    variant = ButtonVariant.DangerFilled,
                    loading = busy,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                    onPress = {
                        busy = true
                        failed = false
                        scope.launch {
                            try {
                                stopEngine()
                                onClose()
                            } catch (_: Throwable) {
                                failed = true
                            }
                            busy = false
                        }
                    },
                )
                Button(
                    label = SettingsHubCopy.cancel,
                    variant = ButtonVariant.Secondary,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                    onPress = close,
                )
            }
        }
    }
}

private fun HubBannerTone.toKit(): BannerTone =
    when (this) {
        HubBannerTone.Info -> BannerTone.Info
        HubBannerTone.Warning -> BannerTone.Warning
        HubBannerTone.Danger -> BannerTone.Danger
    }

/** Linking.openSettings(): this app's page in the system settings. */
private fun openAppSettings(context: Context) {
    try {
        context.startActivity(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    } catch (_: Exception) {
        // No settings app answered: nothing to open.
    }
}
