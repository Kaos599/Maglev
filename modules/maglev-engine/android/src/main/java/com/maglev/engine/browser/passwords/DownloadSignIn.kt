package com.maglev.engine.browser.passwords

/** The downloader's side of a sign-in: its replies as they came, with `ok`. Blocking. */
internal interface DownloadSite {
    /** Who asks now for the waiting download [id]: `origin` and `realm`, neither when a saved password can't answer. */
    fun asking(id: String): Map<String, Any?>

    /** The same for a link that isn't a download yet, with the options it was looked up with. */
    fun linkAsking(url: String, options: Map<String, Any?>): Map<String, Any?>

    /**
     * Tries it once. In a yes, `taken` says that the site asked for the password and took it, and `private` that the
     * download came from private browsing.
     */
    fun answer(id: String, origin: String, realm: String, username: String, password: ByteArray): Map<String, Any?>
}

/**
 * A download that its site refuses without a sign-in, and the saved passwords (model: specs/link-downloads, `SignIn.tla`).
 * Rust says who asks, each time anew. The person taps a name and unlocks, unless the five minutes of [UnlockSession] still
 * run, and the password goes to that address once for each tap. Nothing here answers by itself, and no reply holds a
 * password or a text of the site's.
 */
internal class DownloadSignIn(private val desk: PasswordDesk, private val site: DownloadSite) {
    private class Asker(val origin: String, val realm: String)

    suspend fun names(id: String): Map<String, Any?> = namesFor { site.asking(id) }

    suspend fun namesForLink(url: String, options: Map<String, Any?>): Map<String, Any?> = namesFor { site.linkAsking(url, options) }

    /**
     * The site is asked only when Maglev has something to offer. No answer from it is no names, and no error. `answered`
     * is false then, so that the screen asks again once the site may be reached.
     */
    private suspend fun namesFor(ask: () -> Map<String, Any?>): Map<String, Any?> {
        val said = if (desk.hasForDownloads()) ask() else null
        val asker = if (said == null) null else asker(said)
        return mapOf(
            "names" to asker?.let { desk.namesForDownload(it.origin, it.realm) }.orEmpty(),
            "answered" to (said == null || said["ok"] == true),
        )
    }

    /** After the tap. The downloader's own refusal comes back as its code, and how long the site is left alone. */
    suspend fun signIn(id: String, entryId: String): Map<String, Any?> {
        val asked = site.asking(id)
        val asker = asker(asked) ?: return refused(asked)
        val signIn = desk.openForDownload(entryId, asker.origin, asker.realm)
        val said = try {
            signIn.password.use { site.answer(id, asker.origin, asker.realm, signIn.username, it) }
        } finally {
            signIn.password.wipe()
        }
        if (said["ok"] != true) return refused(said)
        // This erases the previous password, so it needs the site's own yes: one that no longer asks gives the file to a
        // wrong password too. And a date on the sign-in of a private download would tell that it was made.
        if (said["taken"] == true && said["private"] == false) desk.signInWorked(signIn)
        return emptyMap()
    }

    private fun asker(said: Map<String, Any?>): Asker? {
        if (said["ok"] != true) return null
        return Asker(said["origin"] as? String ?: return null, said["realm"] as? String ?: "")
    }

    /** A yes that names nobody means that no saved password can answer any more. */
    private fun refused(said: Map<String, Any?>): Map<String, Any?> = buildMap {
        put("ok", false)
        put("code", said["code"] as? String ?: "INVALID_STATE")
        (said["retry_after_secs"] as? Number)?.let { put("retryAfterSecs", it.toInt()) }
    }
}
