package com.maglev.engine.platform.navigation

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.ComposeData
import com.maglev.engine.ui.data.TabId
import com.maglev.engine.ui.screens.search.SearchActions
import com.maglev.engine.ui.screens.search.SearchScreen
import com.maglev.engine.ui.screens.search.SearchSession
import com.maglev.engine.ui.screens.settings.appearance.InterfaceScreen
import com.maglev.engine.ui.screens.settings.hub.SettingsHubScreen
import com.maglev.engine.ui.screens.tips.TipsPositionStore
import com.maglev.engine.ui.screens.tips.TipsScreen
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The Compose screens registered in this build, by destination id. A destination that is not here
 * stays on the React Native side, so the port moves one screen at a time.
 */
internal fun maglevComposeScreens(context: Context): ComposeScreenRegistry {
    val screens =
        mutableMapOf<String, ComposeScreen>(
            // A debug destination, not in DESTINATIONS: the host pushes it in debug builds to prove the layer.
            "/compose-spike" to ComposeScreen { params, navigation -> ComposeSpikeScreen(params, navigation) },
            // Settings › Tips, the pilot screen (US54).
            "/settings/tips" to ComposeScreen { params, navigation ->
                TipsScreen(params, navigation, TipsPositionStore(context))
            },
            // The Settings hub (US06). Every row opens its page; a search result carries the focus id.
            "/settings" to ComposeScreen { _, navigation ->
                val hub = ComposeData.hub
                if (hub != null) {
                    val assistant by ComposeData.assistantOn.collectAsState()
                    SettingsHubScreen(navigation, hub, ComposeData.engineStatus, assistantOn = assistant)
                }
            },
            // Settings › Appearance (US39). The stores are the host's one each; a screen never opens its own.
            "/settings/interface" to ComposeScreen { _, navigation ->
                val settings = ComposeData.settings
                val nameLines = ComposeData.nameLines
                val tabPrefs = ComposeData.tabPrefs
                if (settings != null && nameLines != null && tabPrefs != null) {
                    InterfaceScreen(navigation, settings, nameLines, tabPrefs)
                }
            },
        )
    // Search (US05). Drawn only once the host can run the one search stack: a box that cannot
    // search is not shown, and the React Native tab keeps the route until then.
    val searchPrefs = ComposeData.search
    val searchRunner = ComposeData.searchRunner
    if (searchPrefs != null && searchRunner != null) {
        // Non-null locals: a smart cast does not cross into the screen lambda below.
        val store = searchPrefs
        val runner = searchRunner
        screens["/search"] = ComposeScreen { _, navigation ->
            val session = remember(runner) { SearchSession(runner) }
            val transfers by ComposeData.transfers.state.collectAsState()
            val tabPrefs by ComposeData.tabPrefsFlow.collectAsState()
            val browserTabShown = tabPrefs?.hidden?.contains(TabId.BROWSE) != true
            SearchScreen(
                prefs = store,
                session = session,
                addedHashes = remember(transfers.torrents) { transfers.torrents.map { it.id.lowercase() }.toSet() },
                actions =
                    SearchActions(
                        onOpenProviders = { navigation.open("/settings/search-providers") },
                        onOpenBrowser = if (browserTabShown) null else ({ navigation.push(Href.Path("/browser")) }),
                        onOpenUrl = { url -> navigation.push(Href.Named("/browser", mapOf("url" to url))) },
                        onAdd = { r ->
                            val magnet = r.magnet
                            val direct = r.directUrl
                            if (magnet.isNotEmpty()) {
                                navigation.push(Href.Named("/add-torrent", mapOf("source" to magnet)))
                            } else if (direct != null) {
                                navigation.push(Href.Named("/add-download", mapOf("source" to direct)))
                            }
                        },
                    ),
            )
        }
    }
    return ComposeScreenRegistry(screens)
}

/** Debug page: the theme's roles, its spacing scale and its type slots, so the bridge is visible. */
@Composable
private fun ComposeSpikeScreen(params: Map<String, String>, navigation: ComposeNavigation) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier.fillMaxSize().background(colors.bg).padding(MaglevSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        BasicText(
            "Compose host is live",
            style = type.heading.merge(TextStyle(color = colors.text, fontSize = MaglevTypeSize.xxl)),
        )
        BasicText(
            if (params.isEmpty()) "No route params" else params.entries.joinToString { "${it.key}=${it.value}" },
            style = type.mono.merge(TextStyle(color = colors.textMuted, fontSize = MaglevTypeSize.md)),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
            listOf(
                colors.bg, colors.surface, colors.border, colors.borderStrong, colors.accent,
                colors.accentText, colors.download, colors.danger, colors.success,
            ).forEach { swatch ->
                Box(
                    Modifier
                        .size(24.dp)
                        .clip(RoundedCornerShape(MaglevRadius.sm))
                        .background(swatch)
                        .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm)),
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
            listOf(MaglevSpacing.xs, MaglevSpacing.sm, MaglevSpacing.md, MaglevSpacing.lg).forEach { gap ->
                Box(Modifier.size(gap, 8.dp).background(colors.accent))
            }
        }
        Box(
            Modifier
                .padding(top = MaglevSpacing.lg)
                .clip(RoundedCornerShape(MaglevRadius.md))
                .background(colors.surface)
                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                .clickable(role = Role.Button) { navigation.back() }
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.md),
        ) {
            BasicText(
                "Back",
                style = type.bodyStrong.merge(TextStyle(color = colors.accentText, fontSize = MaglevTypeSize.base)),
            )
        }
    }
}
