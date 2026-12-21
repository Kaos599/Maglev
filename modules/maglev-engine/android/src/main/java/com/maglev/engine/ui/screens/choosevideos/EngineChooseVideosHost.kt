package com.maglev.engine.ui.screens.choosevideos

import android.content.Context
import com.maglev.engine.browser.PrivateProfiles
import com.maglev.engine.videosites.PlaylistQueue
import com.maglev.engine.videosites.VideoHosts
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.VideoWork
import com.maglev.engine.videosites.signin.SignInException
import com.maglev.engine.videosites.signin.SignInSites
import com.maglev.engine.videosites.signin.SignInSources
import com.maglev.engine.videosites.signin.SignInStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * The one real [ChooseVideosHost]: every call is the same Kotlin function the React Native bridge
 * calls for that method, on the IO dispatcher, with the bridge's own error mapping (a code, never
 * an engine message). No state is kept here: the queue lives on disk, the prefs in their kv file.
 */
internal class EngineChooseVideosHost(private val context: Context) : ChooseVideosHost {
    override fun isMusic(url: String): Boolean = VideoHosts.isMusic(context, url)

    override suspend fun resolvePlaylist(url: String, start: Int, readId: String, signIn: String?): PlaylistRead =
        withContext(Dispatchers.IO) {
            // The bridge reserves the holder before the read; readPlaylist claims it.
            VideoSites.reserve(readId)
            try {
                val answer = VideoSites.readPlaylist(context, url, start, readId, signIn)
                PlaylistRead(
                    ok = true,
                    json = answer.json,
                    signInUsed = answer.signIn.used,
                    signInSite = answer.signIn.site.takeIf { answer.signIn.used },
                )
            } catch (e: VideoSites.VideoSitesException) {
                PlaylistRead(ok = false, code = e.code, details = VideoSiteErrorDetails(e.site, e.source))
            } catch (e: SignInException) {
                PlaylistRead(ok = false, code = e.code, details = VideoSiteErrorDetails(e.site, e.source?.wire))
            } catch (_: Throwable) {
                PlaylistRead(ok = false, code = VideoSites.FAILED)
            }
        }

    override fun cancelRead(readId: String) {
        VideoSites.cancel(readId)
    }

    override suspend fun signInStatus(site: String): SignInAnswer =
        withContext(Dispatchers.IO) {
            val normalized = SignInSites.siteOf(site) ?: return@withContext SignInAnswer(ok = false)
            val snap = SignInSources.snapshot(context, normalized)
            SignInAnswer(
                ok = true,
                listed = snap.listed,
                declined = snap.declined,
                known = snap.known,
                browserAvailable = snap.browserAvailable,
                fileCovers = snap.fileCovers,
            )
        }

    override suspend fun addSite(site: String) {
        withContext(Dispatchers.IO) {
            SignInSites.siteOf(site)?.let { SignInStore.addSite(context, it) }
        }
    }

    override suspend fun startQueue(request: Map<String, Any?>): EngineAnswer =
        withContext(Dispatchers.IO) { answer(PlaylistQueue.start(context, request)) }

    override suspend fun workList(): EngineAnswer =
        withContext(Dispatchers.IO) { answer(VideoWork.list(context)) }

    override suspend fun linkQueueGet(id: String): EngineAnswer =
        withContext(Dispatchers.IO) { answer(PlaylistQueue.get(context, id)) }

    override suspend fun retryWithAccount(id: String): EngineAnswer =
        withContext(Dispatchers.IO) { answer(PlaylistQueue.retryWithAccount(context, id)) }

    override suspend fun stopAccount(id: String): EngineAnswer =
        withContext(Dispatchers.IO) { answer(VideoWork.stopAccount(context, id)) }

    override suspend fun stopQueue(id: String): EngineAnswer =
        withContext(Dispatchers.IO) { answer(PlaylistQueue.stop(context, id)) }

    override suspend fun dismiss(id: String): EngineAnswer =
        withContext(Dispatchers.IO) { answer(VideoWork.dismiss(context, id)) }

    override suspend fun retryFailed(id: String, entryId: String?): EngineAnswer =
        withContext(Dispatchers.IO) { answer(PlaylistQueue.retryFailed(context, id, entryId)) }

    override fun privateProfiles(): Boolean = PrivateProfiles.supported()

    /** A bridge answer map as the typed answer: ok, the id, a failure code, or the queue(s) it carried. */
    private fun answer(result: Map<String, Any?>): EngineAnswer {
        val details = asStringMap(result["details"])
        return EngineAnswer(
            ok = result["ok"] == true,
            id = (result["id"] as? String).orEmpty(),
            code = result["code"] as? String,
            details = details?.let { VideoSiteErrorDetails(it["site"] as? String, it["source"] as? String) },
            queue = asStringMap(result["queue"])?.let { queueOf(it) },
            queues = (result["queues"] as? List<*>)?.mapNotNull { asStringMap(it)?.let(::queueOf) } ?: emptyList(),
        )
    }
}
