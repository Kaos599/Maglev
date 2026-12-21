package com.maglev.engine.ui.navigation

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.ComposeNavigator
import com.maglev.engine.platform.navigation.ComposeScreenRegistry
import com.maglev.engine.platform.navigation.RouteContext
import com.maglev.engine.platform.navigation.TabPrefs
import com.maglev.engine.ui.data.TabId
import com.maglev.engine.ui.data.TabPrefs as SavedTabPrefs
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme

/**
 * Draws the top of [navigator]'s stack when a Compose screen owns it, the tab bar on a tab root,
 * and hands every screen its [RouteContext] and [ComposeNavigation]. Android's back is consumed
 * only when the navigator can handle it; otherwise it falls through to the system.
 *
 * The screen is keyed by its entry's identity (the model's key), so setParams keeps the same
 * composition with new params, a replace renews it, and a second instance of the same
 * destination starts with fresh `remember` state instead of inheriting the first one's. Each
 * mounted screen keeps the slot it mounted for, so its route is its own entry even while the
 * top moves on.
 *
 * [savedTabPrefs] is the one saved store (order, hidden tabs); without it the registry order is
 * drawn, as before. [assistantEnabled] is the gate on the Assistant tab.
 */
@Composable
internal fun ComposeNavHost(
    navigator: ComposeNavigator,
    screens: ComposeScreenRegistry,
    navigation: ComposeNavigation,
    modifier: Modifier = Modifier,
    savedTabPrefs: SavedTabPrefs? = null,
    assistantEnabled: Boolean = false,
) {
    var state by remember(navigator) { mutableStateOf(navigator.state) }
    DisposableEffect(navigator) {
        val stop = navigator.observe { state = it }
        onDispose(stop)
    }
    val route = RouteContext.of(state)
    val screen = screens.forDestination(route.destination)
    val tabPrefs = savedTabPrefs?.toPlatformPrefs() ?: TabPrefs()
    val tabs = navigator.tabs(prefs = tabPrefs, assistantEnabled = assistantEnabled)
    val currentTab = route.destination
    // The bar draws on any tab root, including one the prefs hide (opened on purpose): no tab is selected then.
    val onTabRoot = currentTab == route.tab

    BackHandler(enabled = screens.owns(route.destination) && navigator.canHandleBack()) { navigator.handleBack() }

    CompositionLocalProvider(
        LocalRouteContext provides route,
        LocalRouter provides navigation,
    ) {
        Column(modifier.fillMaxSize()) {
            Box(Modifier.weight(1f)) {
                if (screen != null) {
                    val screenKey = state.top.key.takeIf { it != 0L }
                        ?: "${state.stack.size}:${route.destination}:${route.pathname}"
                    key(screenKey) {
                        // The slot is fixed at mount: setParams stays live, a replace does not.
                        val slot = remember { state.mountSlot() }
                        val own = RouteContext.of(state, slot)
                        CompositionLocalProvider(LocalRouteContext provides own) {
                            screen.Content(own.params, navigation)
                        }
                    }
                } else {
                    MissingScreen(route)
                }
            }
            if (onTabRoot) {
                MaglevTabBar(
                    tabs = tabs,
                    current = currentTab,
                    titles = tabPrefs.titles,
                    onSelect = { navigator.openTab(it) },
                )
            }
        }
    }
}

/** The bar's view of the saved prefs: registry ids in the saved order and the hidden set. */
private fun SavedTabPrefs.toPlatformPrefs(): TabPrefs = TabPrefs(
    order = order.map { it.registryId() },
    hidden = hidden.map { it.registryId() }.toSet(),
)

/** The registry id of a tab: "/" is Transfers, the rest are their wire name under a slash. */
private fun TabId.registryId(): String = if (this == TabId.INDEX) "/" else "/$wire"

/** The React Native facade's fallback when a destination has no screen: say which one. */
@Composable
private fun MissingScreen(route: RouteContext) {
    Box(Modifier.fillMaxSize().padding(MaglevSpacing.lg), contentAlignment = Alignment.Center) {
        KitText(
            text = "This screen is missing: ${route.destination}",
            style = MaglevTheme.type.body,
            color = MaglevTheme.colors.textMuted,
        )
    }
}
