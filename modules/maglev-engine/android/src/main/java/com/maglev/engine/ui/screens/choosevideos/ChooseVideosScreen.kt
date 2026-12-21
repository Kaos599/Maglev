package com.maglev.engine.ui.screens.choosevideos

import androidx.compose.runtime.Composable
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href

/**
 * Choose videos (app/choose-videos.tsx): a playlist link opens the picker, a queue id the queue's
 * progress and results. Back closes the screen; at the root it goes home instead.
 */
@Composable
internal fun ChooseVideosScreen(
    params: Map<String, String>,
    navigation: ComposeNavigation,
    host: ChooseVideosHost,
    prefs: VideoPrefs,
) {
    val queueId = params["queue"].orEmpty()
    val url = params["url"]?.trim().orEmpty()
    val close: () -> Unit = {
        if (navigation.canGoBack()) {
            navigation.back()
        } else {
            navigation.dismissTo(Href.Path("/"))
        }
    }
    if (queueId.isNotEmpty()) {
        QueueView(queueId, close, navigation, host, prefs)
    } else {
        PickerView(url, close, navigation, host, prefs)
    }
}
