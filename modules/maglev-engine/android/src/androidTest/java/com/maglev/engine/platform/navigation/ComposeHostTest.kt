package com.maglev.engine.platform.navigation

import android.view.View
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The Compose host inside the Kotlin navigation host, on a device: it shows its [ComposeView]
 * only while the top entry is a registered Compose screen, and it keeps the one view while
 * moving between screens.
 *
 * These are instrumented tests (androidTest): they need a device or emulator. They cannot run
 * in an environment without either, so they are written to compile and left unexecuted there;
 * handbook/designs/ui-testing.md lists the commands that run them.
 */
@RunWith(AndroidJUnit4::class)
class ComposeHostTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val rules = NavRules(emptySet(), emptySet())
    private val navigator = ComposeNavigator(rules, NavigationState())
    private val screens = ComposeScreenRegistry(mapOf("/settings/tips" to ComposeScreen { _, _ -> }))

    private lateinit var container: FrameLayout
    private lateinit var host: ComposeHost

    private fun setUpHost() {
        compose.runOnUiThread {
            container = FrameLayout(compose.activity)
            compose.activity.setContentView(container)
            host = ComposeHost(compose.activity, container, screens, navigator)
            host.attach()
        }
    }

    /** Reads the ComposeView's visibility on the main thread. */
    private fun visibility(): Int {
        var value = -1
        compose.runOnUiThread { value = container.getChildAt(0).visibility }
        return value
    }

    private fun navigate(action: () -> Unit) {
        // The observer updates the view's visibility inside the action, so no Compose idle wait is needed.
        compose.runOnUiThread(action)
    }

    @Test
    fun theHostShowsOnlyWhenTheTopScreenIsCompose() {
        setUpHost()
        assertEquals(View.GONE, visibility())
        assertTrue(!host.isShowingCompose)

        navigate { navigator.push(Href.Path("/settings/tips")) }
        assertEquals(View.VISIBLE, visibility())
        assertTrue(host.isShowingCompose)

        // A registered destination with no Compose screen: the React Native host under it shows.
        navigate { navigator.push(Href.Path("/onboarding")) }
        assertEquals(View.GONE, visibility())
        assertTrue(!host.isShowingCompose)

        navigate { navigator.back() }
        assertEquals(View.VISIBLE, visibility())
        assertTrue(host.isShowingCompose)
    }

    @Test
    fun oneComposeViewSurvivesEveryMove() {
        setUpHost()
        val first = container.getChildAt(0)

        navigate { navigator.push(Href.Path("/settings/tips")) }
        navigate { navigator.back() }
        navigate { navigator.push(Href.Path("/settings/tips")) }

        assertSame(first, container.getChildAt(0))
        assertEquals(1, container.childCount)
    }
}
