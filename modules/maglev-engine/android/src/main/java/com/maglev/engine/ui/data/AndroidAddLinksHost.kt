package com.maglev.engine.ui.data

import android.content.Context
import android.net.ConnectivityManager
import com.maglev.engine.EngineHost
import com.maglev.engine.share.LinkShare
import com.maglev.engine.util.OwnNetwork
import com.maglev.engine.videosites.PlaylistQueue
import com.maglev.engine.videosites.VideoHosts
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * The real Add Links host. It reads the same objects the rest of the Compose layer reads
 * ([ComposeData]) and calls the same Kotlin engine functions the Expo module exposes, never a copy.
 */
internal class AndroidAddLinksHost(context: Context) : AddLinksHost {
    private val app = context.applicationContext

    override val transfers: StateFlow<TransfersState> = ComposeData.transfers.state

    override val settings: StateFlow<HubData> = ComposeData.hub?.data ?: NO_SETTINGS

    override val storage: StateFlow<EngineStorage?> = ComposeData.engineStatus.storage

    override fun takeShareText(id: String): String? {
        val res = LinkShare.take(app, id)
        return if (res["ok"] == true) res["text"] as? String else null
    }

    /**
     * The in-app paste flow keeps its list in JavaScript memory (utils/linkBatchHandoff.ts),
     * which the Kotlin host cannot read. Until that handoff has a Kotlin side this is null,
     * and the screen shows the same empty list the RN screen shows for a taken id.
     */
    override fun takeBatchText(id: String): String? = null

    override fun isVideo(url: String): Boolean = VideoHosts.videoPage(app, url) != null

    override fun isPlaylist(url: String): Boolean = VideoHosts.isPlaylist(app, url)

    override fun isOwnNetwork(url: String): Boolean = OwnNetwork.isOwn(VideoHosts.hostOf(url)?.removePrefix("www."), resolve = false)

    override fun isMetered(): Boolean {
        val cm = app.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        return cm.isActiveNetworkMetered
    }

    override fun startQueue(spec: Map<String, Any?>): Map<String, Any?> = PlaylistQueue.startLinks(app, spec)

    override fun restartEngine(): Boolean {
        val result = EngineHost.restartEngine()
        ComposeData.onInitResult(result)
        return result["ok"] == true
    }

    companion object {
        private val NO_SETTINGS = MutableStateFlow(HubData())
    }
}
