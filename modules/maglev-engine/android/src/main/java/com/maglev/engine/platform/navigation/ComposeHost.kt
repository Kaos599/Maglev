package com.maglev.engine.platform.navigation

import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import com.maglev.engine.ui.data.ComposeData
import com.maglev.engine.ui.navigation.ComposeNavHost
import com.maglev.engine.ui.theme.MaglevAccent
import com.maglev.engine.ui.theme.MaglevFontStyle
import com.maglev.engine.ui.theme.MaglevMode
import com.maglev.engine.ui.theme.MaglevTheme

/** One ported screen: the values its route captured, and the host it draws in. */
internal fun interface ComposeScreen {
    @Composable
    fun Content(params: Map<String, String>, navigation: ComposeNavigation)
}

/** Every Compose screen this build knows, by destination id (the ids in [DESTINATIONS]). */
internal class ComposeScreenRegistry(private val screens: Map<String, ComposeScreen>) {
    /**
     * The screen for one destination, or null when the React Native screen keeps it. A root is
     * stored in the stack without its slash ([NavigationState.ERROR_ROOT] is "engine-error")
     * while the registry names it "/engine-error", so the rooted form is the fallback.
     */
    fun forDestination(id: String): ComposeScreen? = screens[id] ?: screens["/$id"]
}

/** The theme the Compose layer draws with. The settings bridge (U0.3) fills it from the saved settings. */
internal data class ComposeThemeOptions(
    val mode: MaglevMode = MaglevMode.OLED,
    val accent: MaglevAccent = MaglevAccent.LIME,
    val fontStyle: MaglevFontStyle = MaglevFontStyle.CLEAN,
    val pureBlack: Boolean = false,
    /** Settings › Vibration: whether controls may buzz. */
    val hapticsEnabled: Boolean = true,
)

/**
 * The Compose layer inside the Kotlin navigation host.
 *
 * [navigator] owns the stack (a [NavigationState] and the expo-router actions over it); this
 * class only draws the top entry when a Compose screen owns its destination, and otherwise
 * hides itself so the view under it stays visible. One [ComposeView] lives for the activity's
 * lifetime and the state is read inside the composition, so moving between screens never tears
 * the composition down.
 *
 * Wiring from the host activity:
 * ```
 * val navigator = ComposeNavigator(rules)
 * val compose = ComposeHost(this, container, maglevComposeScreens(this), navigator)
 * compose.attach()
 * compose.render(theme)
 * navigator.openDeepLink(intent?.dataString, initial = true)
 * ```
 */
internal class ComposeHost(
    activity: ComponentActivity,
    private val container: ViewGroup,
    private val screens: ComposeScreenRegistry,
    private val navigator: ComposeNavigator,
) {
    private var theme by mutableStateOf(ComposeThemeOptions())

    private val view = ComposeView(activity).apply {
        setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
        setContent {
            MaglevTheme(
                mode = theme.mode,
                accent = theme.accent,
                fontStyle = theme.fontStyle,
                pureBlack = theme.pureBlack,
                hapticsEnabled = theme.hapticsEnabled,
            ) {
                val tabPrefs by ComposeData.tabPrefsFlow.collectAsState()
                val assistant by ComposeData.assistantOn.collectAsState()
                ComposeNavHost(navigator, screens, navigator, tabPrefs = tabPrefs, assistantEnabled = assistant)
            }
        }
    }

    init {
        // The view only takes part while the top screen is Compose's; otherwise the RN screen under it shows.
        navigator.observe { state -> view.visibility = visibility(state) }
    }

    /** True when the top screen is a Compose screen, so the host can route back and links here. */
    val isShowingCompose: Boolean get() = screens.forDestination(navigator.state.top.destination) != null

    private fun visibility(state: NavigationState): Int =
        if (screens.forDestination(state.top.destination) != null) ViewGroup.VISIBLE else ViewGroup.GONE

    /** Mounts the Compose layer over the host's container. */
    fun attach() {
        if (view.parent == null) {
            container.addView(
                view,
                ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
            )
        }
        view.visibility = visibility(navigator.state)
    }

    /** Applies the theme; call it whenever the saved settings change. */
    fun render(theme: ComposeThemeOptions = ComposeThemeOptions()) {
        this.theme = theme
    }
}
