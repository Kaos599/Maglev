package com.maglev.engine.videosites

import com.maglev.engine.videosites.signin.SignInCodes
import java.net.URI

/** Saved consent is separate from URL eligibility. SignInGrants always decides whether a request is allowed. */
internal object PlaylistSignIn {
    private val playlist = Regex("""https://(?:www\.|music\.)?youtube\.com/playlist\?list=(PL[A-Za-z0-9_-]{32})""")
    private val video = Regex("""https://(?:www\.|music\.)?youtube\.com/watch\?v=([A-Za-z0-9_-]{11})""")

    fun eligible(mode: String, hidden: Boolean, revoked: Boolean, url: String, site: String): Boolean {
        if (mode != VideoSites.SIGN_IN_AUTO || hidden || revoked) return false
        val uri = try { URI(url) } catch (_: java.net.URISyntaxException) { return false }
        val host = uri.host?.lowercase() ?: return false
        return uri.scheme.equals("https", true) && uri.rawUserInfo == null && uri.port in setOf(-1, 443) &&
            (host == site || host == "www.$site" || (site == "youtube.com" && host == "music.youtube.com"))
    }

    /** Never retry a refusal, quota, network or access error as a different identity. */
    fun canFallback(url: String, start: Int?, error: VideoSites.VideoSitesException): Boolean {
        if (error.code !in setOf(SignInCodes.MISSING, SignInCodes.FILE_UNREADABLE) ||
            (error.site != null && error.site != "youtube.com")) return false
        return if (start == null) video.matches(url) else start == 1 && playlist.matches(url)
    }

    /** A creator ID alone cannot distinguish public from private. Reject mixed, partial and unlabelled lists. */
    fun confirmPublic(url: String, start: Int?, raw: org.json.JSONObject): Boolean {
        if (raw.optString("availability") != "public") return false
        val expected = (if (start == null) video else playlist).matchEntire(url)?.groupValues?.get(1) ?: return false
        if (raw.optString("id") != expected) return false
        if (start == null) return !raw.has("entries")
        val rows = raw.optJSONArray("entries") ?: return false
        if (start != 1 || rows.length() !in 1..VideoSites.PLAYLIST_PAGE || raw.optInt("playlist_count", -1) != rows.length()) return false
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: return false
            if (row.optString("availability") != "public" ||
                row.optString("title") in VideoSites.UNAVAILABLE_TITLES || !video.matches(row.optString("url"))) return false
        }
        return true
    }
}
