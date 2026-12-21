package com.maglev.engine.ui.navigation

import androidx.compose.runtime.staticCompositionLocalOf
import com.maglev.engine.platform.navigation.RouteContext
import com.maglev.engine.platform.navigation.Router

/**
 * The route the screen under this composition draws for: its destination, the params its path
 * carried, its pathname and segments, and the tab under it. A nested composable reads its own
 * params here, the way the React Native side called useLocalSearchParams().
 */
internal val LocalRouteContext = staticCompositionLocalOf<RouteContext> {
    error("LocalRouteContext is only available inside ComposeNavHost")
}

/** The host's navigation, for a composable that is not handed it as a parameter. */
internal val LocalRouter = staticCompositionLocalOf<Router> {
    error("LocalRouter is only available inside ComposeNavHost")
}
