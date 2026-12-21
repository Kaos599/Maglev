package com.maglev.engine.ui.navigation

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusable
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertDoesNotExist
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.maglev.engine.platform.navigation.ComposeNavigator
import com.maglev.engine.platform.navigation.ComposeScreen
import com.maglev.engine.platform.navigation.ComposeScreenRegistry
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.platform.navigation.NavRules
import com.maglev.engine.platform.navigation.NavigationState
import com.maglev.engine.ui.theme.MaglevTheme
import org.junit.Rule
import org.junit.Test

/**
 * The rendered navigation layer on a device: the tab bar's selection, which screen the top entry
 * draws, the params each entry carries, and what Back leaves focused.
 *
 * These are instrumented tests (androidTest): they need a device or emulator and the Compose test
 * artifacts. They cannot run in an environment without either, so they are written to compile and
 * left unexecuted there; handbook/designs/ui-testing.md lists the commands that run them.
 */
class ComposeNavHostTest {
    @get:Rule
    val compose = createComposeRule()

    private val rules = NavRules(emptySet(), emptySet())

    /** A screen that says who it is, its params, a Back control and a focusable field. */
    private fun screen(tag: String): ComposeScreen = ComposeScreen { params, navigation ->
        val field = remember { FocusRequester() }
        LaunchedEffect(Unit) { field.requestFocus() }
        Column(Modifier.fillMaxSize().testTag(tag)) {
            BasicText("$tag ${params.toSortedMap()}")
            BasicText("Back", Modifier.testTag("$tag:back").clickable { navigation.back() })
            BasicText("Field", Modifier.testTag("$tag:field").focusRequester(field).focusable())
        }
    }

    private fun registry(vararg screens: Pair<String, ComposeScreen>) =
        ComposeScreenRegistry(linkedMapOf(*screens))

    private fun navigator() = ComposeNavigator(rules, NavigationState())

    private fun show(navigator: ComposeNavigator, screens: ComposeScreenRegistry) {
        compose.setContent {
            MaglevTheme {
                ComposeNavHost(navigator, screens, navigator)
            }
        }
    }

    @Test
    fun theTabBarSelectsTheVisibleTab() {
        val nav = navigator()
        show(nav, registry("/" to screen("root"), "/settings/tips" to screen("tips")))
        compose.onNodeWithText("Transfers").assertIsSelected()
        compose.onNodeWithText("Search").assertIsNotSelected()

        compose.runOnUiThread { nav.openTab("/search") }
        compose.waitForIdle()

        compose.onNodeWithText("Search").assertIsSelected()
        compose.onNodeWithText("Transfers").assertIsNotSelected()
    }

    @Test
    fun theTabBarHidesOffATabRoot() {
        val nav = navigator()
        show(nav, registry("/" to screen("root"), "/settings/tips" to screen("tips")))
        compose.onNodeWithText("Transfers").assertIsDisplayed()

        compose.runOnUiThread { nav.push(Href.Path("/settings/tips")) }
        compose.waitForIdle()

        compose.onNodeWithText("Transfers").assertDoesNotExist()
    }

    @Test
    fun theTopEntryOwnsTheScreen() {
        val nav = navigator()
        show(nav, registry("/a" to screen("a"), "/b" to screen("b")))

        compose.runOnUiThread { nav.push(Href.Path("/a")) }
        compose.waitForIdle()
        compose.onNodeWithTag("a").assertIsDisplayed()
        compose.onNodeWithTag("b").assertDoesNotExist()

        compose.runOnUiThread { nav.push(Href.Path("/b")) }
        compose.waitForIdle()
        compose.onNodeWithTag("b").assertIsDisplayed()
        compose.onNodeWithTag("a").assertDoesNotExist()
    }

    @Test
    fun eachEntryKeepsItsOwnParams() {
        val nav = navigator()
        nav.push(Href.Named("/torrent/[id]", mapOf("id" to "one")))
        nav.push(Href.Named("/torrent/[id]", mapOf("id" to "two")))
        show(nav, registry("/torrent/[id]" to screen("torrent")))

        compose.onNodeWithText("id=two", substring = true).assertIsDisplayed()
        compose.runOnUiThread { nav.back() }
        compose.waitForIdle()
        compose.onNodeWithText("id=one", substring = true).assertIsDisplayed()
    }

    @Test
    fun routeParamsAndFocusReachTheScreen() {
        val nav = navigator()
        nav.open("/settings/tips", "network")
        show(nav, registry("/settings/tips" to screen("tips")))

        compose.onNodeWithText("focus=network", substring = true).assertIsDisplayed()
    }

    @Test
    fun aMissingScreenNamesItsDestination() {
        val nav = navigator()
        nav.push(Href.Path("/not-registered"))
        show(nav, registry("/" to screen("root")))

        compose.onNodeWithText("This screen is missing: /not-registered").assertIsDisplayed()
    }

    @Test
    fun backReturnsToTheScreenAndItTakesFocus() {
        val nav = navigator()
        nav.push(Href.Path("/a"))
        nav.push(Href.Path("/b"))
        show(nav, registry("/a" to screen("a"), "/b" to screen("b")))

        compose.onNodeWithTag("b:back").assertHasClickAction().performClick()
        compose.waitForIdle()

        compose.onNodeWithTag("a").assertIsDisplayed()
        // The returning screen is a fresh composition, so its field can take focus again.
        compose.onNodeWithTag("a:field").assertIsFocused()
        compose.onNodeWithTag("b").assertDoesNotExist()
    }
}
