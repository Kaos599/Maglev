package com.maglev.engine.ui.screens.settings.appearance

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.maglev.engine.appicon.AppIconManager
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.screens.settings.Caption
import com.maglev.engine.ui.screens.settings.GroupLabel
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/** 56 dp of artwork inside a 2 dp ring with a 3 dp gap (AppIconSection.tsx PREVIEW/RING/GAP). */
private const val PREVIEW_DP = 56
private const val RING_DP = 2
private const val GAP_DP = 3
private const val OUTER_DP = PREVIEW_DP + 2 * (RING_DP + GAP_DP)

/** The artwork is drawn at 3x and scaled down, so it stays sharp on every density. */
private const val PREVIEW_PX = PREVIEW_DP * 3

/**
 * Settings › Appearance › App icon: the launcher icons in a four-column grid, the chosen one
 * ringed in the accent. Port of components/settings/AppIconSection.tsx.
 *
 * The RN preview is the generated SVG artwork (assets/app-icons/previews.ts). Here the preview
 * is the launcher icon's own drawable, looked up by resource name - the same picture the home
 * screen shows, without porting the SVG layer data. A cell without a drawable shows its name.
 *
 * The choice reaches the launcher when the person leaves Maglev (AppIconManager applies it on
 * background), which the caption says.
 */
@Composable
internal fun AppIconSection() {
    val context = LocalContext.current
    var current by remember { mutableStateOf(AppIconManager.current(context)) }

    Column(Modifier.padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        GroupLabel(InterfaceCopy.appIconLabel)
        Column(
            Modifier.selectableGroup().semantics { contentDescription = InterfaceCopy.appIconLabel },
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            AppIconManager.IDS.chunked(4).forEach { row ->
                Row(Modifier.fillMaxWidth()) {
                    row.forEach { id ->
                        AppIconCell(
                            id = id,
                            selected = id == current,
                            onPress = {
                                val before = current
                                current = id
                                if (AppIconManager.request(id) != null) current = before
                            },
                            modifier = Modifier.weight(1f),
                        )
                    }
                    repeat(4 - row.size) { Box(Modifier.weight(1f)) }
                }
            }
        }
        Caption(InterfaceCopy.appIconHint)
    }
}

@Composable
private fun AppIconCell(id: String, selected: Boolean, onPress: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val name = InterfaceCopy.appIconName(id)
    PressableScale(
        onPress = { if (!selected) onPress() },
        selected = selected,
        role = Role.RadioButton,
        modifier = modifier.semantics { contentDescription = InterfaceCopy.appIconA11y(name, selected) },
    ) {
        Column(
            Modifier.fillMaxWidth().padding(vertical = MaglevSpacing.xs),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            Box(
                Modifier
                    .size(OUTER_DP.dp)
                    .border(RING_DP.dp, if (selected) colors.accent else Color.Transparent, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier
                        .size(PREVIEW_DP.dp)
                        .clip(CircleShape)
                        .border(1.dp, colors.outline, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    AppIconArtwork(id, Modifier.size(PREVIEW_DP.dp).clip(CircleShape))
                }
            }
            KitText(
                name,
                type.body,
                if (selected) colors.text else colors.textMuted,
                Modifier.a11yHidden(),
                MaglevTypeSize.xs,
                maxLines = 2,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun AppIconArtwork(id: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val artwork = remember(id) { drawableBitmap(context, id) }
    if (artwork != null) Image(bitmap = artwork, contentDescription = null, modifier = modifier)
}

/** The launcher icon's drawable, drawn once into a bitmap; null when this build has no such resource. */
private fun drawableBitmap(context: Context, id: String): ImageBitmap? =
    try {
        val res = context.resources.getIdentifier("ic_launcher_alt_" + id.replace('-', '_'), "mipmap", context.packageName)
        if (res == 0) {
            null
        } else {
            val drawable = context.getDrawable(res)
            if (drawable == null) {
                null
            } else {
                val bitmap = Bitmap.createBitmap(PREVIEW_PX, PREVIEW_PX, Bitmap.Config.ARGB_8888)
                drawable.setBounds(0, 0, PREVIEW_PX, PREVIEW_PX)
                drawable.draw(Canvas(bitmap))
                bitmap.asImageBitmap()
            }
        }
    } catch (_: Exception) {
        null
    }
