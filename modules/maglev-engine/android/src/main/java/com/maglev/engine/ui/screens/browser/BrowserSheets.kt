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
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.maglev.engine.ui.data.BrowserTabsState
import com.maglev.engine.ui.data.browserHost
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.IconButton
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The page menu (browser.tsx's ⋮ Sheet): five icon actions, then find, desktop, the visit
 * exemption, site settings with its live summary, and the rows that leave the browser.
 */
@Composable
internal fun BrowserMenuSheet(
    visible: Boolean,
    onClose: () -> Unit,
    input: BrowserMenuInput,
    onAction: (String) -> Unit,
    onToggleDesktop: (Boolean) -> Unit,
) {
    Sheet(visible = visible, onClose = onClose, title = browserMenuTitle(input.hasPage)) {
        IconActionRow(actions = browserMenuActions(input), onAction = onAction)
        for (row in browserMenuRows(input)) {
            val toggle = row.toggle
            if (toggle != null) {
                ListRow(
                    icon = row.icon,
                    title = row.title,
                    subtitle = row.subtitle,
                    accessory = {
                        Toggle(value = toggle, onValueChange = onToggleDesktop, accessibilityLabel = row.title)
                    },
                )
            } else {
                ListRow(
                    icon = row.icon,
                    title = row.title,
                    subtitle = row.subtitle,
                    onPress = { onAction(row.key) },
                )
            }
        }
    }
}

/** Five equal icon-over-label actions in one row; each is a 44 dp button with its own label. */
@Composable
private fun IconActionRow(actions: List<BrowserMenuRow>, onAction: (String) -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        for (row in actions) {
            PressableScale(
                onPress = { onAction(row.key) },
                enabled = row.enabled,
                shape = RoundedCornerShape(MaglevRadius.md),
                modifier =
                    Modifier
                        .weight(1f)
                        .heightIn(min = 44.dp)
                        .semantics { contentDescription = row.title },
            ) {
                Column(
                    Modifier.fillMaxWidth().padding(vertical = MaglevSpacing.sm).clearAndSetSemantics {},
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                ) {
                    PixelIcon(row.icon, size = 20.dp, color = if (row.active) colors.accentText else colors.text)
                    KitText(row.title, type.body, if (row.enabled) colors.textMuted else colors.textFaint, fontSize = MaglevTypeSize.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/**
 * Site settings (components/browser/SiteSettingsSheet.tsx): the site's address and connection,
 * ads blocked here, the pop-up choice, and the way to clear the site's data.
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
    popupMode: String,
    onPopupMode: (String) -> Unit,
    popupsBlockedCount: Int,
    onToggleAds: () -> Unit,
    onClear: (() -> Unit)?,
    redirectsBlocked: Boolean = false,
    onToggleRedirects: ((Boolean) -> Unit)? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val toggleRedirects = onToggleRedirects
    Sheet(visible = visible, onClose = onClose, title = SiteSheetCopy.title) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(40.dp)
                    .background(colors.surface, RoundedCornerShape(MaglevRadius.md))
                    .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md)),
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
        if (adBlockOn) {
            SectionLabel(SiteSheetCopy.adsSection)
            ListRow(
                icon = "shield",
                title = SiteSheetCopy.adsToggle,
                subtitle =
                    when {
                        adsAllowed -> SiteSheetCopy.adsOff
                        adsBlockedCount > 0 -> SiteSheetCopy.blockedOnPage(adsBlockedCount)
                        else -> null
                    },
                accessory = {
                    Toggle(value = !adsAllowed, onValueChange = { onToggleAds() }, accessibilityLabel = SiteSheetCopy.adsToggle)
                },
            )
        }
        Row(
            Modifier.fillMaxWidth().padding(end = MaglevSpacing.lg),
            verticalAlignment = Alignment.Bottom,
        ) {
            SectionLabel(SiteSheetCopy.popupsSection, Modifier.weight(1f))
            if (popupsBlockedCount > 0) {
                KitText(
                    SiteSheetCopy.blockedOnPage(popupsBlockedCount),
                    type.body,
                    colors.textMuted,
                    fontSize = MaglevTypeSize.sm,
                )
            }
        }
        Column(
            Modifier
                .padding(horizontal = MaglevSpacing.lg)
                .padding(bottom = MaglevSpacing.sm)
                .selectableGroup()
                .semantics { contentDescription = SiteSheetCopy.popupsSection },
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            val choices =
                listOf(
                    Triple("ask", SiteSheetCopy.useDefault, SiteSheetCopy.useDefaultHint) to "bell",
                    Triple("allow", SiteSheetCopy.allow, SiteSheetCopy.allowHint) to "check",
                    Triple("block", SiteSheetCopy.block, SiteSheetCopy.blockHint) to "close",
                )
            for ((choice, icon) in choices) {
                val (value, title, hint) = choice
                ListRow(
                    icon = icon,
                    title = title,
                    subtitle = hint,
                    selected = popupMode == value,
                    onPress = { onPopupMode(value) },
                )
            }
        }
        if (toggleRedirects != null) {
            ListRow(
                title = SiteSheetCopy.redirectToggle,
                subtitle = SiteSheetCopy.redirectHint,
                accessory = {
                    Toggle(value = redirectsBlocked, onValueChange = toggleRedirects, accessibilityLabel = SiteSheetCopy.redirectToggle)
                },
            )
        }
        if (onClear != null) {
            Box(Modifier.padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.sm)) {
                Button(SiteSheetCopy.clear, onClear, variant = ButtonVariant.Danger, fullWidth = true)
            }
        }
    }
}

/**
 * Tabs (the switcher's first slice): the open tabs newest first, the active one marked, a close
 * on each row, and New tab / Close all at the bottom. The React Native switcher is a full-screen
 * card deck with groups; this is the same list state in the shared Sheet.
 */
@Composable
internal fun TabSwitcherSheet(
    visible: Boolean,
    onClose: () -> Unit,
    state: BrowserTabsState,
    onSelect: (String) -> Unit,
    onCloseTab: (String) -> Unit,
    onNewTab: () -> Unit,
    onCloseAll: () -> Unit,
    canOpenTab: Boolean = true,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Sheet(visible = visible, onClose = onClose, title = BrowserTabsCopy.Switcher.title) {
        for (tab in state.tabs.reversed()) {
            val active = tab.id == state.activeId
            val title = tabTitle(tab)
            val shape = RoundedCornerShape(MaglevRadius.md)
            Row(
                Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PressableScale(
                    onPress = { onSelect(tab.id) },
                    shape = shape,
                    selected = active,
                    role = Role.RadioButton,
                    modifier =
                        Modifier
                            .weight(1f)
                            .heightIn(min = 56.dp)
                            .semantics { contentDescription = title },
                ) { pressed ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 56.dp)
                            .background(if (active) colors.selBg else if (pressed) colors.surfaceRaised else colors.surface, shape)
                            .border(1.dp, if (active) colors.accent else colors.border, shape)
                            .padding(horizontal = MaglevSpacing.md),
                        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f).clearAndSetSemantics {}) {
                            KitText(title, type.body, colors.text, fontSize = MaglevTypeSize.lg, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            val host = browserHost(tab.url)
                            if (host.isNotEmpty() && host != title) {
                                KitText(host, type.mono, colors.textMuted, fontSize = MaglevTypeSize.xs, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        if (tab.private) {
                            PixelIcon("shield", size = 16.dp, color = colors.accentText, label = HistoryCopy.privateIndicator)
                        }
                    }
                }
                IconButton("close", BrowserTabsCopy.Switcher.closeTabLabel(title), onPress = { onCloseTab(tab.id) }, size = 16.dp)
            }
        }
        Row(
            Modifier.padding(MaglevSpacing.lg),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            Button(
                BrowserTabsCopy.Switcher.newTab,
                onNewTab,
                icon = "plus",
                fullWidth = true,
                disabled = !canOpenTab,
                modifier = Modifier.weight(1f),
            )
            Button(
                BrowserTabsCopy.Switcher.closeAll,
                onCloseAll,
                variant = ButtonVariant.Secondary,
                fullWidth = true,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

/** A section header inside a sheet: heading role, muted, small. */
@Composable
private fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    KitText(
        text,
        MaglevTheme.type.heading,
        MaglevTheme.colors.textMuted,
        modifier.padding(horizontal = MaglevSpacing.lg).padding(top = MaglevSpacing.md).padding(bottom = MaglevSpacing.xs).semantics { heading() },
        MaglevTypeSize.sm,
    )
}

/** "Clear this site's data?": the host is signed out, so it asks first. */
@Composable
internal fun ClearSiteDialog(host: String, onClear: () -> Unit, onClose: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Dialog(onDismissRequest = onClose) {
        Column(
            Modifier
                .fillMaxWidth()
                .background(colors.surface, RoundedCornerShape(MaglevRadius.lg))
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg))
                .padding(MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            KitText(BrowserTabsCopy.ThisPage.clearSiteTitle, type.heading, colors.text, Modifier.semantics { heading() }, MaglevTypeSize.lg)
            KitText(BrowserTabsCopy.ThisPage.clearSiteBody(host), type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(
                    BrowserTabsCopy.ThisPage.clearSiteAction,
                    onClear,
                    variant = ButtonVariant.DangerFilled,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                )
                Button(
                    BrowserTabsCopy.ThisPage.cancel,
                    onClose,
                    variant = ButtonVariant.Secondary,
                    fullWidth = true,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}
