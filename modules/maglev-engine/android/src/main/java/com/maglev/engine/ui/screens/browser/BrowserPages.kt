package com.maglev.engine.ui.screens.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/** The browser's own screen on a phone with no working WebView. Port of components/browser/NoWebView.tsx. */
@Composable
internal fun NoWebViewScreen(
    state: BrowserState,
    actions: BrowserActions,
    navigation: ComposeNavigation,
    inTab: Boolean,
    modifier: Modifier = Modifier,
) {
    val colors = MaglevTheme.colors
    val back = !inTab && navigation.canGoBack()
    val body =
        when {
            state.restartState == WebViewRestartState.READY && state.restartFailed -> NoWebViewCopy.restartFailed
            state.restartState == WebViewRestartState.READY -> NoWebViewCopy.restartBody
            state.restartState == WebViewRestartState.BUSY -> NoWebViewCopy.restartBusyBody
            else -> NoWebViewCopy.body
        }
    Column(modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
            EmptyBlock(
                icon = "warning",
                title = NoWebViewCopy.title,
                body = body,
                primary =
                    if (state.restartState == WebViewRestartState.READY && !state.restartFailed) {
                        EmptyBlockAction(label = NoWebViewCopy.restart, onPress = actions.onRestart)
                    } else {
                        EmptyBlockAction(label = NoWebViewCopy.openSettings, onPress = actions.onOpenWebViewSettings)
                    },
                secondary =
                    if (state.restartState == WebViewRestartState.READY && !state.restartFailed) {
                        EmptyBlockAction(label = NoWebViewCopy.openSettings, onPress = actions.onOpenWebViewSettings)
                    } else if (back) {
                        EmptyBlockAction(label = NoWebViewCopy.back, onPress = { navigation.back() })
                    } else {
                        null
                    },
            )
        }
    }
}

/** The warning banner a refused load raises, floating over the page. Dismissable. */
@Composable
internal fun RefusedBanner(refused: String, onDismiss: () -> Unit) {
    val pair = if (refused == "ssl") BrowserBanners.browser.sslRefused else BrowserBanners.browser.localRefused
    Box(Modifier.fillMaxWidth().padding(MaglevSpacing.md)) {
        Banner(
            tone = BannerTone.Warning,
            title = pair.first,
            body = pair.second,
            onDismiss = onDismiss,
            floating = true,
        )
    }
}

/** A blocked page, drawn in place of the page. Port of components/browser/BlockedPage.tsx. */
@Composable
internal fun BlockedPageView(
    page: BrowserBlockedPage,
    onGoBack: () -> Unit,
    onOpenAnyway: () -> Unit,
    onTryAgain: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .verticalScroll(rememberScrollState())
            .padding(MaglevSpacing.xl),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        if (blockedPageKind(page.reason, page.list) == BlockedPageKind.CouldntStart) {
            PixelIcon("warning", size = 48.dp, color = colors.warning)
            KitText(
                BlockedPageCopy.couldntStartTitle,
                type.heading,
                colors.text,
                Modifier.semantics { heading() },
                MaglevTypeSize.xl,
            )
            KitText(BlockedPageCopy.couldntStartBody, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
            Column(Modifier.padding(top = MaglevSpacing.sm), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(BlockedPageCopy.tryAgain, onTryAgain, icon = "retry", fullWidth = true)
                Button(BlockedPageCopy.goBack, onGoBack, variant = ButtonVariant.Secondary, fullWidth = true)
            }
            return@Column
        }
        val host = blockedHost(page.url)
        PixelIcon("shield", size = 48.dp, color = colors.accentText)
        KitText(
            blockedPageTitle(page.list),
            type.heading,
            colors.text,
            Modifier.semantics { heading() },
            MaglevTypeSize.xl,
        )
        KitText(blockedPageBody(page.list, page.listName, host), type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
        Box(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(MaglevRadius.md))
                .background(colors.surface)
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                .padding(MaglevSpacing.md),
        ) {
            KitText(page.url, type.mono, colors.text, fontSize = MaglevTypeSize.sm, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
        KitText(BlockedPageCopy.openOnce, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
        Column(Modifier.padding(top = MaglevSpacing.sm), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(BlockedPageCopy.goBack, onGoBack, icon = "back", fullWidth = true)
            Button(BlockedPageCopy.openAnyway, onOpenAnyway, variant = ButtonVariant.Secondary, fullWidth = true)
        }
    }
}

/** A page that never loaded, drawn in place of it. Port of components/browser/LoadErrorPage.tsx. */
@Composable
internal fun LoadErrorPageView(
    error: BrowserLoadError,
    busy: Boolean,
    onTryAgain: () -> Unit,
    onGoBack: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val copy = loadErrorText(error.kind)
    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .verticalScroll(rememberScrollState())
            .padding(MaglevSpacing.xl),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        PixelIcon("warning", size = 48.dp, color = colors.warning)
        KitText(copy.first, type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.xl)
        KitText(copy.second, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
        Box(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(MaglevRadius.md))
                .background(colors.surface)
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                .padding(MaglevSpacing.md),
        ) {
            KitText(error.url, type.mono, colors.text, fontSize = MaglevTypeSize.sm, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Column(Modifier.padding(top = MaglevSpacing.sm), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(LoadErrorCopy.tryAgain, onTryAgain, icon = "retry", loading = busy, fullWidth = true)
            Button(LoadErrorCopy.goBack, onGoBack, variant = ButtonVariant.Secondary, fullWidth = true)
        }
    }
}

/**
 * One card per active tab for a waiting pop-up, redirect or app request. Scrim and Back dismiss
 * (block once, remember nothing). Port of components/browser/PopupCard.tsx over FloatingSheet.
 */
@Composable
internal fun PopupCard(
    prompt: TabPrompt,
    onAllowOnce: () -> Unit,
    onBlock: () -> Unit,
    onAlwaysAllow: () -> Unit,
    onDismiss: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.xl)
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(
            Modifier
                .fillMaxSize()
                .pointerInput(Unit) { detectTapGestures(onTap = { onDismiss() }) }
                // The scrim is the RN FloatingSheet's "Close" button, not an unlabeled tap.
                .semantics {
                    contentDescription = "Close"
                    role = Role.Button
                    onClick {
                        onDismiss()
                        true
                    }
                },
            contentAlignment = Alignment.BottomCenter,
        ) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(MaglevSpacing.lg)
                    .navigationBarsPadding()
                    .clip(shape)
                    .background(colors.surface)
                    .border(1.dp, colors.border, shape)
                    // A tap on the card must not reach the scrim.
                    .pointerInput(Unit) { detectTapGestures(onTap = {}) }
                    .padding(MaglevSpacing.xl),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                KitText(popupTitle(prompt.first.kind), type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.xxl)
                KitText(
                    popupTarget(prompt.first.kind, prompt.first.url),
                    type.mono,
                    colors.text,
                    fontSize = MaglevTypeSize.md,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (prompt.more > 0) {
                    KitText(BrowserTabsCopy.popup.moreBlocked(prompt.more), type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                }
                Row(
                    Modifier.fillMaxWidth().padding(top = MaglevSpacing.sm),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val sourceHost = popupSourceHost(prompt.first.sourceUrl)
                    if (sourceHost.isNotEmpty()) {
                        Button(
                            label = PopupCardCopy.alwaysAllowShort,
                            onPress = onAlwaysAllow,
                            variant = ButtonVariant.Ghost,
                            accessibilityLabel = PopupCardCopy.alwaysAllow(sourceHost),
                        )
                    }
                    Button(label = PopupCardCopy.allowOnce, onPress = onAllowOnce, variant = ButtonVariant.Secondary)
                    Spacer(Modifier.weight(1f))
                    Button(label = PopupCardCopy.block, onPress = onBlock, variant = ButtonVariant.DangerFilled)
                }
            }
        }
    }
}
