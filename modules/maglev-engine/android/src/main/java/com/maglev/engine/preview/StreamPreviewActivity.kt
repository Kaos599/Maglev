package com.maglev.engine.preview

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.ParserException
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.dash.manifest.DashManifestParser
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.hls.playlist.DefaultHlsPlaylistParserFactory
import androidx.media3.exoplayer.hls.playlist.HlsMediaPlaylist
import androidx.media3.exoplayer.hls.playlist.HlsMultivariantPlaylist
import androidx.media3.exoplayer.hls.playlist.HlsPlaylist
import androidx.media3.exoplayer.hls.playlist.HlsPlaylistParserFactory
import androidx.media3.exoplayer.smoothstreaming.SsMediaSource
import androidx.media3.exoplayer.smoothstreaming.manifest.SsManifestParser
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.upstream.ParsingLoadable
import androidx.media3.ui.PlayerView
import com.maglev.engine.EngineHost
import com.maglev.engine.R
import com.maglev.engine.debug.PrDebugHooks
import com.maglev.engine.text
import expo.modules.kotlin.Promise
import okhttp3.Dns
import okhttp3.OkHttpClient
import java.net.InetAddress
import java.net.Proxy
import java.net.UnknownHostException

/** One foreground preview, with no download, persisted position or browser session. */
@UnstableApi
class StreamPreviewActivity : Activity() {
    companion object {
        internal val tokens = PreviewTokens()

        private fun source(activity: Activity, url: String, kind: String) =
            PreviewPolicy.create(url, kind, activity.packageName == "com.maglev.pr" && PrDebugHooks.enabled(activity))

        /** Called on Expo's async queue. Recheck the hosting screen on the UI thread before starting. */
        internal fun open(activity: Activity?, url: String, kind: String, token: Int, promise: Promise) {
            if (activity == null) {
                promise.reject("NOT_READY", "No visible screen", null) // i18n-ok: the app shows its own message for the code
            } else if (source(activity, url, kind) == null) {
                promise.reject("INVALID_SOURCE", "Unsupported stream link", null) // i18n-ok: the app shows its own message for the code
            } else if (!PreviewPolicy.direct(EngineHost::pageProxy)) {
                promise.reject("UNSUPPORTED", "Stream preview needs a direct connection", null) // i18n-ok: the app shows its own message for the code
            } else {
                activity.runOnUiThread {
                    try {
                        check(!activity.isFinishing && !activity.isDestroyed && activity.window.decorView.isShown)
                        check((activity as? LifecycleOwner)?.lifecycle?.currentState == Lifecycle.State.RESUMED)
                        check(tokens.consume(token))
                        activity.startActivity(Intent(activity, StreamPreviewActivity::class.java)
                            .putExtra("url", url).putExtra("kind", kind))
                        promise.resolve(null)
                    } catch (_: Exception) {
                        promise.reject("NOT_READY", "Could not open the preview", null) // i18n-ok: the app shows its own message for the code
                    }
                }
            }
        }
    }

    private var player: ExoPlayer? = null
    private var view: PlayerView? = null
    private var errorDialog: AlertDialog? = null
    private var firstResume = true

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val policy = source(this, intent.getStringExtra("url").orEmpty(), intent.getStringExtra("kind").orEmpty())
        if (savedInstanceState != null || policy == null) {
            finish()
            return
        }
        // Only the PR loopback fixture may appear in device-test screenshots.
        if (policy.source.isHttps) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        try {
            val surface = PlayerView(this)
            view = surface
            ViewCompat.setOnApplyWindowInsetsListener(surface) { v, insets ->
                val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
            surface.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
            setContentView(surface)
            val item = MediaItem.fromUri(policy.source.toString())
            val data = OkHttpDataSource.Factory(client(policy))
            val media = when (policy.kind) {
                // Dynamic MPDs can start a separate SNTP client outside the checked HTTP transport.
                "dash" -> DashMediaSource.Factory(data).setManifestParser { uri, input ->
                    DashManifestParser().parse(uri, input).also { PreviewPolicy.requireStaticDash(it.dynamic) }
                }.createMediaSource(item)
                "smooth" -> SsMediaSource.Factory(data).setManifestParser { uri, input ->
                    SsManifestParser().parse(uri, input).also {
                        PreviewPolicy.requireSmoothVod(it.isLive, it.protectionElement != null, it.durationUs)
                    }
                }.createMediaSource(item)
                else -> HlsMediaSource.Factory(data).setPlaylistParserFactory(PreviewPlaylists()).createMediaSource(item)
            }
            val playback = ExoPlayer.Builder(this, previewRenderers(this)).build()
            player = playback
            surface.player = playback
            playback.addListener(object : Player.Listener {
                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    if (player === playback) surface.keepScreenOn = isPlaying
                }

                private var recoveredLiveWindow = false

                override fun onPlayerError(error: PlaybackException) {
                    if (player !== playback) return
                    // A paused viewer may resume after the server has discarded the segment.
                    if (policy.kind == "hls" && !recoveredLiveWindow &&
                        error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW
                    ) {
                        recoveredLiveWindow = true
                        playback.seekToDefaultPosition()
                        playback.prepare()
                    } else {
                        showError()
                    }
                }
            })
            playback.setAudioAttributes(AudioAttributes.DEFAULT, true)
            playback.setHandleAudioBecomingNoisy(true)
            playback.setMediaSource(media)
            playback.prepare()
        } catch (_: Exception) {
            showError()
        }
    }

    /** Keep every request, including redirected segments, on the guarded HTTP transport. */
    private fun client(policy: PreviewPolicy) = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        // Pin the route after the interceptor checks it. A system proxy could resolve the host itself.
        .proxy(Proxy.NO_PROXY)
        .addInterceptor(PreviewRedirects(policy, EngineHost::pageProxy))
        .dns(object : Dns {
            override fun lookup(hostname: String): List<InetAddress> {
                val addresses = Dns.SYSTEM.lookup(hostname)
                if (!policy.publicAddresses(addresses)) throw UnknownHostException()
                return addresses
            }
        }).build()

    private fun showError() {
        releasePlayer()
        if (isFinishing || isDestroyed || errorDialog != null) return
        errorDialog = AlertDialog.Builder(this).setMessage(text(R.string.maglev_stream_preview_error))
            .setPositiveButton(android.R.string.ok, null)
            .setOnDismissListener {
                errorDialog = null
                finish()
            }.show()
    }

    private fun releasePlayer() {
        view?.keepScreenOn = false
        view?.player = null
        view = null
        val active = player
        player = null
        active?.release()
    }

    override fun onResume() {
        super.onResume()
        // Returning from an interruption must not restart audio, especially after a manual pause.
        if (firstResume) {
            firstResume = false
            player?.play()
        }
    }

    override fun onPause() {
        player?.pause()
        super.onPause()
    }

    override fun onStop() {
        errorDialog?.setOnDismissListener(null)
        errorDialog?.dismiss()
        errorDialog = null
        releasePlayer()
        finish()
        super.onStop()
    }
}

/** Goldfish accepts HEVC transport streams but stalls before the first frame, so init fallback never runs. */
internal fun <T> previewDecoderOrder(decoders: List<T>, name: (T) -> String): List<T> {
    val stalled = decoders.indexOfFirst { name(it) == "c2.goldfish.hevc.decoder" }
    if (stalled < 0) return decoders
    val alternate = decoders.indexOfFirst { name(it) == "c2.android.hevc.decoder" }
    if (alternate <= stalled) return decoders
    return decoders.toMutableList().apply { add(alternate, removeAt(stalled)) }
}

/** Keep Media3's eligibility checks and ordering for every other decoder. */
@UnstableApi
internal fun previewRenderers(context: Context): DefaultRenderersFactory =
    DefaultRenderersFactory(context).setMediaCodecSelector { mime, secure, tunneling ->
        val decoders = MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling)
        if (mime == "video/hevc") previewDecoderOrder(decoders) { it.name } else decoders
    }

/** A delta without history can fail a parser precondition. Preserve Media3's checked
 * DeltaUpdateException so its tracker can retry a stale refresh with a full snapshot. */
@UnstableApi
internal inline fun <T> parsePreviewPlaylist(parse: () -> T): T = try {
    parse()
} catch (error: RuntimeException) {
    if (error !is IllegalStateException && error !is IllegalArgumentException && error !is IndexOutOfBoundsException) throw error
    throw ParserException.createForMalformedManifest("Invalid HLS playlist", error)
}

/** HLS may begin with a master playlist. Check every selected media playlist too. */
@UnstableApi
private class PreviewPlaylists : HlsPlaylistParserFactory {
    private val session = HlsPreviewSession()
    private val delegate = DefaultHlsPlaylistParserFactory()

    override fun createPlaylistParser() = checked(delegate.createPlaylistParser())

    override fun createPlaylistParser(master: HlsMultivariantPlaylist, previous: HlsMediaPlaylist?) =
        checked(delegate.createPlaylistParser(master, previous))

    private fun checked(parser: ParsingLoadable.Parser<HlsPlaylist>) =
        ParsingLoadable.Parser<HlsPlaylist> { uri, input ->
            parsePreviewPlaylist { parser.parse(uri, input) }.also { playlist ->
                val media = playlist as? HlsMediaPlaylist
                val master = playlist as? HlsMultivariantPlaylist
                session.check(
                    playlist.tags,
                    live = media != null && !media.hasEndTag,
                    drm = media?.protectionSchemes != null || !master?.sessionKeyDrmInitData.isNullOrEmpty(),
                    // A delta update can inherit segments without repeating their key tags.
                    inheritedKey = media != null && (media.segments.any { it.fullSegmentEncryptionKeyUri != null } ||
                        media.trailingParts.any { it.fullSegmentEncryptionKeyUri != null }),
                )
            }
        }
}
