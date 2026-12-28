package com.maglev.engine.browser

import org.json.JSONObject

/** The picture the page script found under a held finger. The page can write anything, so the address is checked here. */
internal object HeldPicture {
    /** The longest address the app takes. */
    private const val MAX_ADDRESS = 4096
    private val WEB = Regex("^https?://", RegexOption.IGNORE_CASE)

    /** The picture's address, or null when the payload names no picture Maglev can offer. */
    fun address(payload: String?): String? {
        val o = try {
            JSONObject(payload ?: return null)
        } catch (_: Exception) {
            return null
        }
        if (o.optString("type") != "maglev-media-hit" || o.optString("kind") != "image") return null
        val src = o.opt("src") as? String ?: return null
        return src.takeIf { it.length <= MAX_ADDRESS && WEB.containsMatchIn(it) }
    }
}
