package com.maglev.engine.platform.navigation

import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import com.maglev.engine.ui.theme.MaglevAccent
import com.maglev.engine.ui.theme.MaglevFontStyle
import com.maglev.engine.ui.theme.MaglevMode
import com.maglev.engine.ui.theme.MaglevTheme

/** What a Compose screen may ask of the navigation host it sits in. */
internal interface ComposeNavigation {
    /** Pops this screen, like the header's back button. */
    fun back()

    /** Opens [route], highlighting the setting [focus] when that screen has one. */
    fun open(route: String, focus: String? = null)
}

/** One ported screen: the values its route captured, and the host it draws in. */
internal fun interface ComposeScreen {
    @Composable
    fun Content(params: Map<String, String>, navigation: ComposeNavigation)
}

/** Every Compose screen this build knows, by destination id (the ids in [DESTINATIONS]). */
internal class ComposeScreenRegistry(private val screens: Map<String, ComposeScreen>) {
    fun forDestination(id: String): ComposeScreen? = screens[id]
}

/** The theme the Compose layer draws with. The settings bridge (U0.3) fills it from the saved settings. */
internal data class ComposeThemeOptions(
    val mode: MaglevMode = MaglevMode.OLED,
    val accent: MaglevAccent = MaglevAccent.LIME,
    val fontStyle: MaglevFontStyle = MaglevFontStyle.CLEAN,
    val pureBlack: Boolean = false,
)

/**
 * The Compose layer inside the Kotlin navigation host.
 *
 * The host owns the stack ([NavigationState]); this class only draws the top entry when a Compose
 * screen owns its destination, and otherwise hides itself so the view under it stays visible.
 * One [ComposeView] lives for the activity's lifetime and the state is read inside the
 * composition, so moving between screens never tears the composition down.
 *
 * Wiring from the host activity:
 * ```
 * val compose = ComposeHost(this, container, maglevComposeScreens(this))
 * compose.attach()
 * compose.render(state, onBack = { state = state.back() ?: state }, onOpen = { route, focus -> ... })
 * ```
 */
internal class ComposeHost(
    activity: ComponentActivity,
    private val container: ViewGroup,
    private val screens: ComposeScreenRegistry,
) {
    private var state by mutableStateOf(NavigationState())
    private var theme by mutableStateOf(ComposeThemeOptions())
    private var onBack: () -> Unit = {}
    private var onOpen: (route: String, focus: String?) -> Unit = { _, _ -> }

    private val navigation = object : ComposeNavigation {
        override fun back() = onBack()

        override fun open(route: String, focus: String?) = onOpen(route, focus)
    }

    private val view = ComposeView(activity).apply {
        setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
        setContent {
            MaglevTheme(
                mode = theme.mode,
                accent = theme.accent,
                fontStyle = theme.fontStyle,
                pureBlack = theme.pureBlack,
            ) {
                val screen = screens.forDestination(state.top.destination)
                if (screen != null) screen.Content(state.top.params, navigation)
            }
        }
    }

    /** Mounts the Compose layer over the host's container. */
    fun attach() {
        if (view.parent == null) {
            container.addView(
                view,
                ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
            )
        }
        view.visibility = ViewGroup.GONE
    }

    /**
     * Draws [state]'s top screen, or hides the Compose layer when that destination is still React Native.
     * Call it whenever the host's stack changes.
     */
    fun render(
        state: NavigationState,
        onBack: () -> Unit,
        onOpen: (route: String, focus: String?) -> Unit,
        theme: ComposeThemeOptions = ComposeThemeOptions(),
    ) {
        this.state = state
        this.theme = theme
        this.onBack = onBack
        this.onOpen = onOpen
        view.visibility = if (screens.forDestination(state.top.destination) != null) ViewGroup.VISIBLE else ViewGroup.GONE
    }
}
