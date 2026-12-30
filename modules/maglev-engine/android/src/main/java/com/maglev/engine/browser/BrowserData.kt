package com.maglev.engine.browser

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebView
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewFeature
import com.maglev.engine.EngineHost
import com.maglev.engine.videosites.signin.SignInStore
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.launch

/**
 * Clears what the browser keeps.
 * History is not cleared here: the JS store owns it, and the screen's back/forward list is cleared by the view.
 *
 * Every cookie clear also drops every "signed in here" record of the sign-in feature (`SignInStore.dropAllHere`): the
 * jar those records vouched for is empty. The private-browsing cleanup on phones without profiles runs through here
 * (`PrivateMarker.runCleanup` calls [clear]), so its success callback is where the marker is cleared.
 */
object BrowserData {
    /**
     * Runs on the main thread (WebView APIs require it) and calls [done] when finished.
     * [cookies] covers cookies and web storage (the Cloudflare checks' sign-ins go too); [cache] covers the WebView cache
     * and form data. [view] is the live WebView when the browser screen is open; otherwise a short-lived one clears the
     * shared cache. [onCookieFailure] lets the private marker stay set if the cookie jar could not be cleared.
     */
    fun clear(
        context: Context,
        view: WebView?,
        cookies: Boolean,
        cache: Boolean,
        onCookieFailure: (() -> Unit)? = null,
        done: () -> Unit
    ) {
        MediaHosts.clear()
        val run = Runnable {
            val finished = AtomicBoolean(false)
            fun finish(cookieClearSucceeded: Boolean = true) {
                if (finished.compareAndSet(false, true)) {
                    val callback = if (cookieClearSucceeded) done else onCookieFailure ?: done
                    callback()
                }
            }
            // No working WebView: it holds nothing to clear, and every call below would throw. The "signed in here"
            // records still go, as they would with any cookie clear.
            if (!WebViewSupport.available(context)) {
                if (!cookies) {
                    finish()
                } else {
                    EngineHost.ioScope.launch {
                        try {
                            SignInStore.dropAllHere(context.applicationContext)
                        } catch (_: Throwable) {
                        }
                        finish(cookieClearSucceeded = false)
                    }
                }
                return@Runnable
            }
            try {
                if (cookies) {
                    try {
                        WebStorage.getInstance().deleteAllData()
                    } catch (e: Exception) {
                        if (onCookieFailure != null) throw e
                    }
                }
                if (cache) {
                    if (view != null) {
                        view.clearCache(true)
                        view.clearFormData()
                    } else {
                        val tmp = WebView(context.applicationContext)
                        try {
                            tmp.clearCache(true)
                            tmp.clearFormData()
                        } finally {
                            tmp.destroy()
                        }
                    }
                }
                if (cookies) {
                    // Private profiles nothing uses any more (a delete that failed earlier) go with the rest.
                    PrivateProfiles.deleteUnused()
                    val cm = CookieManager.getInstance()
                    fun dropRecords() {
                        // The records are a file write under the sign-in lock: off the main thread, and before [done], so a
                        // screen that asks for the status right after sees them gone.
                        EngineHost.ioScope.launch {
                            try {
                                SignInStore.dropAllHere(context.applicationContext)
                            } catch (_: Throwable) {
                                // A record that stays is dropped by the next refused read; the clear itself worked.
                            }
                            finish()
                        }
                    }
                    // The callback says whether anything was removed. An already empty jar also reports false.
                    // https://developer.android.com/reference/android/webkit/CookieManager
                    cm.removeAllCookies {
                        try {
                            cm.flush()
                            if (onCookieFailure != null && cm.hasCookies()) {
                                finish(cookieClearSucceeded = false)
                                return@removeAllCookies
                            }
                        } catch (_: Throwable) {
                            finish(cookieClearSucceeded = false)
                            return@removeAllCookies
                        }
                        // WebView keeps an accepted HTTP sign-in in memory until the app's process ends, and no cookie call
                        // reaches it. This one does; it empties the page cache too. An older WebView keeps the sign-in.
                        // https://developer.android.com/reference/androidx/webkit/WebStorageCompat
                        try {
                            if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
                                WebStorageCompat.deleteBrowsingData(WebStorage.getInstance()) { dropRecords() }
                            } else {
                                dropRecords()
                            }
                        } catch (t: Throwable) {
                            WebViewSupport.noteBroken(t)
                            if (onCookieFailure != null) finish(cookieClearSucceeded = false) else dropRecords()
                        }
                    }
                } else {
                    finish()
                }
            } catch (_: Throwable) {
                finish(cookieClearSucceeded = false)
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            run.run()
        } else if (!Handler(Looper.getMainLooper()).post(run)) {
            onCookieFailure?.invoke() ?: done()
        }
    }
}
