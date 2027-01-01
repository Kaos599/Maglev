package com.maglev.engine.videosites

import com.maglev.engine.videosites.signin.SignInCodes
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaylistSignInTest {
    private val id = "PL" + "x".repeat(32)
    private val page = "https://www.youtube.com/playlist?list=$id"
    private val missing = VideoSites.VideoSitesException(SignInCodes.MISSING, "missing", "youtube.com")

    @Test fun onlyAutomaticPublicContextCanStartWithSavedConsent() {
        fun eligible(mode: String = "auto", hidden: Boolean = false, revoked: Boolean = false, url: String = page) =
            PlaylistSignIn.eligible(mode, hidden, revoked, url, "youtube.com")
        assertTrue(eligible())
        assertFalse(eligible("on"))
        assertFalse(eligible("off"))
        assertFalse(eligible(hidden = true))
        assertFalse(eligible(revoked = true))
        for (url in listOf("https://www.youtube.com.example.org", "https://a@youtube.com", "http://youtube.com",
            "https://youtube.com:8443", "https://youtu.be/abc")) assertFalse(eligible(url = url))
    }

    @Test fun onlyFirstPageOfCreatorPlaylistMayTryPublicAfterMissingSignIn() {
        assertTrue(PlaylistSignIn.canFallback(page, 1, missing))
        assertFalse(PlaylistSignIn.canFallback(page, 101, missing))
        assertFalse(PlaylistSignIn.canFallback(page, 1, VideoSites.VideoSitesException(VideoSites.SIGN_IN_REFUSED, "members")))
        assertFalse(PlaylistSignIn.canFallback(page, 1, VideoSites.VideoSitesException(VideoSites.RATE_LIMITED, "slow")))
        for (list in listOf("LL", "WL", "RDmix", "LM", "PLshort", "$id&token=private")) {
            assertFalse(PlaylistSignIn.canFallback(page.replace(id, list), 1, missing))
        }
    }

    @Test fun watchFallbackRejectsAnonymousRedirectsAndAbsentVisibility() {
        val link = "https://www.youtube.com/watch?v=AAAAAAAAAAA"
        assertTrue(PlaylistSignIn.canFallback(link, null, missing))
        assertFalse(PlaylistSignIn.canFallback("$link&list=WL", null, missing))
        assertFalse(PlaylistSignIn.canFallback("https://www.youtube.com/shorts/AAAAAAAAAAA", null, missing))
        val raw = JSONObject().put("id", "AAAAAAAAAAA")
        assertFalse(PlaylistSignIn.confirmPublic(link, null, raw))
        assertTrue(PlaylistSignIn.confirmPublic(link, null, raw.put("availability", "public")))
        assertFalse(PlaylistSignIn.confirmPublic(link, null, raw.put("id", "BBBBBBBBBBB")))
    }

    @Test fun publicFallbackMustProveTheSameCompleteList() {
        val row = JSONObject().put("url", "https://www.youtube.com/watch?v=AAAAAAAAAAA")
        val data = JSONObject().put("id", id).put("availability", "public")
            .put("playlist_count", 1).put("entries", JSONArray().put(row))
        assertFalse(PlaylistSignIn.confirmPublic(page, 1, data))
        row.put("availability", JSONObject.NULL)
        assertFalse(PlaylistSignIn.confirmPublic(page, 1, data))
        row.put("availability", "public")
        assertTrue(PlaylistSignIn.confirmPublic(page, 1, data))
        assertFalse(PlaylistSignIn.confirmPublic(page, 1, data.put("playlist_count", 2)))
        data.put("playlist_count", 1)
        assertFalse(PlaylistSignIn.confirmPublic(page, 1, data.put("availability", "private")))
        data.put("availability", "public")
        assertFalse(PlaylistSignIn.confirmPublic(page, 1, data.put("id", "other")))
        data.put("id", id)
        row.put("availability", "private")
        assertFalse(PlaylistSignIn.confirmPublic(page, 1, data))
    }
}
