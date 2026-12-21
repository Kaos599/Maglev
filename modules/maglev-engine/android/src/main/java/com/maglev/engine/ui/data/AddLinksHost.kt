package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.StateFlow

/**
 * What the Add Links screen asks of the host: the transfers list and the saved settings it
 * reads, the shared text it was opened for, the host-list questions only the device can answer,
 * and the two engine actions (start the batch, restart the downloader).
 *
 * The screen owns no data of its own: the flows are the host's one of each, and every engine
 * call is the same Kotlin function the React Native module calls.
 */
internal interface AddLinksHost {
    val transfers: StateFlow<TransfersState>
    val settings: StateFlow<HubData>
    val storage: StateFlow<EngineStorage?>

    /** The text of a shared list, once (the file is deleted when read); null when it is gone. */
    fun takeShareText(id: String): String?

    /** The text of an in-app batch, once; null when it is gone or was never put. */
    fun takeBatchText(id: String): String?

    fun isVideo(url: String): Boolean

    fun isPlaylist(url: String): Boolean

    fun isOwnNetwork(url: String): Boolean

    /** True on mobile data (ConnectivityManager.isActiveNetworkMetered). */
    fun isMetered(): Boolean

    /** `linkQueueStart`: the queue body goes to PlaylistQueue and its answer comes back as is. */
    fun startQueue(spec: Map<String, Any?>): Map<String, Any?>

    /** `restartEngine`: true when the engine came back. */
    fun restartEngine(): Boolean
}
