package com.maglev.engine.platform.navigation

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * The Compose screens registered in this build, by destination id. A destination that is not here
 * stays on the React Native side, so the port moves one screen at a time.
 */
internal fun maglevComposeScreens(context: Context): ComposeScreenRegistry =
    ComposeScreenRegistry(
        mapOf(
            // A debug destination, not in DESTINATIONS: the host pushes it in debug builds to prove the layer.
            "/compose-spike" to ComposeScreen { params, navigation -> ComposeSpikeScreen(params, navigation) },
        ),
    )

// Placeholder look until the theme bridge (U0.2) lands in the next commit: no screen keeps these literals.
@Composable
private fun ComposeSpikeScreen(params: Map<String, String>, navigation: ComposeNavigation) {
    Column(Modifier.fillMaxSize().background(Color(0xFF05070A)).padding(16.dp)) {
        BasicText("Compose host is live", style = TextStyle(color = Color(0xFFF3F4F6), fontSize = 22.sp))
        BasicText(
            text = if (params.isEmpty()) "No route params" else params.entries.joinToString { "${it.key}=${it.value}" },
            style = TextStyle(color = Color(0xFF9CA3AF), fontSize = 13.sp),
        )
        Box(
            Modifier
                .padding(top = 16.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(Color(0xFF0D1117))
                .clickable(role = Role.Button) { navigation.back() }
                .padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            BasicText("Back", style = TextStyle(color = Color(0xFFCCFF00), fontSize = 14.sp))
        }
    }
}
