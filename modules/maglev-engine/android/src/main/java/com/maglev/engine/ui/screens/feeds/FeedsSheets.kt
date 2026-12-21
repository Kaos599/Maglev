package com.maglev.engine.ui.screens.feeds

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import com.maglev.engine.ui.data.Feed
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.FieldSize
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.theme.MaglevSpacing
import kotlinx.coroutines.launch

/**
 * Two short actions in one row, the RN ButtonPair's look: the main action on the right,
 * Cancel on the left. The main action keeps the lower traversal index, so a screen reader
 * meets it first as it does in the RN order.
 */
@Composable
private fun SheetPair(
    mainLabel: String,
    onMain: () -> Unit,
    mainEnabled: Boolean = true,
    mainLoading: Boolean = false,
    cancelLabel: String = FeedsCopy.cancel,
    onCancel: () -> Unit,
    cancelVariant: ButtonVariant = ButtonVariant.Ghost,
) {
    Row(
        Modifier.fillMaxWidth().padding(top = MaglevSpacing.lg),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        Button(
            cancelLabel,
            onCancel,
            Modifier.weight(1f).semantics { traversalIndex = 1f },
            variant = cancelVariant,
        )
        Button(
            mainLabel,
            onMain,
            Modifier.weight(1f).semantics { traversalIndex = 0f },
            loading = mainLoading,
            disabled = !mainEnabled,
        )
    }
}

/**
 * The New feed sheet: an address field and Add feed / Cancel. A failed add keeps the sheet open
 * with the plain reason under the field. Port of components/feeds/NewFeedSheet.tsx.
 *
 * The field cannot take focus by itself: the kit TextField owns its focus requester, so the
 * RN's autoFocus is not reproduced.
 */
@Composable
internal fun NewFeedSheet(visible: Boolean, onClose: () -> Unit, onSubmit: suspend (String) -> String?) {
    var url by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(visible) {
        if (!visible) {
            url = ""
            error = null
            busy = false
        }
    }
    fun submit() {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            val failure = onSubmit(url)
            busy = false
            if (failure != null) error = failure
        }
    }
    Sheet(
        visible = visible,
        onClose = onClose,
        title = FeedsCopy.newFeedTitle,
        subtitle = FeedsCopy.newFeedBody,
        testID = "new-feed-sheet",
    ) {
        TextField(
            value = url,
            onValueChange = {
                url = it
                if (error != null) error = null
            },
            onSurface = true,
            mono = true,
            size = FieldSize.Lg,
            placeholder = FeedsCopy.addressPlaceholder,
            enabled = !busy,
            error = error,
            accessibilityLabel = FeedsCopy.addressLabel,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { submit() }),
        )
        SheetPair(
            mainLabel = if (busy) FeedsCopy.checking else FeedsCopy.addFeed,
            onMain = ::submit,
            mainEnabled = url.trim().isNotEmpty(),
            mainLoading = busy,
            onCancel = onClose,
        )
    }
}

/** The unfollow confirm: the feed's name in the title, one line saying added torrents stay. */
@Composable
internal fun RemoveFeedSheet(feed: Feed?, onClose: () -> Unit, onConfirm: (Feed) -> Unit) {
    Sheet(
        visible = feed != null,
        onClose = onClose,
        title = FeedsCopy.removeTitle(feed?.name ?: "feed"),
        subtitle = FeedsCopy.removeBody,
    ) {
        val current = feed
        SheetPair(
            mainLabel = FeedsCopy.removeFeed,
            onMain = { if (current != null) onConfirm(current) },
            onCancel = onClose,
        )
    }
}

/** One quiet question before a one-tap add on mobile data. Port of components/search/MobileDataSheet.tsx. */
@Composable
internal fun MobileDataSheet(ask: MobileAsk?, onClose: () -> Unit, onConfirm: () -> Unit) {
    Sheet(
        visible = ask != null,
        onClose = onClose,
        title = FeedsCopy.mobileTitle,
        subtitle = ask?.let { FeedsCopy.mobileBody(it.note) },
    ) {
        SheetPair(
            mainLabel = FeedsCopy.mobileConfirm,
            onMain = onConfirm,
            onCancel = onClose,
            cancelVariant = ButtonVariant.Secondary,
        )
    }
}
