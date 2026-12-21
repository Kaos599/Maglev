package com.maglev.engine.ui.screens.browser

import androidx.compose.runtime.Immutable
import com.maglev.engine.ui.data.BrowserTabs
import com.maglev.engine.ui.data.BrowserUiPrefs

/**
 * What the Compose browser slice draws and what it asks the host to do.
 *
 * The host owns every fact here: the tab session, the page the native view reports, the saved
 * prefs, the pop-up prompts and the blocked redirects. The screen keeps only what is transient
 * UI (the address being edited, which sheet is open, the find query) and never a second copy of
 * a host fact. That is the same split as app/browser.tsx: `tabData`, `tabStore` and the browser
 * prefs are shared stores, while `editing`, `menuOpen` and `findOpen` are its own state.
 */

/** The active tab's last reported page. */
@Immutable
internal data class BrowserPage(
    val url: String = "",
    val title: String = "",
    val secure: Boolean = false,
    val userAgent: String = "",
)

/** A page the lists blocked as a whole, or the first engine never coming. */
@Immutable
internal data class BrowserBlockedPage(
    val url: String,
    /** `list` or `couldntStart`. */
    val reason: String,
    val list: String? = null,
    /** The list's display name, when the filter catalog can name it. */
    val listName: String? = null,
)

/** A page that never loaded. */
@Immutable
internal data class BrowserLoadError(val url: String, val kind: String)

/** Whether Maglev can restart now: a WebView part broke while none was on. `NONE` needs no restart. */
internal enum class WebViewRestartState { NONE, READY, BUSY }

/** Everything the browser shows that the host owns. */
@Immutable
internal data class BrowserState(
    val prefs: BrowserUiPrefs = BrowserUiPrefs(),
    /** The tab session, or null until it is ready (the bar is disabled meanwhile). */
    val tabs: BrowserTabs? = null,
    val page: BrowserPage? = null,
    /** The active tab's address while the page has not reported one. */
    val tabUrl: String = "",
    val tabTitle: String = "",
    val canGoBack: Boolean = false,
    val canGoForward: Boolean = false,
    val loading: Boolean = false,
    /** 0..100. */
    val progress: Int = 0,
    /** "Reload without blocking" is on for this visit. */
    val visitExempt: Boolean = false,
    val crashed: Boolean = false,
    /** `ssl` or `local`, from the view's refusal. */
    val refused: String? = null,
    val blockedPage: BrowserBlockedPage? = null,
    val loadError: BrowserLoadError? = null,
    val loadRetrying: Boolean = false,
    val blockedCount: Int = 0,
    val blockedRedirects: List<BlockedRedirect> = emptyList(),
    val popupsBlockedHere: Int = 0,
    /** The active tab's waiting pop-up requests, if any. */
    val prompt: TabPrompt? = null,
    val findResult: FindResult? = null,
    val foundCount: Int = 0,
    val foundHint: FoundHintState = FoundHintState.IDLE,
    /** The phone has a working WebView. Without one the browser shows its own screen instead. */
    val webViewAvailable: Boolean = true,
    val restartState: WebViewRestartState = WebViewRestartState.NONE,
    val restartFailed: Boolean = false,
    /** A download is waiting for a new link from this page: its name, for the banner. */
    val relinkName: String? = null,
    /** Whether the page's address is saved as a bookmark. */
    val bookmarked: Boolean = false,
)

/**
 * Everything the screen asks the host to do. Every control in the slice ends in one of these:
 * the host runs the native view, the tab session, the prefs store or the notice host.
 */
@Immutable
internal data class BrowserActions(
    val onGo: (String) -> Unit = {},
    val onGoBack: () -> Unit = {},
    val onGoForward: () -> Unit = {},
    val onReload: () -> Unit = {},
    val onStop: () -> Unit = {},
    /** Opens the blocked address once, from the blocked page. */
    val onOpenAnyway: () -> Unit = {},
    /** Puts the refused banner away (the page said why it was stopped). */
    val onDismissRefused: () -> Unit = {},
    val onBookmark: () -> Unit = {},
    val onEditBookmark: () -> Unit = {},
    val onShare: (url: String, title: String) -> Unit = { _, _ -> },
    val onSetDesktop: (Boolean) -> Unit = {},
    val onSetVisitExempt: (Boolean) -> Unit = {},
    val onToggleAds: () -> Unit = {},
    val onPopupMode: (PopupSiteMode) -> Unit = {},
    val onToggleRedirects: (Boolean) -> Unit = {},
    val onClearSite: () -> Unit = {},
    val onFind: (String) -> Unit = {},
    val onFindStep: (Boolean) -> Unit = {},
    val onOpenFiles: () -> Unit = {},
    val onOpenTab: (String?) -> Unit = {},
    val onSelectTab: (String) -> Unit = {},
    val onCloseTab: (String) -> Unit = {},
    val onCloseAllTabs: () -> Unit = {},
    val onOpenRedirect: (BlockedRedirect) -> Unit = {},
    val onAllowRedirect: ((BlockedRedirect) -> Unit)? = null,
    val onPopupOpen: () -> Unit = {},
    val onPopupBlock: () -> Unit = {},
    val onPopupAlwaysAllow: () -> Unit = {},
    val onPopupDismiss: () -> Unit = {},
    val onRelinkCancel: () -> Unit = {},
    val onOpenWebViewSettings: () -> Unit = {},
    val onRestart: () -> Unit = {},
)
