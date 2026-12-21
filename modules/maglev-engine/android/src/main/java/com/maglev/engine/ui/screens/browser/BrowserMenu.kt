package com.maglev.engine.ui.screens.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.maglev.engine.ui.data.BrowserTabs
import com.maglev.engine.ui.data.hostOf
import com.maglev.engine.ui.data.titleOf
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/** One square action at the top of the page menu. */
internal data class IconAction(
    val key: String,
    val icon: String,
    val label: String,
    val onPress: () -> Unit,
    val disabled: Boolean = false,
    /** Lit in the accent colour, e.g. the bookmark of a page that is saved. */
    val active: Boolean = false,
)

/**
 * The browser's page menu (⋮): the icon row, then the rows this slice ports. Port of the Sheet in
 * app/browser.tsx; the title is shown (the kit has no hideTitle yet).
 */
@Composable
internal fun PageMenuSheet(
    visible: Boolean,
    onClose: () -> Unit,
    state: BrowserState,
    pageHost: String,
    isWebPage: Boolean,
    hasPage: Boolean,
    desktop: Boolean,
    onDesktop: (Boolean) -> Unit,
    siteSummary: String,
    allowedHere: Boolean,
    onFind: () -> Unit,
    onSiteSettings: () -> Unit,
    onBookmark: () -> Unit,
    onEditBookmark: () -> Unit,
    onReload: () -> Unit,
    onBack: () -> Unit,
    onForward: () -> Unit,
    onShare: () -> Unit,
    onBookmarks: () -> Unit,
    onHistory: () -> Unit,
    onBrowserSettings: () -> Unit,
    onCloseBrowser: () -> Unit,
    onSetVisitExempt: (Boolean) -> Unit,
    inTab: Boolean,
) {
    Sheet(
        visible = visible,
        onClose = onClose,
        title = if (hasPage) HistoryCopy.menuTitlePage else HistoryCopy.menuTitleBlank,
    ) {
        IconActionRow(
            listOf(
                IconAction("back", "back", PageMenuCopy.back, onBack, disabled = !state.canGoBack),
                IconAction(
                    "bookmark",
                    "bookmark",
                    PageMenuCopy.bookmark,
                    onPress = { if (state.bookmarked) onEditBookmark() else onBookmark() },
                    disabled = !isWebPage,
                    active = state.bookmarked,
                ),
                IconAction("reload", if (state.loading) "stop" else "retry", if (state.loading) PageMenuCopy.stop else PageMenuCopy.reload, onReload, disabled = !hasPage),
                IconAction("share", "share", PageMenuCopy.share, onShare, disabled = !isWebPage),
                IconAction("forward", "forward", PageMenuCopy.forward, onForward, disabled = !state.canGoForward),
            ),
        )
        if (hasPage) {
            ListRow(icon = "search", title = FindCopy.menuRow, onPress = onFind)
            ListRow(
                icon = "interface",
                title = PageMenuCopy.desktopSite,
                accessory = { Toggle(value = desktop, onValueChange = onDesktop, accessibilityLabel = PageMenuCopy.desktopSite) },
            )
            if (pageHost.isNotEmpty() && isWebPage && state.prefs.adBlock && !allowedHere) {
                ListRow(
                    icon = "shield",
                    title = if (state.visitExempt) PageMenuCopy.reloadWith else PageMenuCopy.reloadWithout,
                    subtitle = if (state.visitExempt) PageMenuCopy.reloadWithLine else PageMenuCopy.reloadWithoutLine,
                    onPress = { onSetVisitExempt(!state.visitExempt) },
                )
            }
            if (pageHost.isNotEmpty()) {
                ListRow(
                    icon = "lock",
                    title = PageMenuCopy.siteSettings,
                    subtitle = siteSummary,
                    onPress = onSiteSettings,
                )
            }
        }
        ListRow(icon = "bookmark", title = BookmarkCopy.menuRow, onPress = onBookmarks)
        ListRow(icon = "clock", title = HistoryCopy.menuRow, onPress = onHistory)
        ListRow(icon = "settings", title = PageMenuCopy.browserSettings, onPress = onBrowserSettings)
        // Opened on top of the tabs, the browser has no tab bar to leave by; in the Browser tab another tab does it.
        if (!inTab) ListRow(icon = "close", title = PageMenuCopy.closeBrowser, onPress = onCloseBrowser)
    }
}

/**
 * The icon row at the top of a menu: evenly spaced targets with a small label under each. Port of
 * components/ui/IconActionRow.tsx. The large-font wrap is not ported: each item keeps one share of
 * the row and its label ellipsizes at two lines.
 */
@Composable
internal fun IconActionRow(actions: List<IconAction>) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.sm).padding(bottom = MaglevSpacing.sm),
        horizontalArrangement = Arrangement.SpaceAround,
        verticalAlignment = Alignment.Top,
    ) {
        actions.forEach { action ->
            val tint =
                when {
                    action.disabled -> colors.textFaint
                    action.active -> colors.accentText
                    else -> colors.text
                }
            val labelTint =
                when {
                    action.disabled -> colors.textFaint
                    action.active -> colors.accentText
                    else -> colors.textMuted
                }
            PressableScale(
                onPress = action.onPress,
                enabled = !action.disabled,
                modifier = Modifier.weight(1f).heightIn(min = 48.dp).semantics { contentDescription = action.label },
                selected = action.active,
                role = Role.Button,
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                ) {
                    PixelIcon(action.icon, size = 24.dp, color = tint)
                    KitText(
                        action.label,
                        type.body,
                        labelTint,
                        Modifier.a11yHidden(),
                        MaglevTypeSize.xs,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
    }
}

/**
 * The per-site controls: connection, blocked redirects, ads, pop-ups and redirects, clear data.
 * Port of components/browser/SiteSettingsSheet.tsx. The pop-up choices are the RN RadioCard's
 * contract (a radio with the selected state) drawn as one row each.
 */
@Composable
internal fun SiteSettingsSheet(
    visible: Boolean,
    onClose: () -> Unit,
    host: String,
    secure: Boolean?,
    adBlockOn: Boolean,
    adsAllowed: Boolean,
    adsBlockedCount: Int,
    onToggleAds: () -> Unit,
    popupMode: PopupSiteMode,
    onPopupMode: (PopupSiteMode) -> Unit,
    popupsBlockedCount: Int,
    redirectsBlocked: Boolean,
    onToggleRedirects: ((Boolean) -> Unit)?,
    onClear: (() -> Unit)?,
    blockedRedirects: List<BlockedRedirect>,
    onOpenRedirect: (BlockedRedirect) -> Unit,
    onAllowRedirect: ((BlockedRedirect) -> Unit)?,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Sheet(visible = visible, onClose = onClose, title = SiteSheetCopy.title) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val shape = RoundedCornerShape(MaglevRadius.md)
            Box(
                Modifier
                    .size(40.dp)
                    .background(colors.surface, shape)
                    .border(1.dp, colors.border, shape),
                contentAlignment = Alignment.Center,
            ) {
                PixelIcon(
                    if (secure == null) "shield" else if (secure) "lock" else "warning",
                    size = 20.dp,
                    color = if (secure == null) colors.textMuted else if (secure) colors.accentText else colors.warning,
                )
            }
            Column(Modifier.weight(1f)) {
                KitText(host, type.mono, colors.text, fontSize = MaglevTypeSize.md, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (secure != null) {
                    KitText(
                        if (secure) SiteSheetCopy.secure else SiteSheetCopy.notSecure,
                        type.body,
                        if (secure) colors.textMuted else colors.warning,
                        fontSize = MaglevTypeSize.sm,
                    )
                }
            }
        }

        if (visible && blockedRedirects.isNotEmpty()) {
            BlockedRedirectSection(
                attempts = blockedRedirects,
                onOpen = onOpenRedirect,
                onAllow = onAllowRedirect,
            )
        }

        if (adBlockOn) {
            SectionHeading(SiteSheetCopy.adsSection)
            ListRow(
                icon = "shield",
                title = SiteSheetCopy.adsToggle,
                subtitle = if (adsAllowed) SiteSheetCopy.adsOff else if (adsBlockedCount > 0) SiteSheetCopy.blockedOnPage(adsBlockedCount) else null,
                accessory = { Toggle(value = !adsAllowed, onValueChange = { onToggleAds() }, accessibilityLabel = SiteSheetCopy.adsToggle) },
            )
        }

        SectionHeading(SiteSheetCopy.popupsSection, trailing = if (popupsBlockedCount > 0) SiteSheetCopy.blockedOnPage(popupsBlockedCount) else null)
        Column(Modifier.padding(horizontal = MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            SiteChoiceCard("bell", BrowserSettingsCopy.siteRules.useDefault, BrowserSettingsCopy.siteRules.useDefaultHint, popupMode == PopupSiteMode.ASK) { onPopupMode(PopupSiteMode.ASK) }
            SiteChoiceCard("check", SiteSheetCopy.allow, SiteSheetCopy.allowHint, popupMode == PopupSiteMode.ALLOW) { onPopupMode(PopupSiteMode.ALLOW) }
            SiteChoiceCard("close", SiteSheetCopy.block, SiteSheetCopy.blockHint, popupMode == PopupSiteMode.BLOCK) { onPopupMode(PopupSiteMode.BLOCK) }
        }

        if (onToggleRedirects != null) {
            val toggle = onToggleRedirects
            ListRow(
                title = SiteSheetCopy.redirectToggle,
                subtitle = SiteSheetCopy.redirectHint,
                accessory = { Toggle(value = redirectsBlocked, onValueChange = toggle, accessibilityLabel = SiteSheetCopy.redirectToggle) },
            )
        }

        if (onClear != null) {
            Box(Modifier.padding(horizontal = MaglevSpacing.lg).padding(vertical = MaglevSpacing.sm)) {
                Button(SiteSheetCopy.clear, onClear, variant = ButtonVariant.Danger, fullWidth = true)
            }
        }
    }
}

@Composable
private fun SectionHeading(text: String, trailing: String? = null) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg).padding(top = MaglevSpacing.md).padding(bottom = MaglevSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(text, type.heading, colors.textMuted, Modifier.weight(1f).semantics { heading() }, MaglevTypeSize.sm)
        if (trailing != null) KitText(trailing, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
    }
}

/** The blocked redirects list with the one selected attempt's ways out. Port of BlockedRedirectChoices.tsx. */
@Composable
private fun BlockedRedirectSection(
    attempts: List<BlockedRedirect>,
    onOpen: (BlockedRedirect) -> Unit,
    onAllow: ((BlockedRedirect) -> Unit)?,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var selection by remember(attempts) { mutableStateOf(attempts.singleOrNull()) }
    val selected = if (selection != null && attempts.contains(selection)) selection else attempts.singleOrNull()
    Column(Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
        KitText(SiteSheetCopy.redirectChoices, type.heading, colors.textMuted, Modifier.semantics { heading() }, MaglevTypeSize.sm)
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(MaglevRadius.md))
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md)),
        ) {
            redirectRows(attempts, SiteSheetCopy.redirectApp).forEach { row ->
                val isSelected = row.attempt == selected
                val canOpen = row.attempt.canOpenOnce
                val subtitle =
                    listOfNotNull(
                        row.detail,
                        row.source?.let { SiteSheetCopy.redirectFrom(it) },
                        if (!canOpen) SiteSheetCopy.redirectUnavailable else null,
                    ).joinToString(" · ")
                ListRow(
                    title = row.title,
                    subtitle = subtitle.ifEmpty { null },
                    onPress = if (canOpen) ({ selection = row.attempt }) else null,
                    selected = if (canOpen) isSelected else null,
                )
                if (canOpen && isSelected) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.sm),
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    ) {
                        Button(SiteSheetCopy.redirectOpenOnce, { onOpen(row.attempt) }, variant = ButtonVariant.Secondary)
                        if (onAllow != null) {
                            Button(BrowserSettingsCopy.siteRules.allowRedirect, { onAllow(row.attempt) }, variant = ButtonVariant.Ghost)
                        }
                    }
                }
            }
        }
    }
}

/** One pop-up choice: a radio card with an icon, a title, a line and the selected dot. */
@Composable
private fun SiteChoiceCard(icon: String, title: String, description: String, selected: Boolean, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    PressableScale(
        onPress = onPress,
        modifier = Modifier.fillMaxWidth(),
        shape = shape,
        selected = selected,
        role = Role.RadioButton,
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 64.dp)
                .clip(shape)
                .background(if (selected) colors.selBg else colors.bg)
                .border(1.dp, if (selected) colors.selBorder else colors.border, shape)
                .padding(MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(32.dp)
                    .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm)),
                contentAlignment = Alignment.Center,
            ) {
                PixelIcon(icon, size = 20.dp, color = colors.textMuted)
            }
            Column(Modifier.weight(1f)) {
                KitText(title, type.monoBold, colors.text, fontSize = MaglevTypeSize.md)
                KitText(description, type.body, colors.textMuted, Modifier.padding(top = MaglevSpacing.xs), MaglevTypeSize.sm)
            }
            Box(
                Modifier
                    .size(18.dp)
                    .border(2.dp, if (selected) colors.accent else colors.borderStrong),
                contentAlignment = Alignment.Center,
            ) {
                if (selected) Box(Modifier.size(8.dp).background(colors.accent))
            }
        }
    }
}

/** "Clear this site's data?": the host, the consequence and two full-width buttons. */
@Composable
internal fun ClearSiteDialog(host: String, onClear: () -> Unit, onCancel: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Dialog(onDismissRequest = onCancel) {
        Column(
            Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(colors.surface)
                .border(1.dp, colors.border, shape)
                .padding(MaglevSpacing.xl),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
        ) {
            KitText(BrowserTabsCopy.thisPage.clearSiteTitle, type.heading, colors.text, fontSize = MaglevTypeSize.xl)
            KitText(BrowserTabsCopy.thisPage.clearSiteBody(host), type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button("Cancel", onCancel, variant = ButtonVariant.Secondary, fullWidth = true, modifier = Modifier.weight(1f))
                Button(
                    BrowserTabsCopy.thisPage.clearSiteAction,
                    onClear,
                    variant = ButtonVariant.DangerFilled,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

/** The tab list: newest first, one row each, with New tab and Close all. */
@Composable
internal fun TabsSheet(
    visible: Boolean,
    onClose: () -> Unit,
    tabs: BrowserTabs?,
    activeId: String,
    onNewTab: () -> Unit,
    onSelect: (String) -> Unit,
    onCloseTab: (String) -> Unit,
    onCloseAll: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Sheet(visible = visible, onClose = onClose, title = BrowserTabsCopy.switcher.title) {
        Button(
            BrowserTabsCopy.switcher.newTab,
            onNewTab,
            variant = ButtonVariant.Secondary,
            fullWidth = true,
            modifier = Modifier.padding(horizontal = MaglevSpacing.lg),
        )
        val list = tabs?.tabs?.asReversed() ?: emptyList()
        list.forEach { tab ->
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PressableScale(
                    onPress = { onSelect(tab.id) },
                    modifier = Modifier.weight(1f).heightIn(min = MaglevTouch.min),
                    selected = tab.id == activeId,
                ) {
                    Column(Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg)) {
                        KitText(
                            titleOf(tab, BrowserTabsCopy.switcher.blankTitle),
                            type.body,
                            colors.text,
                            fontSize = MaglevTypeSize.lg,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val host = if (tab.url.isEmpty()) "" else hostOf(tab.url)
                        if (host.isNotEmpty()) {
                            KitText(host, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                IconButton(
                    icon = "close",
                    accessibilityLabel = BrowserTabsCopy.switcher.closeTabLabel(titleOf(tab, BrowserTabsCopy.switcher.blankTitle)),
                    onPress = { onCloseTab(tab.id) },
                )
            }
        }
        Box(Modifier.padding(horizontal = MaglevSpacing.lg).padding(top = MaglevSpacing.sm)) {
            Button(BrowserTabsCopy.switcher.closeAll, onCloseAll, variant = ButtonVariant.Danger, fullWidth = true)
        }
    }
}
