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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.ComposeNavigator
import com.maglev.engine.platform.navigation.ComposeScreenRegistry
import com.maglev.engine.platform.navigation.Destination
import com.maglev.engine.platform.navigation.RouteContext
import com.maglev.engine.platform.navigation.tabIdFor
import com.maglev.engine.ui.data.TabId
import com.maglev.engine.ui.data.TabPrefs
import com.maglev.engine.ui.data.orderedTabs
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme

/**
 * Draws the top of [navigator]'s stack when a Compose screen owns it, the tab bar on a tab root,
 * and hands every screen its [RouteContext] and [ComposeNavigation]. Android's back is consumed
 * only when the navigator can handle it; otherwise it falls through to the system.
 *
 * [tabPrefs] (the one saved store) decides the bar's order and which tabs show; without it the
 * registry order is drawn, as before. [assistantEnabled] is the gate on the Assistant tab.
 */
@Composable
internal fun ComposeNavHost(
    navigator: ComposeNavigator,
    screens: ComposeScreenRegistry,
    navigation: ComposeNavigation,
    modifier: Modifier = Modifier,
    tabPrefs: TabPrefs? = null,
    assistantEnabled: Boolean = false,
) {
    var state by remember(navigator) { mutableStateOf(navigator.state) }
    DisposableEffect(navigator) {
        val stop = navigator.observe { state = it }
        onDispose(stop)
    }
    val route = RouteContext.of(state)
    val screen = screens.forDestination(route.destination)
    val allTabs = navigator.tabs()
    val tabs = if (tabPrefs == null) allTabs else orderedTabs(allTabs, ::tabOf, tabPrefs, assistantEnabled)
    val currentTab = tabIdFor(route.destination)
    val onTabRoot = currentTab == tabIdFor(route.tab) && tabs.any { it.id == currentTab }

    BackHandler(enabled = screen != null && navigator.canHandleBack()) { navigator.handleBack() }

    CompositionLocalProvider(
        LocalRouteContext provides route,
        LocalRouter provides navigation,
    ) {
        Column(modifier.fillMaxSize()) {
            Box(Modifier.weight(1f)) {
                if (screen != null) {
                    screen.Content(route.params, navigation)
                } else {
                    MissingScreen(route)
                }
            }
            if (onTabRoot) {
                MaglevTabBar(tabs = tabs, current = currentTab, onSelect = { navigator.openTab(it) })
            }
        }
    }
}

/** The saved tab id a destination is: "/" is Transfers, the rest drop their slash. */
private fun tabOf(destination: Destination): TabId? =
    if (tabIdFor(destination.id) == "/") TabId.INDEX else TabId.fromWire(tabIdFor(destination.id).trimStart('/'))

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
