package com.maglev.engine.ui.screens.add.links

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The Options sheet of Add Links (add-links.tsx `Sheet`): where the batch saves, the quality for
 * the video pages in it, whether it starts now or paused, the network note, and Done.
 *
 * The Save-to card is the batch's part only: Default, By type, a type folder and the first saved
 * folders. More (new folder, the phone's folder picker) and the writability probe wait for the
 * Save-to host work; see handbook/designs/ui-port.md.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun AddLinksOptions(
    visible: Boolean,
    onClose: () -> Unit,
    saveDestination: String,
    saveNote: String?,
    choice: SaveChoice,
    onChoice: (SaveChoice) -> Unit,
    offerDefault: Boolean,
    sortEnabled: Boolean,
    sortFolders: Map<String, String>,
    savedFolders: List<String>,
    hasVideo: Boolean,
    quality: String,
    onQuality: (String) -> Unit,
    paused: Boolean,
    onPaused: (Boolean) -> Unit,
    adding: Boolean,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Sheet(visible = visible, onClose = onClose, title = AddLinksCopy.optionsTitle) {
        Column(
            Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            // --- Save to ------------------------------------------------------------------------
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                KitText(AddLinksCopy.saveToTitle, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                KitText(saveDestination, type.mono, colors.text, fontSize = MaglevTypeSize.md)
                FlowRow(
                    Modifier.selectableGroup().semantics { contentDescription = AddLinksCopy.saveToGroupLabel },
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    if (offerDefault) {
                        Chip(AddLinksCopy.chipDefault, selected = choice == SaveChoice.Default, onPress = { onChoice(SaveChoice.Default) }, role = ChipRole.Radio, disabled = adding)
                    }
                    if (sortEnabled) {
                        Chip(AddLinksCopy.chipByType, selected = choice == SaveChoice.Auto, onPress = { onChoice(SaveChoice.Auto) }, role = ChipRole.Radio, disabled = adding)
                    }
                    if (choice is SaveChoice.Type) {
                        Chip(sortFolders[choice.id].orEmpty(), selected = true, onPress = {}, role = ChipRole.Radio, disabled = adding)
                    }
                    savedFolders.take(3).forEach { path ->
                        Chip(folderLeaf(path), selected = choice is SaveChoice.Folder && choice.path == path, onPress = { onChoice(SaveChoice.Folder(path)) }, role = ChipRole.Radio, disabled = adding)
                    }
                }
                if (saveNote != null) KitText(saveNote, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
            }

            // --- Video quality, only when a ticked row is a video page --------------------------
            if (hasVideo) {
                ChoiceGroup(
                    label = AddLinksCopy.videoPages,
                    options = AddLinksCopy.playlistQualities,
                    value = quality,
                    onChange = onQuality,
                )
                KitText(
                    if (quality == "audio") AddLinksCopy.audioNote else AddLinksCopy.videoNote(AddLinksCopy.playlistQuality(quality)),
                    type.body,
                    colors.textMuted,
                    fontSize = MaglevTypeSize.sm,
                )
            }

            // --- When added --------------------------------------------------------------------
            ChoiceGroup(
                label = AddLinksCopy.whenAdded,
                options = listOf("now" to AddLinksCopy.startNow, "paused" to AddLinksCopy.addPaused),
                value = if (paused) "paused" else "now",
                onChange = { onPaused(it == "paused") },
            )
            KitText(AddLinksCopy.networkNote, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
            Button(AddLinksCopy.done, onClose, size = ButtonSize.Lg, fullWidth = true)
        }
    }
}

/** A labelled single-choice row of chips, the RN ChipGroup. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChoiceGroup(label: String, options: List<Pair<String, String>>, value: String, onChange: (String) -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        KitText(label, type.bodyStrong, colors.text, Modifier.a11yHidden(), fontSize = MaglevTypeSize.base)
        FlowRow(
            Modifier.selectableGroup().semantics { contentDescription = label },
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            options.forEach { (id, text) ->
                Chip(text, selected = id == value, onPress = { if (id != value) onChange(id) }, role = ChipRole.Radio)
            }
        }
    }
}

/** The last non-empty segment of a path, for a saved folder's chip. */
internal fun folderLeaf(path: String): String = path.split('/', '\\').filter { it.isNotEmpty() }.lastOrNull() ?: path
