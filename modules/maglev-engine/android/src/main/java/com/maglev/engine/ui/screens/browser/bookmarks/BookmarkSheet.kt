package com.maglev.engine.ui.screens.browser.bookmarks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.Constraints
import com.maglev.engine.browser.BookmarkRow
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * Add or edit one bookmark: components/browser/BookmarkSheet.tsx. The name is editable; the
 * address is shown as it is (a different address is a different bookmark). Editing also offers
 * Remove, with Undo. The sheet starts its name from the saved title, or the page's, once per open.
 */
@Composable
internal fun BookmarkSheet(
    visible: Boolean,
    url: String,
    title: String,
    existing: BookmarkRow?,
    onClose: () -> Unit,
    onSave: (String) -> Unit,
    onRemove: () -> Unit,
) {
    var name by remember { mutableStateOf("") }
    // Only when the sheet opens: later list changes must not overwrite what is being typed.
    LaunchedEffect(visible) { if (visible) name = bookmarkSheetName(existing, title) }

    Sheet(
        visible = visible,
        onClose = onClose,
        title = bookmarkSheetTitle(existing),
        testID = "bookmark-sheet",
    ) {
        Column(
            Modifier.fillMaxWidth().padding(bottom = MaglevSpacing.md),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            TextField(
                value = name,
                onValueChange = { name = it },
                label = BookmarksCopy.nameLabel,
                clearable = true,
                clearLabel = BookmarksCopy.clearName,
                onSurface = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { onSave(name) }),
            )
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                KitText(BookmarksCopy.addressLabel, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
                SelectionContainer {
                    KitText(
                        url,
                        MaglevTheme.type.mono,
                        MaglevTheme.colors.text,
                        fontSize = MaglevTypeSize.sm,
                        maxLines = 2,
                    )
                }
            }
            // The main action is first in the tree (spoken first) and sits on the right, as the RN ButtonPair does.
            ButtonPair(
                main = { Button(label = BookmarksCopy.save, onPress = { onSave(name) }, fullWidth = true) },
                secondary = { Button(label = BookmarksCopy.cancel, onPress = onClose, variant = ButtonVariant.Secondary, fullWidth = true) },
            )
            if (existing != null) {
                ListRow(icon = "trash", title = BookmarksCopy.remove, destructive = true, onPress = onRemove)
            }
        }
    }
}

/**
 * Two actions side by side, half each: [main] on the right but first in the semantics tree, so a
 * screen reader meets it first, as in components/ui/ButtonPair.tsx (a reversed row there).
 */
@Composable
private fun ButtonPair(main: @Composable () -> Unit, secondary: @Composable () -> Unit) {
    Layout(listOf(main, secondary), Modifier.fillMaxWidth()) { measurables, constraints ->
        val gap = MaglevSpacing.sm.roundToPx()
        val half = if (constraints.maxWidth == Constraints.Infinity) 0 else ((constraints.maxWidth - gap) / 2).coerceAtLeast(0)
        // One content slot per button: MultiContentMeasurePolicy hands a list of measurables for each.
        val placeables = measurables.map { slot -> slot.first().measure(Constraints(minWidth = half, maxWidth = half)) }
        val height = placeables.maxOfOrNull { it.height } ?: 0
        layout(constraints.maxWidth, height) {
            var x = 0
            for (p in placeables.reversed()) {
                p.placeRelative(x, 0)
                x += p.width + gap
            }
        }
    }
}
