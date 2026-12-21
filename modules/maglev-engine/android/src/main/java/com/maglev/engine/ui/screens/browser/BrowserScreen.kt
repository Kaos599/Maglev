package com.maglev.engine.ui.screens.browser

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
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
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.browser.PopupRules
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.data.BrowserTab
import com.maglev.engine.ui.data.BrowserUiPrefs
import com.maglev.engine.ui.data.activeTab
import com.maglev.engine.ui.data.hostOf
import com.maglev.engine.ui.data.isAllowedHost
import com.maglev.engine.ui.data.isBlank
import com.maglev.engine.ui.data.redirectSiteKey
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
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
 * The browser screen, first slice: the address bar (idle and editing), find in page, the progress
 * line, the page states (refused, blocked, load error, crashed, visit exempt), the pop-up card,
 * the page menu with Site settings and the tabs list, and the no-WebView screen.
 *
 * Port of app/browser.tsx and the browser components it reads. The WebView itself is the host's:
 * [pageContent] is where the host puts its native pages, exactly as TabWebView wrapped the
 * native view in React Native. Everything else is drawn here.
 *
 * What is not in this slice (tracked in handbook/designs/ui-port.md): the start page, the tab
 * switcher with groups, the found-files tray and the download sheets, the stream, link and media
 * menus, history suggestions, the sign-in bar, the bookmark sheet, and the swipe gestures.
 */
@Composable
internal fun BrowserScreen(
    state: BrowserState,
    actions: BrowserActions,
    navigation: ComposeNavigation,
    modifier: Modifier = Modifier,
    inTab: Boolean = true,
    pageContent: (@Composable BoxScope.() -> Unit)? = null,
) {
    if (!state.webViewAvailable) {
        NoWebViewScreen(state, actions, navigation, inTab, modifier)
        return
    }
    val colors = MaglevTheme.colors
    val insets =
        if (inTab) {
            Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
        } else {
            Modifier.safeDrawingPadding()
        }

    // The screen's own state, as app/browser.tsx keeps it: everything here is transient UI.
    var editing by rememberSaveable { mutableStateOf(false) }
    var draft by rememberSaveable { mutableStateOf("") }
    var menuOpen by rememberSaveable { mutableStateOf(false) }
    var siteOpen by rememberSaveable { mutableStateOf(false) }
    var clearSiteOpen by rememberSaveable { mutableStateOf(false) }
    var tabsOpen by rememberSaveable { mutableStateOf(false) }
    var findOpen by rememberSaveable { mutableStateOf(false) }
    // The desktop switch is a session choice, like the RN screen's: it starts from the pref and is not saved.
    var desktop by remember(state.prefs.desktopMode) { mutableStateOf(state.prefs.desktopMode) }

    val tabs = state.tabs
    val tab: BrowserTab? = tabs?.let(::activeTab)
    val hasPage = tab != null && !isBlank(tab)
    val currentUrl = state.page?.url ?: state.tabUrl
    val pageOnlyUrl = state.page?.url ?: ""
    val pageTitle = state.page?.title ?: state.tabTitle
    val pageHost = if (state.page != null) hostOf(state.page.url) else hostOf(state.tabUrl)
    val isWebPage = Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(currentUrl)
    val ready = tabs != null
    val activeId = tab?.id ?: ""
    val allowedHere = state.prefs.let { prefs -> pageHost.isNotEmpty() && isAllowedHost(prefs.allowAdsHosts, pageHost) }
    val redirectHost = redirectSiteKey(pageHost)
    val redirectsBlockedHere = redirectHost.isNotEmpty() && redirectHost in state.prefs.redirectBlockHosts
    val currentRedirects =
        if (state.crashed || state.refused != null) {
            emptyList()
        } else {
            state.blockedRedirects.filter { redirectSiteKey(it.sourceUrl) in state.prefs.redirectBlockHosts }
        }
    val hasBlockedRedirect = currentRedirects.isNotEmpty()
    val popupsAllowedHere = pageHost.isNotEmpty() && PopupRules.hostListed(pageHost, state.prefs.popupAllowHosts)
    val popupsBlockedAtSite = pageHost.isNotEmpty() && PopupRules.hostListed(pageHost, state.prefs.popupBlockHosts)
    val popupMode = popupSiteMode(popupsBlockedAtSite, popupsAllowedHere)
    val effectivePopupMode = effectivePopupMode(popupMode, state.prefs.popupPolicy)
    val blockedHereTotal = state.blockedCount + state.popupsBlockedHere
    val siteSummary = siteSummary(state.prefs.adBlock, allowedHere, state.visitExempt, effectivePopupMode, blockedHereTotal)

    fun leave() {
        if (!navigation.back()) navigation.open("/")
    }

    // Android back closes the screen's own overlays first, in the RN order; anything under them is the host's.
    val ownLayer = editing || findOpen || tabsOpen || menuOpen || siteOpen || clearSiteOpen || state.prompt != null
    BackHandler(enabled = ownLayer) {
        when {
            editing -> editing = false
            findOpen -> {
                findOpen = false
            }
            tabsOpen -> tabsOpen = false
            menuOpen -> menuOpen = false
            siteOpen -> siteOpen = false
            clearSiteOpen -> clearSiteOpen = false
            state.prompt != null -> actions.onPopupDismiss()
        }
    }

    Column(modifier.fillMaxSize().background(colors.bg).then(insets)) {
        Column(Modifier.fillMaxWidth()) {
            when {
                findOpen ->
                    FindBar(
                        result = state.findResult,
                        onSearch = actions.onFind,
                        onStep = actions.onFindStep,
                        onClose = {
                            findOpen = false
                        },
                    )
                editing ->
                    EditAddressBar(
                        prefs = state.prefs,
                        draft = draft,
                        onDraft = { draft = it },
                        onBack = { editing = false },
                        onSubmit = {
                            editing = false
                            actions.onGo(draft)
                        },
                    )
                else ->
                    AddressBar(
                        state = state,
                        pageUrl = pageOnlyUrl,
                        idleUrl = currentUrl,
                        hasBlockedRedirect = hasBlockedRedirect,
                        ready = ready,
                        onEdit = {
                            draft = currentUrl
                            editing = true
                        },
                        onOpenSite = { siteOpen = true },
                        onEditBookmark = actions.onEditBookmark,
                        onOpenTabs = { tabsOpen = true },
                        onOpenMenu = { menuOpen = true },
                    )
            }
        }
        Box(Modifier.fillMaxWidth().height(3.dp)) {
            if (state.loading) {
                ProgressBar(
                    modifier = Modifier.fillMaxWidth(),
                    progress = state.progress / 100f,
                    indeterminate = state.progress <= 0,
                    resetKey = activeId,
                )
            }
        }
        if (state.relinkName != null) {
            Banner(
                tone = BannerTone.Info,
                title = RelinkCopy.waitingTitle,
                body = RelinkCopy.waitingBody(state.relinkName),
                actionLabel = "Cancel",
                onAction = actions.onRelinkCancel,
                actionBeside = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.md),
            )
        }
        Box(Modifier.weight(1f)) {
            pageContent?.invoke(this)
            if (state.refused != null) {
                RefusedBanner(state.refused, onDismiss = actions.onDismissRefused)
            }
            state.blockedPage?.let { blocked ->
                if (hasPage) {
                    BlockedPageView(
                        page = blocked,
                        onGoBack = actions.onGoBack,
                        onOpenAnyway = actions.onOpenAnyway,
                        onTryAgain = actions.onReload,
                    )
                }
            }
            state.loadError?.let { error ->
                if (hasPage && state.blockedPage == null) {
                    LoadErrorPageView(
                        error = error,
                        busy = state.loadRetrying,
                        onTryAgain = actions.onReload,
                        onGoBack = actions.onGoBack,
                    )
                }
            }
            if (state.visitExempt && hasPage && state.blockedPage == null) {
                // Above the Files button, 12 dp edge + 44 dp button + 8 dp gap, as the RN visitNote.
                Box(Modifier.align(Alignment.BottomStart).padding(start = MaglevSpacing.md, end = MaglevSpacing.md, bottom = MaglevTouch.min + MaglevSpacing.md + MaglevSpacing.sm)) {
                    Banner(
                        tone = BannerTone.Neutral,
                        title = PageMenuCopy.visitOff,
                        actionLabel = PageMenuCopy.visitOn,
                        onAction = { actions.onSetVisitExempt(false) },
                    )
                }
            }
            if (state.crashed) {
                Box(Modifier.fillMaxSize().background(colors.bg), contentAlignment = Alignment.Center) {
                    EmptyBlock(
                        icon = "warning",
                        error = true,
                        title = BrowserEmpty.browser.crashed.first,
                        body = BrowserEmpty.browser.crashed.second,
                        primary =
                            EmptyBlockAction(
                                label = PageMenuCopy.reload,
                                onPress = actions.onReload,
                            ),
                    )
                }
            }
            if (hasPage) {
                Row(
                    Modifier
                        .align(Alignment.BottomEnd)
                        .padding(MaglevSpacing.md),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Button(
                        label = "Files · ${state.foundCount}",
                        onPress = actions.onOpenFiles,
                        variant = ButtonVariant.Secondary,
                        icon = "file",
                        accessibilityLabel = "Files, ${state.foundCount} found",
                    )
                }
            }
            if (state.foundHint == FoundHintState.SHOWN && state.foundCount > 0) {
                Box(
                    Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = MaglevSpacing.md, bottom = MaglevTouch.min + MaglevSpacing.md + MaglevSpacing.sm)
                        .widthIn(max = 300.dp)
                        .clip(RoundedCornerShape(MaglevRadius.md))
                        .background(colors.surface)
                        .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                        .padding(horizontal = MaglevSpacing.md, vertical = MaglevSpacing.sm)
                        .semantics { liveRegion = LiveRegionMode.Polite },
                ) {
                    KitText(foundHintText(state.foundCount), MaglevTheme.type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                }
            }
            state.prompt?.let { prompt ->
                PopupCard(
                    prompt = prompt,
                    onAllowOnce = actions.onPopupOpen,
                    onBlock = actions.onPopupBlock,
                    onAlwaysAllow = actions.onPopupAlwaysAllow,
                    onDismiss = actions.onPopupDismiss,
                )
            }
        }
    }

    PageMenuSheet(
        visible = menuOpen,
        onClose = { menuOpen = false },
        state = state,
        pageHost = pageHost,
        isWebPage = isWebPage,
        hasPage = hasPage,
        desktop = desktop,
        onDesktop = {
            desktop = it
            actions.onSetDesktop(it)
        },
        siteSummary = siteSummary,
        allowedHere = allowedHere,
        onFind = {
            menuOpen = false
            findOpen = true
        },
        onSiteSettings = {
            menuOpen = false
            siteOpen = true
        },
        onBookmark = { menuOpen = false; actions.onBookmark() },
        onEditBookmark = { menuOpen = false; actions.onEditBookmark() },
        onReload = {
            menuOpen = false
            if (state.loading) actions.onStop() else actions.onReload()
        },
        onBack = {
            menuOpen = false
            if (state.canGoBack) actions.onGoBack() else leave()
        },
        onForward = { menuOpen = false; actions.onGoForward() },
        onShare = { menuOpen = false; actions.onShare(currentUrl, pageTitle) },
        onBookmarks = { menuOpen = false; navigation.open("/browser-bookmarks") },
        onHistory = { menuOpen = false; navigation.open("/browser-history") },
        onBrowserSettings = { menuOpen = false; navigation.open("/settings/browser") },
        onCloseBrowser = { menuOpen = false; leave() },
        onSetVisitExempt = { menuOpen = false; actions.onSetVisitExempt(it) },
        inTab = inTab,
    )

    SiteSettingsSheet(
        visible = siteOpen,
        onClose = { siteOpen = false },
        host = pageHost.ifEmpty { hostOf(currentRedirects.firstOrNull()?.sourceUrl ?: "") },
        secure = if (pageOnlyUrl.isNotEmpty()) state.page?.secure else null,
        adBlockOn = state.prefs.adBlock,
        adsAllowed = allowedHere,
        adsBlockedCount = state.blockedCount,
        onToggleAds = actions.onToggleAds,
        popupMode = popupMode,
        onPopupMode = actions.onPopupMode,
        popupsBlockedCount = state.popupsBlockedHere,
        redirectsBlocked = redirectsBlockedHere,
        onToggleRedirects = if (redirectHost.isNotEmpty()) actions.onToggleRedirects else null,
        onClear =
            if (isWebPage) {
                {
                    siteOpen = false
                    clearSiteOpen = true
                }
            } else {
                null
            },
        blockedRedirects = currentRedirects,
        onOpenRedirect = actions.onOpenRedirect,
        onAllowRedirect = if (state.prefs.privateBrowsing) null else actions.onAllowRedirect,
    )

    if (clearSiteOpen) {
        ClearSiteDialog(
            host = pageHost,
            onClear = {
                clearSiteOpen = false
                actions.onClearSite()
            },
            onCancel = { clearSiteOpen = false },
        )
    }

    TabsSheet(
        visible = tabsOpen,
        onClose = { tabsOpen = false },
        tabs = tabs,
        activeId = activeId,
        onNewTab = { tabsOpen = false; actions.onOpenTab(null) },
        onSelect = { tabsOpen = false; actions.onSelectTab(it) },
        onCloseTab = actions.onCloseTab,
        onCloseAll = { tabsOpen = false; actions.onCloseAllTabs() },
    )
}

/** The bar while a page is open: address, padlock, bookmark mark, tab count and menu. */
@Composable
private fun AddressBar(
    state: BrowserState,
    pageUrl: String,
    idleUrl: String,
    hasBlockedRedirect: Boolean,
    ready: Boolean,
    onEdit: () -> Unit,
    onOpenSite: () -> Unit,
    onEditBookmark: () -> Unit,
    onOpenTabs: () -> Unit,
    onOpenMenu: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val idle = idleAddressText(idleUrl)
    val shape = RoundedCornerShape(MaglevRadius.md)
    val tabCount = state.tabs?.tabs?.size ?: 1
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.xs),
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
            if (state.prefs.privateBrowsing) {
                PixelIcon(
                    "shield",
                    size = 16.dp,
                    color = colors.accentText,
                    modifier = Modifier.semantics { contentDescription = HistoryCopy.privateIndicator },
                )
            }
            if (pageUrl.isNotEmpty() && state.bookmarked) {
                PressableScale(
                    onPress = onEditBookmark,
                    modifier = Modifier.size(MaglevTouch.min, MaglevTouch.min),
                    shape = shape,
                ) {
                    PixelIcon(
                        "bookmark",
                        size = 16.dp,
                        color = colors.accentText,
                        modifier = Modifier.semantics { contentDescription = BookmarkCopy.savedIndicator },
                    )
                }
            }
            if (pageUrl.isNotEmpty() || hasBlockedRedirect) {
                PressableScale(
                    onPress = onOpenSite,
                    modifier =
                        Modifier
                            .height(MaglevTouch.min)
                            .widthIn(min = MaglevTouch.min)
                            .semantics {
                                contentDescription =
                                    padlockLabel(
                                        if (pageUrl.isEmpty()) null else pageUrl,
                                        state.page?.secure == true,
                                        hasBlockedRedirect,
                                    )
                            },
                    shape = shape,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                    ) {
                        PixelIcon(
                            padlockIcon(if (pageUrl.isEmpty()) null else pageUrl, state.page?.secure == true),
                            size = 16.dp,
                            color = if (padlockWarns(if (pageUrl.isEmpty()) null else pageUrl, state.page?.secure == true)) colors.warning else colors.textMuted,
                        )
                        if (hasBlockedRedirect) {
                            KitText(SiteSheetCopy.redirectBlocked, type.body, colors.warning, Modifier.a11yHidden(), MaglevTypeSize.xs, maxLines = 1)
                        }
                    }
                }
            }
            PressableScale(
                onPress = onEdit,
                modifier =
                    Modifier
                        .weight(1f)
                        .height(MaglevTouch.min)
                        // Compose 1.7 has no hint semantics; the hint follows the label in the one spoken text.
                        .semantics { contentDescription = "${addressLabel(idle)}. $addressHint" },
                shape = shape,
            ) {
                KitText(
                    text = idle.ifEmpty { "Search or type an address" },
                    style = type.mono,
                    color = if (idle.isNotEmpty()) colors.text else colors.textFaint,
                    // The pressable already speaks the address; the text must not be read twice.
                    modifier = Modifier.fillMaxWidth().a11yHidden(),
                    fontSize = MaglevTypeSize.md,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        PressableScale(
            onPress = onOpenTabs,
            enabled = ready,
            modifier =
                Modifier
                    .size(MaglevTouch.min)
                    .semantics { contentDescription = BrowserTabsCopy.tabButtonLabel(tabCount) },
            shape = shape,
        ) {
            Box(
                Modifier
                    .border(2.dp, colors.textMuted, RoundedCornerShape(MaglevRadius.sm))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                KitText(tabButtonText(tabCount), type.monoBold, colors.text, Modifier.a11yHidden(), MaglevTypeSize.xs, maxLines = 1)
            }
        }
        IconButton(icon = "more", accessibilityLabel = "More", onPress = onOpenMenu, disabled = !ready)
    }
}

/** The full-width field while the address is edited: Back, the field, Clear. */
@Composable
private fun EditAddressBar(
    prefs: BrowserUiPrefs,
    draft: String,
    onDraft: (String) -> Unit,
    onBack: () -> Unit,
    onSubmit: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    val shape = RoundedCornerShape(MaglevRadius.md)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = MaglevSpacing.xs, end = MaglevSpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(icon = "back", accessibilityLabel = AddressCopy.back, onPress = onBack, size = 24.dp)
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
            if (prefs.privateBrowsing) {
                PixelIcon(
                    "shield",
                    size = 16.dp,
                    color = colors.accentText,
                    modifier = Modifier.semantics { contentDescription = HistoryCopy.privateIndicator },
                )
            }
            TextField(
                value = draft,
                onValueChange = onDraft,
                modifier = Modifier.weight(1f).focusRequester(focus),
                bare = true,
                mono = true,
                placeholder = "Search or type an address",
                accessibilityLabel = "Address",
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
                keyboardActions = KeyboardActions(onGo = { onSubmit() }),
            )
        }
        if (draft.isNotEmpty()) {
            PressableScale(
                onPress = { onDraft(""); focus.requestFocus() },
                modifier = Modifier.size(MaglevTouch.min),
                shape = shape,
            ) {
                PixelIcon("close", size = 20.dp, color = colors.textMuted, modifier = Modifier.semantics { contentDescription = AddressCopy.clear })
            }
        }
    }
}

/** Replaces the address bar while find is open. Autofocuses; Enter searches, then steps. */
@Composable
private fun FindBar(
    result: FindResult?,
    onSearch: (String) -> Unit,
    onStep: (Boolean) -> Unit,
    onClose: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var query by rememberSaveable { mutableStateOf("") }
    var sent by remember { mutableStateOf("") }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    // Typing runs the search 150 ms after the last key; the first run has nothing to send.
    LaunchedEffect(query) {
        if (query == sent) return@LaunchedEffect
        delay(150)
        sent = query
        onSearch(query)
    }
    val hasMatches = findHasMatches(result)
    val text = findText(query, result)
    val shape = RoundedCornerShape(MaglevRadius.md)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = MaglevSpacing.xs),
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
                onValueChange = { query = it },
                modifier = Modifier.weight(1f).focusRequester(focus),
                bare = true,
                mono = true,
                placeholder = FindCopy.placeholder,
                accessibilityLabel = FindCopy.placeholder,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search, autoCorrectEnabled = false),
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
            if (text.isNotEmpty()) {
                KitText(
                    text,
                    type.mono,
                    colors.textMuted,
                    Modifier.semantics {
                        contentDescription = findLabel(query, result)
                        liveRegion = LiveRegionMode.Polite
                    },
                    MaglevTypeSize.sm,
                    maxLines = 1,
                )
            }
        }
        PressableScale(
            onPress = { if (hasMatches) onStep(false) },
            enabled = hasMatches,
            modifier = Modifier.size(MaglevTouch.min).semantics { contentDescription = FindCopy.previous },
        ) {
            PixelIcon("arrow-up", size = 24.dp, color = colors.text, modifier = Modifier.alpha(if (hasMatches) 1f else 0.4f))
        }
        PressableScale(
            onPress = { if (hasMatches) onStep(true) },
            enabled = hasMatches,
            modifier = Modifier.size(MaglevTouch.min).semantics { contentDescription = FindCopy.next },
        ) {
            PixelIcon("arrow-down", size = 24.dp, color = colors.text, modifier = Modifier.alpha(if (hasMatches) 1f else 0.4f))
        }
        IconButton(icon = "close", accessibilityLabel = FindCopy.close, onPress = onClose)
    }
}
