package com.maglev.engine.ui.screens.browser

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.hint
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.BROWSER_MAX_TABS
import com.maglev.engine.ui.data.BrowserPrefsStore
import com.maglev.engine.ui.data.BrowserSession
import com.maglev.engine.ui.data.BrowserStartData
import com.maglev.engine.ui.data.BrowserTab
import com.maglev.engine.ui.data.BrowserTabData
import com.maglev.engine.ui.data.StartBookmark
import com.maglev.engine.ui.data.StartFrequent
import com.maglev.engine.ui.data.StartRecent
import com.maglev.engine.ui.data.activeTab
import com.maglev.engine.ui.data.hostAllowed
import com.maglev.engine.ui.data.isBlank
import com.maglev.engine.ui.data.redirectSiteKey
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.ProgressBar
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay

/**
 * What the screen asks the host to do. Every callback is a no-op by default, so a preview or a
 * test can draw the screen without a WebView; the host wires them to the engine and the tabs.
 */
internal data class BrowserActions(
    val onOpenAddress: (BrowserTarget) -> Unit = {},
    val onPageBack: () -> Unit = {},
    val onPageForward: () -> Unit = {},
    val onReload: () -> Unit = {},
    val onStop: () -> Unit = {},
    val onSharePage: (url: String, title: String) -> Unit = { _, _ -> },
    val onToggleBookmark: (url: String, title: String) -> Unit = { _, _ -> },
    val onFind: (query: String) -> Unit = {},
    val onFindStep: (forward: Boolean) -> Unit = {},
    val onClearSiteData: (host: String) -> Unit = {},
    val onOpenTransfer: () -> Unit = {},
    val onRestart: () -> Unit = {},
    val onOpenWebViewSettings: () -> Unit = {},
    val onLeave: () -> Unit = {},
    val onOpenBookmark: (StartBookmark) -> Unit = {},
    val onOpenFrequent: (StartFrequent) -> Unit = {},
    val onOpenRecent: (StartRecent) -> Unit = {},
    val onHintShown: () -> Unit = {},
    val onHintDone: () -> Unit = {},
    val onDismissRefused: () -> Unit = {},
    val onSetVisitExempt: (Boolean) -> Unit = {},
)

/**
 * What the page slot needs: the switches the React Native browser handed its WebView. The
 * WebView itself is a native view the Kotlin host already owns, and this slice does not port it.
 */
internal data class BrowserPageOptions(
    val desktopMode: Boolean = false,
    val adBlock: Boolean = true,
    val privateMode: Boolean = false,
)

/**
 * The Browser tab (app/(tabs)/browse.tsx → app/browser.tsx), first slice: the address bar and
 * its editing state, the progress line, the start page, the no-WebView screen, the refused,
 * visit-exempt and crashed states, the blocked and load-error pages, the Files button and its
 * hint, find in page, the tab list, the page menu and site settings.
 *
 * Not in this slice (handbook/designs/ui-port.md, US02): the WebView page itself and its
 * pull-to-refresh, the address-bar swipe (and its hint), tab groups and their strip/sheet, the
 * found-files tray and the download/stream/link/media sheets behind it, the pop-up card, the
 * sign-in bar, the bookmark edit sheet, history suggestions under the address, the relink
 * banner, and the undo notices.
 */
@Composable
internal fun BrowserScreen(
    navigation: ComposeNavigation,
    prefsStore: BrowserPrefsStore,
    session: BrowserSession,
    start: BrowserStartData = BrowserStartData(),
    dataFor: (String) -> BrowserTabData = { BrowserTabData() },
    actions: BrowserActions = BrowserActions(),
    webViewAvailable: Boolean = true,
    webViewRestart: String = "none",
    webViewRestartFailed: Boolean = false,
    inTab: Boolean = false,
    findResult: FindResult? = null,
    pageContent: @Composable (BrowserTab, BrowserPageOptions) -> Unit = { _, _ -> },
) {
    val colors = MaglevTheme.colors
    val prefs by prefsStore.prefs.collectAsState()
    val tabsState by session.state.collectAsState()
    val tab = activeTab(tabsState)
    val activeId = tab?.id ?: ""
    val data = dataFor(activeId)
    val page = data.page
    val hasPage = tab != null && !isBlank(tab)

    var editing by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf("") }
    var findOpen by remember { mutableStateOf(false) }
    var findQuery by remember { mutableStateOf("") }
    var menuOpen by remember { mutableStateOf(false) }
    var siteOpen by remember { mutableStateOf(false) }
    var clearOpen by remember { mutableStateOf(false) }
    var switcherOpen by remember { mutableStateOf(false) }
    var desktop by remember { mutableStateOf(prefs.desktopMode) }
    LaunchedEffect(prefs.desktopMode) { desktop = prefs.desktopMode }

    val keyboard = LocalSoftwareKeyboardController.current
    val pageUrl = page.url.ifEmpty { tab?.url ?: "" }
    val pageTitle = page.title.ifEmpty { tab?.title ?: "" }
    val pageHost = pageHostOf(page.url, tab?.url ?: "")
    val isWebPage = Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(pageUrl)
    val savedHere = pageUrl.isNotEmpty() && isBookmarked(start.bookmarks.map { it.url }, pageUrl)
    val shownFound = visibleFound(data.found, data.dismissed)
    val foundCount = listedCount(shownFound, prefs.hideSmallFiles)
    val hintDue = foundHintDue(foundCount, data.hint, trayOpen = false, loading = page.loading)
    var hintDone by remember(activeId, foundCount) { mutableStateOf(false) }
    val hintShown = !hintDone && foundCount > 0 && (hintDue || foundHintShown(data.hint, foundCount, trayOpen = false))
    val allowedHere = hostAllowed(pageHost, prefs.allowAdsHosts)
    val popupsAllowedHere = hostAllowed(pageHost, prefs.popupAllowHosts)
    val popupsBlockedAtSite = hostAllowed(pageHost, prefs.popupBlockHosts)
    val popupSiteMode = if (popupsBlockedAtSite) "block" else if (popupsAllowedHere) "allow" else "ask"
    // What a pop-up actually does here: the site's choice, or the browser's when the site has none.
    val effectivePopupMode = effectivePopupMode(popupSiteMode, prefs.popupPolicy)
    // A blocked redirect counts only while its site is still on the block list, and not on a dead page.
    val redirectHost = redirectSiteKey(pageHost)
    val redirectsBlockedHere = prefs.redirectBlockHosts.contains(redirectHost)
    val currentRedirects =
        if (data.crashed || data.refused != null) {
            emptyList()
        } else {
            data.blockedRedirects.filter { redirectSiteKey(it.sourceUrl) in prefs.redirectBlockHosts }
        }
    val hasBlockedRedirect = currentRedirects.isNotEmpty()
    val loading = page.loading

    val leaveEditing: () -> Unit = {
        editing = false
        keyboard?.hide()
    }
    val submitAddress = {
        val target = browserTarget(draft, prefs.searchEngine, prefs.customEngines)
        if (target != BrowserTarget.Empty) actions.onOpenAddress(target)
        leaveEditing()
        Unit
    }
    val startEditing: (String?) -> Unit = { url ->
        draft = url ?: pageUrl
        editing = true
    }

    // Sheets and dialogs dismiss themselves (their Dialog's back), so only the bar states are here.
    BackHandler(enabled = editing || findOpen || switcherOpen) {
        when {
            editing -> leaveEditing()
            findOpen -> findOpen = false
            switcherOpen -> switcherOpen = false
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .windowInsetsPadding(
                WindowInsets.safeDrawing.only(
                    if (inTab) {
                        WindowInsetsSides.Top + WindowInsetsSides.Horizontal
                    } else {
                        WindowInsetsSides.Top + WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom
                    },
                ),
            ),
    ) {
        if (!webViewAvailable) {
            NoWebViewPage(
                restart = webViewRestart,
                failed = webViewRestartFailed,
                canGoBack = !inTab && navigation.canGoBack(),
                onRestart = actions.onRestart,
                onOpenSettings = actions.onOpenWebViewSettings,
                onBack = { navigation.back() },
            )
            return@Column
        }

        when {
            findOpen ->
                FindBar(
                    query = findQuery,
                    onQueryChange = { findQuery = it },
                    result = findResult,
                    onSearch = actions.onFind,
                    onStep = actions.onFindStep,
                    onClose = {
                        findOpen = false
                        findQuery = ""
                    },
                )
            editing ->
                EditBar(
                    draft = draft,
                    onDraftChange = { draft = it },
                    privateMode = prefs.privateBrowsing,
                    onSubmit = submitAddress,
                    onClear = { draft = "" },
                    onBack = leaveEditing,
                )
            else ->
                AddressBar(
                    address = idleAddressText(page.url, tab?.url ?: ""),
                    privateMode = prefs.privateBrowsing,
                    saved = savedHere,
                    hasUrl = pageUrl.isNotEmpty(),
                    secure = page.secure,
                    hasBlockedRedirect = hasBlockedRedirect,
                    tabCount = tabsState.tabs.size,
                    onStartEditing = { startEditing(null) },
                    onOpenBookmark = { navigation.push(Href.Path("/browser-bookmarks")) },
                    onOpenSite = { siteOpen = true },
                    onOpenSwitcher = { switcherOpen = true },
                    onOpenMenu = { menuOpen = true },
                )
        }

        if (loading) {
            ProgressBar(
                modifier = Modifier.fillMaxWidth().height(3.dp),
                progress = progressFraction(page.progress),
                indeterminate = progressIndeterminate(page.progress),
                decorative = true,
                resetKey = activeId,
            )
        }

        Box(Modifier.weight(1f)) {
            if (hasPage && tab != null) {
                pageContent(tab, BrowserPageOptions(desktopMode = desktop, adBlock = prefs.adBlock, privateMode = prefs.privateBrowsing))
            } else {
                StartPage(
                    sections = startSections(start, prefs),
                    onOpenBookmark = actions.onOpenBookmark,
                    onOpenFrequent = actions.onOpenFrequent,
                    onOpenRecent = actions.onOpenRecent,
                    onOpenBookmarks = { navigation.push(Href.Path("/browser-bookmarks")) },
                    onOpenHistory = { navigation.push(Href.Path("/browser-history")) },
                )
            }

            refusedBanner(data.refused)?.let { copy ->
                Box(
                    Modifier.fillMaxWidth().padding(MaglevSpacing.md),
                    contentAlignment = Alignment.TopCenter,
                ) {
                    Banner(
                        title = copy.title,
                        body = copy.body,
                        tone = BannerTone.Warning,
                        floating = true,
                        onDismiss = actions.onDismissRefused,
                    )
                }
            }

            if (hasPage) {
                when (pageCover(data, hasPage)) {
                    PageCover.BLOCKED -> {
                        val blocked = data.blockedPage
                        if (blocked != null) {
                            BlockedPage(
                                page = blocked,
                                listName = null,
                                onGoBack = actions.onPageBack,
                                onOpenAnyway = {},
                                onTryAgain = actions.onReload,
                            )
                        }
                    }
                    PageCover.LOAD_ERROR -> {
                        val error = shownLoadError(data)
                        if (error != null) {
                            LoadErrorPage(
                                error = error,
                                busy = data.loadRetrying,
                                onTryAgain = actions.onReload,
                                onGoBack = actions.onPageBack,
                            )
                        }
                    }
                    PageCover.NONE -> Unit
                }
                if (page.visitExempt && data.blockedPage == null) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = MaglevSpacing.md)
                            .padding(bottom = MaglevTouch.min + MaglevSpacing.lg),
                        contentAlignment = Alignment.BottomCenter,
                    ) {
                        Banner(
                            title = PageMenuCopy.visitOff,
                            tone = BannerTone.Neutral,
                            actionLabel = PageMenuCopy.visitOn,
                            onAction = { actions.onSetVisitExempt(false) },
                        )
                    }
                }
                if (data.crashed) CrashedPage(onReload = actions.onReload)
                FilesOverlay(count = foundCount, onOpen = actions.onOpenTransfer)
                if (hintShown) {
                    FoundHint(
                        count = foundCount,
                        onShown = actions.onHintShown,
                        onDone = {
                            hintDone = true
                            actions.onHintDone()
                        },
                    )
                }
            }
        }
    }

    BrowserMenuSheet(
        visible = menuOpen,
        onClose = { menuOpen = false },
        input =
            BrowserMenuInput(
                hasPage = hasPage,
                isWebPage = isWebPage,
                loading = loading,
                canGoBack = page.canGoBack,
                canGoForward = page.canGoForward,
                savedHere = savedHere,
                desktop = desktop,
                pageHost = pageHost,
                adBlock = prefs.adBlock,
                adsAllowedHere = allowedHere,
                visitExempt = page.visitExempt,
                popupMode = effectivePopupMode,
                blockedHere = data.blocked,
                inTab = inTab,
            ),
        onAction = { key ->
            when (key) {
                "back" -> {
                    menuOpen = false
                    actions.onPageBack()
                }
                "bookmark" -> {
                    menuOpen = false
                    actions.onToggleBookmark(pageUrl, pageTitle)
                }
                "reload" -> {
                    menuOpen = false
                    if (loading) actions.onStop() else actions.onReload()
                }
                "share" -> {
                    menuOpen = false
                    actions.onSharePage(pageUrl, pageTitle)
                }
                "forward" -> {
                    menuOpen = false
                    actions.onPageForward()
                }
                "find" -> {
                    menuOpen = false
                    findOpen = true
                }
                "visitExempt" -> {
                    menuOpen = false
                    actions.onSetVisitExempt(!page.visitExempt)
                }
                "site" -> {
                    menuOpen = false
                    siteOpen = true
                }
                "bookmarks" -> {
                    menuOpen = false
                    navigation.push(Href.Path("/browser-bookmarks"))
                }
                "history" -> {
                    menuOpen = false
                    navigation.push(Href.Path("/browser-history"))
                }
                "settings" -> {
                    menuOpen = false
                    navigation.push(Href.Path("/settings/browser"))
                }
                "closeBrowser" -> {
                    menuOpen = false
                    actions.onLeave()
                }
            }
        },
        onToggleDesktop = { desktop = it },
    )

    TabSwitcherSheet(
        visible = switcherOpen,
        onClose = { switcherOpen = false },
        state = tabsState,
        onSelect = {
            session.select(it)
            switcherOpen = false
        },
        onCloseTab = { session.close(it) },
        onNewTab = {
            if (session.open() != null) {
                switcherOpen = false
                startEditing("")
            }
        },
        canOpenTab = tabsState.tabs.size < BROWSER_MAX_TABS,
        onCloseAll = {
            session.closeAll()
            switcherOpen = false
        },
    )

    SiteSettingsSheet(
        visible = siteOpen,
        onClose = { siteOpen = false },
        host = pageHost,
        secure = if (page.url.isNotEmpty()) page.secure else null,
        adBlockOn = prefs.adBlock,
        adsAllowed = allowedHere,
        adsBlockedCount = data.blocked,
        popupMode = popupSiteMode,
        onPopupMode = { prefsStore.setPopupSite(pageHost, it) },
        popupsBlockedCount = 0,
        onToggleAds = { prefsStore.setAdsAllowed(pageHost, !allowedHere) },
        redirectsBlocked = redirectsBlockedHere,
        onToggleRedirects = if (redirectHost.isNotEmpty()) ({ blocked -> prefsStore.setRedirectBlocked(pageHost, blocked) }) else null,
        onClear =
            if (isWebPage) {
                {
                    siteOpen = false
                    clearOpen = true
                }
            } else {
                null
            },
    )

    if (clearOpen) {
        ClearSiteDialog(
            host = pageHost,
            onClear = {
                clearOpen = false
                actions.onClearSiteData(pageHost)
            },
            onClose = { clearOpen = false },
        )
    }
}

/** The bar at rest: shield, bookmark, padlock, the address label, the tab count and the menu. */
@Composable
private fun AddressBar(
    address: String,
    privateMode: Boolean,
    saved: Boolean,
    hasUrl: Boolean,
    secure: Boolean,
    hasBlockedRedirect: Boolean,
    tabCount: Int,
    onStartEditing: () -> Unit,
    onOpenBookmark: () -> Unit,
    onOpenSite: () -> Unit,
    onOpenSwitcher: () -> Unit,
    onOpenMenu: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    Row(
        Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.xs).heightIn(min = 56.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f)
                .height(MaglevTouch.min)
                .clip(shape)
                .background(colors.surface)
                .border(1.dp, colors.border, shape)
                .padding(horizontal = MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (privateMode) {
                PixelIcon("shield", size = 16.dp, color = colors.accentText, label = HistoryCopy.privateIndicator)
            }
            if (saved) {
                IconButton("bookmark", BookmarkCopy.savedIndicator, onPress = onOpenBookmark, size = 16.dp, color = colors.accentText)
            }
            if (hasUrl || hasBlockedRedirect) {
                IconButton(
                    icon = padlockIcon(hasUrl, secure),
                    accessibilityLabel = padlockLabel(hasUrl, secure, hasBlockedRedirect),
                    onPress = onOpenSite,
                    size = 16.dp,
                    color = if (padlockWarns(hasUrl, secure)) colors.warning else colors.textMuted,
                )
                if (hasBlockedRedirect) {
                    KitText(SiteSheetCopy.redirectBlocked, type.body, colors.warning, fontSize = MaglevTypeSize.xs, maxLines = 1)
                }
            }
            Box(
                Modifier
                    .weight(1f)
                    // The label is the target: 44 dp tall, the bar's own height.
                    .height(MaglevTouch.min)
                    .clickable(role = Role.Button, onClick = onStartEditing)
                    .semantics {
                        contentDescription = AddressCopy.idleLabel(address)
                        hint = AddressCopy.idleHint
                    },
                contentAlignment = Alignment.CenterStart,
            ) {
                KitText(
                    address.ifEmpty { AddressCopy.placeholder },
                    type.mono,
                    if (address.isEmpty()) colors.textFaint else colors.text,
                    Modifier.a11yHidden(),
                    MaglevTypeSize.md,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        PressableScale(
            onPress = onOpenSwitcher,
            shape = shape,
            modifier =
                Modifier
                    .size(MaglevTouch.min)
                    .semantics { contentDescription = BrowserTabsCopy.tabButtonLabel(tabCount) },
        ) {
            Box(
                Modifier
                    .border(2.dp, colors.textMuted, RoundedCornerShape(MaglevRadius.sm))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
                contentAlignment = Alignment.Center,
            ) {
                KitText(tabCountText(tabCount), type.monoBold, colors.text, fontSize = MaglevTypeSize.xs, maxLines = 1)
            }
        }
        PressableScale(
            onPress = onOpenMenu,
            shape = shape,
            modifier =
                Modifier
                    .size(MaglevTouch.min)
                    .semantics { contentDescription = AddressCopy.more },
        ) {
            PixelIcon("more", size = 20.dp, color = colors.text)
        }
    }
}

/** The bar while editing: Back, the field with the private shield, Clear. No tab count, no menu. */
@Composable
private fun EditBar(
    draft: String,
    onDraftChange: (String) -> Unit,
    privateMode: Boolean,
    onSubmit: () -> Unit,
    onClear: () -> Unit,
    onBack: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val shape = RoundedCornerShape(MaglevRadius.md)
    Row(
        Modifier.fillMaxWidth().padding(start = MaglevSpacing.xs, end = MaglevSpacing.md).heightIn(min = 56.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton("back", AddressCopy.back, onPress = onBack, size = 24.dp, color = colors.text)
        Row(
            Modifier
                .weight(1f)
                .height(MaglevTouch.min)
                .clip(shape)
                .background(colors.surface)
                .border(1.dp, colors.borderStrong, shape)
                .padding(horizontal = MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (privateMode) {
                PixelIcon("shield", size = 16.dp, color = colors.accentText, label = HistoryCopy.privateIndicator)
            }
            TextField(
                value = draft,
                onValueChange = onDraftChange,
                modifier = Modifier.weight(1f),
                bare = true,
                mono = true,
                autoFocus = true,
                placeholder = AddressCopy.placeholder,
                accessibilityLabel = AddressCopy.fieldLabel,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { onSubmit() }),
                testID = "browser-address",
            )
            if (draft.isNotEmpty()) {
                IconButton("close", AddressCopy.clear, onPress = onClear, size = 20.dp, color = colors.textMuted)
            }
        }
    }
}

/** Find in page: the field, the count, previous/next and close; replaces the address bar. */
@Composable
private fun FindBar(
    query: String,
    onQueryChange: (String) -> Unit,
    result: FindResult?,
    onSearch: (String) -> Unit,
    onStep: (Boolean) -> Unit,
    onClose: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    val hasMatches = result != null && result.total > 0
    // What the view was last asked to find, so Enter right after typing searches instead of stepping.
    var sent by remember { mutableStateOf("") }
    LaunchedEffect(query) {
        if (query == sent) return@LaunchedEffect
        delay(FIND_DEBOUNCE_MS)
        sent = query
        onSearch(query)
    }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.xs).heightIn(min = 56.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f)
                .height(MaglevTouch.min)
                .clip(shape)
                .background(colors.surface)
                .border(1.dp, colors.borderStrong, shape)
                .padding(horizontal = MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PixelIcon("search", size = 16.dp, color = colors.textMuted)
            TextField(
                value = query,
                onValueChange = onQueryChange,
                modifier = Modifier.weight(1f),
                bare = true,
                mono = true,
                autoFocus = true,
                placeholder = FindCopy.placeholder,
                accessibilityLabel = FindCopy.placeholder,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions =
                    KeyboardActions(
                        onSearch = {
                            if (query != sent) {
                                sent = query
                                onSearch(query)
                            } else {
                                onStep(true)
                            }
                        },
                    ),
            )
            val text = findCountText(query, result)
            if (text.isNotEmpty()) {
                KitText(
                    text,
                    type.mono,
                    colors.textMuted,
                    Modifier
                        .widthIn(max = 96.dp)
                        .semantics {
                            contentDescription = findCountLabel(query, result)
                            liveRegion = LiveRegionMode.Polite
                        },
                    MaglevTypeSize.sm,
                    maxLines = 1,
                )
            }
        }
        IconButton("arrow-up", FindCopy.previous, onPress = { onStep(false) }, size = 24.dp, disabled = !hasMatches)
        IconButton("arrow-down", FindCopy.next, onPress = { onStep(true) }, size = 24.dp, disabled = !hasMatches)
        IconButton("close", FindCopy.close, onPress = onClose, size = 20.dp)
    }
}

/** The Files button over the page, bottom right. */
@Composable
private fun FilesOverlay(count: Int, onOpen: () -> Unit) {
    Box(
        Modifier.fillMaxSize().padding(MaglevSpacing.md),
        contentAlignment = Alignment.BottomEnd,
    ) {
        Button(
            label = FilesCopy.button(count),
            onPress = onOpen,
            icon = "file",
            variant = ButtonVariant.Secondary,
            accessibilityLabel = FilesCopy.buttonLabel(count),
        )
    }
}

/** "Maglev found N files on this page": once per page, six seconds, then done. */
@Composable
private fun FoundHint(count: Int, onShown: () -> Unit, onDone: () -> Unit) {
    val colors = MaglevTheme.colors
    LaunchedEffect(count) {
        onShown()
        delay(FOUND_HINT_MS)
        onDone()
    }
    Box(Modifier.fillMaxSize().padding(MaglevSpacing.md), contentAlignment = Alignment.BottomEnd) {
        Box(
            Modifier
                .padding(bottom = MaglevTouch.min + MaglevSpacing.sm)
                .widthIn(max = 320.dp)
                .clip(RoundedCornerShape(MaglevRadius.md))
                .background(colors.surface)
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                .padding(horizontal = MaglevSpacing.md, vertical = MaglevSpacing.sm)
                .clearAndSetSemantics {
                    liveRegion = LiveRegionMode.Polite
                    contentDescription = FilesCopy.hint(count)
                },
        ) {
            KitText(FilesCopy.hint(count), MaglevTheme.type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
        }
    }
}
