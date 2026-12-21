package com.maglev.engine.storage

/**
 * Test-only stand-in for the Android codec table, so VideoSiteInfo.kt compiles off-device.
 * scripts/test-compose-download-options-jvm.js includes this file instead of the real
 * StreamMuxer; the app always uses the real one.
 */
object StreamMuxer {
    fun mimeForCodec(codec: String?): String? =
        when {
            codec == null -> null
            codec.startsWith("avc") || codec.startsWith("h264") -> "video/avc"
            codec.startsWith("hev") || codec.startsWith("h265") -> "video/hevc"
            codec.startsWith("vp9") -> "video/x-vnd.on2.vp9"
            codec.startsWith("av01") -> "video/av01"
            codec.startsWith("mp4a") || codec.startsWith("aac") -> "audio/mp4a-latm"
            codec.startsWith("opus") -> "audio/opus"
            else -> "video/$codec"
        }

    fun canJoinCodecs(vcodec: String?, acodec: String?): Boolean = vcodec != null && acodec != null
}
