package com.maglev.engine.ui.screens.settings.storage

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import com.maglev.engine.ui.data.SortFolderValidation
import com.maglev.engine.ui.data.defaultSortFolder
import com.maglev.engine.ui.data.validateSortFolderRename
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.theme.MaglevSpacing

/** The longest name the RN field accepts. */
internal const val SORT_FOLDER_MAX_LENGTH = 64

/**
 * Sheet to rename one Sort-by-type folder, checking non-empty and uniqueness across all seven.
 * Port of components/settings/RenameTypeFolderSheet.tsx: the same title, example, help and
 * errors, and the same three buttons (Cancel, Use default while it differs, Rename).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RenameTypeFolderSheet(
    visible: Boolean,
    categoryId: String?,
    folders: Map<String, String>,
    onClose: () -> Unit,
    onSave: (String, String) -> Unit,
) {
    if (!visible || categoryId == null) return
    val id = categoryId
    val currentName = typeFolderName(folders, id)
    val defaultName = defaultSortFolder(id)

    // Re-seeded whenever the sheet opens for another folder or the saved names change, as the RN effect.
    var text by remember(id, folders) { mutableStateOf(currentName) }
    var touched by remember(id, folders) { mutableStateOf(false) }
    val validation = remember(id, text, folders) { validateSortFolderRename(id, text, folders) }
    val error = renameError(validation, touched)
    val focus = remember { FocusRequester() }

    val submit: () -> Unit = {
        touched = true
        val ok = validation as? SortFolderValidation.Ok
        if (ok != null) onSave(id, ok.name)
    }
    val resetToDefault: () -> Unit = {
        val check = validateSortFolderRename(id, defaultName, folders)
        val ok = check as? SortFolderValidation.Ok
        if (ok != null) {
            onSave(id, ok.name)
        } else {
            text = defaultName
            touched = true
        }
    }

    Sheet(
        visible = visible,
        onClose = onClose,
        title = StorageCopy.renameTitle(currentName),
        subtitle = StorageCopy.example(id),
        onOpened = { focus.requestFocus() },
    ) {
        TextField(
            value = text,
            onValueChange = { raw ->
                if (raw.length <= SORT_FOLDER_MAX_LENGTH) {
                    text = raw
                    touched = true
                }
            },
            onSurface = true,
            label = StorageCopy.renameLabel,
            help = StorageCopy.renameHelp,
            error = error,
            focusRequester = focus,
            keyboardOptions =
                KeyboardOptions(
                    capitalization = KeyboardCapitalization.Words,
                    imeAction = ImeAction.Done,
                ),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            accessibilityLabel = StorageCopy.renameLabel,
        )
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm, Alignment.End),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            Button(StorageCopy.cancel, onClose, variant = ButtonVariant.Ghost)
            if (showUseDefault(currentName, defaultName)) {
                Button(StorageCopy.useDefault(defaultName), resetToDefault, variant = ButtonVariant.Ghost)
            }
            Button(
                StorageCopy.rename,
                submit,
                disabled = validation !is SortFolderValidation.Ok,
            )
        }
    }
}
