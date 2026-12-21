package com.maglev.engine.ui.kit

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import com.maglev.engine.ui.theme.MaglevSpacing
import kotlinx.coroutines.delay

/** One engine notice: the message and, when it has one, its inline action (Undo, Retry…). */
internal data class Notice(
    val message: String,
    val actionLabel: String? = null,
    val onAction: (() -> Unit)? = null,
    /**
     * How long it stays. The React Native host took it from the caller (5 s for Undo, 3-4 s for
     * an error); the default is the 4 s an error notice gets there.
     */
    val durationMs: Long = 4000L,
)

/**
 * The notices one screen can raise. A host draws [NoticeHost] at its root and every sheet or
 * row hands it a [Notice]. The React Native queue is not ported: a new notice replaces the
 * one showing, and a timeout starts again.
 */
internal class NoticeHostState {
    var notice by mutableStateOf<Notice?>(null)
        private set

    fun show(notice: Notice) {
        this.notice = notice
    }

    fun dismiss() {
        notice = null
    }
}

/**
 * The one place a screen's notices show: a neutral one-line banner, the message and its action
 * inline, kept for the notice's duration, or a dismiss button for a plain one. Port of
 * components/ui/NoticeHost.tsx, placed by the screen that raises notices instead of the app
 * root (there is one Compose notice host so far).
 */
@Composable
internal fun NoticeHost(state: NoticeHostState, modifier: Modifier = Modifier, bottomPadding: Dp = MaglevSpacing.lg) {
    val notice = state.notice ?: return
    LaunchedEffect(notice) {
        delay(notice.durationMs)
        state.dismiss()
    }
    Box(
        modifier
            .fillMaxWidth()
            .padding(horizontal = MaglevSpacing.lg)
            .padding(bottom = bottomPadding),
    ) {
        Banner(
            title = notice.message,
            tone = BannerTone.Neutral,
            compact = true,
            actionLabel = notice.actionLabel,
            onAction = notice.onAction,
            onDismiss = if (notice.actionLabel == null) state::dismiss else null,
        )
    }
}
