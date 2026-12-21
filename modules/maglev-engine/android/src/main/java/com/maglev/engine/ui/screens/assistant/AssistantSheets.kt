package com.maglev.engine.ui.screens.assistant

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The two sheets the Assistant screen opens by itself: what the Assistant can do, and one
 * glossary term. Ports of components/assistant/CapabilitiesSheet.tsx and JargonSheet.tsx.
 */

/** What the Assistant can and can't do, in plain words, with the technical details folded away. */
@Composable
internal fun CapabilitiesSheet(
    visible: Boolean,
    onClose: () -> Unit,
    modelName: String?,
    providerName: String,
) {
    if (!visible) return
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var techOpen by remember { mutableStateOf(false) }
    val facts = remember(modelName, providerName) { capabilitiesFacts(modelName, providerName) }
    Sheet(
        visible = true,
        onClose = onClose,
        title = AssistantCopy.CAPABILITIES_TITLE,
        actions = {
            Button(AssistantCopy.GOT_IT, onPress = onClose, modifier = Modifier.fillMaxWidth())
        },
    ) {
        Column(
            Modifier.padding(bottom = MaglevSpacing.md),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            KitText(AssistantCopy.CAN_DO_LABEL, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.base)
            AssistantCopy.CAN_DO.forEach { CopyRow(icon = "check", tint = colors.accentText, copy = it) }
            KitText(
                AssistantCopy.CANT_DO_LABEL,
                type.bodyStrong,
                colors.text,
                Modifier.padding(top = MaglevSpacing.sm),
                MaglevTypeSize.base,
            )
            AssistantCopy.CANT_DO.forEach { CopyRow(icon = "close", tint = colors.textMuted, copy = it) }
            Box(Modifier.padding(top = MaglevSpacing.sm)) {
                CopyRow(icon = "warning", tint = colors.warning, copy = AssistantCopy.CAPABILITIES_NOTE)
            }
            Collapsible(
                open = techOpen,
                onToggle = { techOpen = !techOpen },
                accessibilityLabel =
                    if (techOpen) AssistantCopy.HIDE_TECHNICAL_DETAILS else AssistantCopy.SHOW_TECHNICAL_DETAILS,
                header = {
                    KitText(AssistantCopy.TECHNICAL_DETAILS, type.bodyStrong, colors.textMuted, fontSize = MaglevTypeSize.base)
                },
            ) {
                Column(
                    Modifier.padding(bottom = MaglevSpacing.sm),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    facts.forEach { fact ->
                        KitText(fact, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                    }
                }
            }
        }
    }
}

/** One icon and its sentence, in the sheet's rows. */
@Composable
private fun CopyRow(icon: String, tint: Color, copy: String) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
        Box(Modifier.size(20.dp), contentAlignment = Alignment.TopCenter) {
            PixelIcon(icon, size = 16.dp, color = tint)
        }
        KitText(copy, type.body.copy(lineHeight = 20.sp), colors.text, Modifier.weight(1f), MaglevTypeSize.base)
    }
}

/** Bottom sheet for one glossary term: the term, other names, plain sentences, the phone advice. */
@Composable
internal fun JargonSheet(termKey: String?, onClose: () -> Unit) {
    val entry = explain(termKey) ?: return
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Sheet(
        visible = true,
        onClose = onClose,
        title = entry.label,
        subtitle = entry.aka.takeIf { it.isNotEmpty() }?.let { AssistantCopy.alsoCalled(it) },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
            KitText(entry.plain, type.body.copy(lineHeight = 20.sp), colors.text, fontSize = MaglevTypeSize.base)
            entry.tradeoff?.let {
                KitText(it, type.body.copy(lineHeight = 20.sp), colors.text, fontSize = MaglevTypeSize.base)
            }
            entry.phoneNote?.let { note ->
                Row {
                    KitText(AssistantCopy.ON_YOUR_PHONE, type.bodyStrong, colors.accentText, fontSize = MaglevTypeSize.base)
                    KitText(note, type.body.copy(lineHeight = 20.sp), colors.text, fontSize = MaglevTypeSize.base)
                }
            }
            Button(AssistantCopy.CLOSE, onPress = onClose, variant = ButtonVariant.Secondary, fullWidth = true)
        }
    }
}
