package com.maglev.engine.ui.screens.settings

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.navigation.LocalRouteContext
import com.maglev.engine.ui.navigation.LocalRouter
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevTheme
import kotlinx.coroutines.delay

/**
 * Settings search focus, ported from components/settings/settingsFocus.tsx: a search result
 * opens its page with `focus=<setting id>`; the page scrolls to that row (or its section) and
 * lights it briefly. One implementation, shared by the Settings hub and every settings page.
 *
 * [SettingsFocusProvider] registers anchors and runs the scroll/hold/fade; [FocusAnchor] marks
 * a row or header. Outside a provider an anchor draws its content untouched, as in RN.
 * [FocusTarget], the row a focus id names, lives with the index matching in SettingsSearch.kt.
 */

/** How long the found row stays lit while the scroll settles, then how long it fades (RN's values). */
internal const val FOCUS_HOLD_MS: Long = 1500

internal const val FOCUS_FADE_MS: Int = 900

/** What an anchor can ask of the provider: where to register, and whether it is lit. */
@OptIn(ExperimentalFoundationApi::class)
internal class SettingsFocusHandle(
    private val registerFn: (String, BringIntoViewRequester?) -> Unit,
    private val highlightedFn: () -> String?,
    private val pulseFn: () -> Float,
) {
    fun register(key: String, requester: BringIntoViewRequester?) = registerFn(key, requester)

    fun isHighlighted(key: String): Boolean = highlightedFn() == key

    /** The current highlight opacity, 1 while held and fading to 0. */
    fun pulse(): Float = pulseFn()
}

private val LocalSettingsFocus = staticCompositionLocalOf<SettingsFocusHandle?> { null }

/**
 * The focus target of the screen under this composition: its `focus` param looked up in the
 * settings index. Null when there is no param or it names nothing.
 */
@Composable
internal fun rememberFocusTarget(): FocusTarget? {
    val focus = LocalRouteContext.current.params["focus"]
    return remember(focus) { focusTargetOf(focus) }
}

/** Clears the focus param once it was handled, so coming back does not scroll again. */
@Composable
internal fun rememberFocusDone(): () -> Unit {
    val router = LocalRouter.current
    return remember(router) { { router.setParams(mapOf("focus" to null)) } }
}

/**
 * Scrolls to the target row (or its section) and highlights it, then calls [onDone]. It gives
 * up after 2 s when nothing registered, as the RN provider does. Rows register as they lay out.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun SettingsFocusProvider(
    target: FocusTarget?,
    onDone: () -> Unit,
    content: @Composable () -> Unit,
) {
    val anchors = remember { mutableStateMapOf<String, BringIntoViewRequester>() }
    val highlighted = remember { mutableStateOf<String?>(null) }
    val pulse = remember { Animatable(0f) }
    var handled by remember(target?.title, target?.section) { mutableStateOf(false) }
    val handle =
        remember {
            SettingsFocusHandle(
                registerFn = { key, requester ->
                    if (requester == null) anchors.remove(key) else anchors[key] = requester
                },
                highlightedFn = { highlighted.value },
                pulseFn = { pulse.value },
            )
        }

    // The keys are read here, so a row that registers later recomposes this and tries again.
    val keys = anchors.keys.toList()
    LaunchedEffect(target, keys) {
        if (handled || target == null) return@LaunchedEffect
        val key = pickAnchor(target, keys) ?: return@LaunchedEffect
        val requester = anchors[key] ?: return@LaunchedEffect
        handled = true
        highlighted.value = key
        pulse.snapTo(1f)
        // The scroll runs first; the highlight is held at full strength while it settles.
        requester.bringIntoView()
        delay(FOCUS_HOLD_MS)
        pulse.animateTo(0f, tween(FOCUS_FADE_MS))
        highlighted.value = null
        onDone()
    }
    LaunchedEffect(target) {
        if (target == null) return@LaunchedEffect
        delay(2000)
        if (!handled) {
            handled = true
            onDone()
        }
    }

    CompositionLocalProvider(LocalSettingsFocus provides handle) { content() }
}

/**
 * Marks a row or section header so a search result can scroll to it and light it. The overlay
 * is drawn over the content (never behind it) and is hidden from screen readers.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun FocusAnchor(anchorKey: String, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val focus = LocalSettingsFocus.current
    if (focus == null) {
        content()
        return
    }
    val requester = remember { BringIntoViewRequester() }
    DisposableEffect(focus, anchorKey) {
        focus.register(anchorKey, requester)
        onDispose { focus.register(anchorKey, null) }
    }
    val colors = MaglevTheme.colors
    Box(modifier.bringIntoViewRequester(requester)) {
        content()
        if (focus.isHighlighted(anchorKey)) {
            val shape = RoundedCornerShape(MaglevRadius.md)
            Box(
                Modifier
                    .matchParentSize()
                    .alpha(focus.pulse())
                    .background(colors.accent.copy(alpha = 0.2f), shape)
                    .border(1.dp, colors.accent, shape)
                    .clearAndSetSemantics {},
            )
        }
    }
}
