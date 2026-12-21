package com.maglev.engine.ui.screens.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.data.BrowserBlockedPage
import com.maglev.engine.ui.data.BrowserLoadError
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

/**
 * The phone has no working WebView (components/browser/NoWebView.tsx): what is missing, that
 * downloads still work, and the way to the system page. When a WebView part broke for this
 * process, Restart Maglev is the main action; while downloads run it explains why it waits.
 */
@Composable
internal fun NoWebViewPage(
    restart: String,
    failed: Boolean,
    canGoBack: Boolean,
    onRestart: () -> Unit,
    onOpenSettings: () -> Unit,
    onBack: () -> Unit,
) {
    val view = noWebViewView(restart, failed, canGoBack)
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        EmptyBlock(
            icon = "warning",
            title = NoWebViewCopy.title,
            body = view.body,
            primary =
                if (view.canRestart) {
                    EmptyBlockAction(NoWebViewCopy.restart, onRestart)
                } else {
                    EmptyBlockAction(NoWebViewCopy.openSettings, onOpenSettings)
                },
            secondary =
                if (view.showBack) {
                    EmptyBlockAction(NoWebViewCopy.back, onBack)
                } else if (!view.canRestart) {
                    null
                } else {
                    EmptyBlockAction(NoWebViewCopy.openSettings, onOpenSettings)
                },
            testID = "browser-no-webview",
        )
    }
}

/** A page that never loaded (components/browser/LoadErrorPage.tsx): what happened, the address, Try again. */
@Composable
internal fun LoadErrorPage(
    error: BrowserLoadError,
    busy: Boolean,
    onTryAgain: () -> Unit,
    onGoBack: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val copy = LoadErrorCopy.of(error.kind)
    // Centred in the viewport, and still scrollable when the copy is taller: the min height is the
    // viewport the scroll measures inside, so no weight sits under an infinite constraint.
    BoxWithConstraints(Modifier.fillMaxSize().background(colors.bg)) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .heightIn(min = maxHeight)
                .padding(MaglevSpacing.xl),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md, Alignment.CenterVertically),
        ) {
            PixelIcon("warning", size = 48.dp, color = colors.warning)
            KitText(copy.title, type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.xl)
            KitText(copy.body, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
            Box(
                Modifier
                    .fillMaxWidth()
                    .background(colors.surface, RoundedCornerShape(MaglevRadius.md))
                    .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                    .padding(MaglevSpacing.md),
            ) {
                KitText(error.url, type.mono, colors.text, fontSize = MaglevTypeSize.sm, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(LoadErrorCopy.tryAgain, onTryAgain, icon = "retry", loading = busy, fullWidth = true)
                Button(LoadErrorCopy.goBack, onGoBack, variant = ButtonVariant.Secondary, fullWidth = true)
            }
        }
    }
}

/**
 * A page a filter list blocked as a whole, or the page that says blocking never started
 * (components/browser/BlockedPage.tsx). Go back is the one lime button.
 */
@Composable
internal fun BlockedPage(
    page: BrowserBlockedPage,
    listName: String?,
    onGoBack: () -> Unit,
    onOpenAnyway: () -> Unit,
    onTryAgain: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    BoxWithConstraints(Modifier.fillMaxSize().background(colors.bg)) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .heightIn(min = maxHeight)
                .padding(MaglevSpacing.xl),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md, Alignment.CenterVertically),
        ) {
            if (page.reason == "couldntStart") {
                PixelIcon("warning", size = 48.dp, color = colors.warning)
                KitText(BlockedPageCopy.couldntStartTitle, type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.xl)
                KitText(BlockedPageCopy.couldntStartBody, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(BlockedPageCopy.tryAgain, onTryAgain, icon = "retry", fullWidth = true)
                    Button(BlockedPageCopy.goBack, onGoBack, variant = ButtonVariant.Secondary, fullWidth = true)
                }
            } else {
                PixelIcon("shield", size = 48.dp, color = colors.accentText)
                KitText(blockedPageTitle(page), type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.xl)
                KitText(blockedPageBody(page, listName), type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                Box(
                    Modifier
                        .fillMaxWidth()
                        .background(colors.surface, RoundedCornerShape(MaglevRadius.md))
                        .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                        .padding(MaglevSpacing.md),
                ) {
                    KitText(page.url, type.mono, colors.text, fontSize = MaglevTypeSize.sm)
                }
                KitText(BlockedPageCopy.openOnce, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(BlockedPageCopy.goBack, onGoBack, icon = "back", fullWidth = true)
                    Button(BlockedPageCopy.openAnyway, onOpenAnyway, variant = ButtonVariant.Secondary, fullWidth = true)
                }
            }
        }
    }
}

/** The page crashed (browser.tsx `crashed`): a full block with one Reload. */
@Composable
internal fun CrashedPage(onReload: () -> Unit) {
    Box(
        Modifier
            .fillMaxSize()
            .background(MaglevTheme.colors.bg),
        contentAlignment = Alignment.Center,
    ) {
        EmptyBlock(
            icon = "warning",
            error = true,
            title = EmptyBrowserCopy.crashed.title,
            body = EmptyBrowserCopy.crashed.body,
            primary = EmptyBlockAction(EmptyBrowserCopy.reload, onReload),
        )
    }
}
