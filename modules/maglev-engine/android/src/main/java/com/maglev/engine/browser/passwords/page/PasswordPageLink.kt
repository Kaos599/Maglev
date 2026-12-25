package com.maglev.engine.browser.passwords.page

import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.maglev.engine.browser.filters.CosmeticScripts

/**
 * Puts [PasswordScript] into the pages of one tab while Maglev is in charge, and takes it out while it isn't. Both count from
 * the next page. Only in an isolated world: without one the page could read what the script reads, so there is no fallback.
 */
internal class PasswordPageLink(private val onMessage: (WebView, JavaScriptReplyProxy, String?, Boolean, String?) -> Unit) {
    private var on: WebView? = null
    private var script: ScriptHandler? = null

    /** Main thread. Cheap when nothing changed. */
    fun sync(w: WebView, maglev: Boolean) {
        if (maglev == (on === w)) return
        if (maglev) add(w) else remove(w)
    }

    private fun add(w: WebView) {
        if (!supported()) return
        val world = try { WebViewCompat.getExecutionWorld(w, CosmeticScripts.WORLD_NAME) } catch (t: Throwable) { return note(t) }
        var listener = false
        try {
            // Every address, because the rules have no way to say "any https host". The script and PasswordPage check it.
            val rules = setOf("*")
            WebViewCompat.addWebMessageListener(w, PasswordScript.WORLD_OBJECT, rules, world) { sender, m, origin, main, reply ->
                onMessage(sender, reply, origin.toString(), main, m.data)
            }
            listener = true
            script = WebViewCompat.addJavaScriptOnEvent(w, PasswordScript.SCRIPT, WebViewCompat.INJECTION_EVENT_DOCUMENT_START, rules, world)
            on = w
        } catch (t: Throwable) {
            note(t)
            if (listener) try { WebViewCompat.removeWebMessageListener(w, world, PasswordScript.WORLD_OBJECT) } catch (_: Throwable) {}
        }
    }

    private fun remove(w: WebView) {
        on = null
        try { script?.remove() } catch (t: Throwable) { note(t) }
        script = null
        try {
            WebViewCompat.removeWebMessageListener(w, WebViewCompat.getExecutionWorld(w, CosmeticScripts.WORLD_NAME), PasswordScript.WORLD_OBJECT)
        } catch (t: Throwable) {
            note(t)
        }
    }

    private fun note(t: Throwable) {
        Log.w("PasswordPage", "the sign-in script couldn't be changed: ${t.javaClass.simpleName}")
    }

    companion object {
        /** False on a WebView with no isolated world: Maglev can't save or fill in pages there (PW_OLD_WEBVIEW). */
        fun supported(): Boolean = try {
            WebViewFeature.isFeatureSupported(WebViewFeature.JS_INJECTION_IN_FRAME_AND_WORLD)
        } catch (_: Throwable) {
            false
        }
    }
}
