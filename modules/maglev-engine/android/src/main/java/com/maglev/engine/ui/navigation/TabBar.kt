package com.maglev.engine.ui.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.Destination
import com.maglev.engine.platform.navigation.tabIcon
import com.maglev.engine.platform.navigation.tabLabel
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The tab bar, one tab per destination in [tabs]. The selected tab is the current route, each
 * tab is at least 44 dp, and the bar pads the system navigation inset so it is never under it.
 * [tabs] is already in saved order with hidden tabs dropped (TabPrefs), and [titles] is the
 * saved title overrides; a tab without one keeps the layout's title.
 */
@Composable
internal fun MaglevTabBar(
    tabs: List<Destination>,
    current: String,
    onSelect: (String) -> Unit,
    titles: Map<String, String> = emptyMap(),
    modifier: Modifier = Modifier,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(modifier.fillMaxWidth().background(colors.bg)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        Row(Modifier.fillMaxWidth().navigationBarsPadding().heightIn(min = 56.dp)) {
            for (tab in tabs) {
                val selected = tab.id == current
                val interaction = remember { MutableInteractionSource() }
                Column(
                    Modifier
                        .weight(1f)
                        .heightIn(min = MaglevTouch.min)
                        .selectable(
                            selected = selected,
                            interactionSource = interaction,
                            indication = null,
                            role = Role.Tab,
                        ) { onSelect(tab.id) }
                        .padding(vertical = MaglevSpacing.xs),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    PixelIcon(tabIcon(tab.id), size = 20.dp, color = if (selected) colors.accentText else colors.textMuted)
                    KitText(
                        text = tabLabel(tab.id, titles),
                        style = type.mono,
                        color = if (selected) colors.accentText else colors.textMuted,
                        fontSize = MaglevTypeSize.xs,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}
