package com.maglev.engine.browser

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.webkit.Profile
import androidx.webkit.ProfileStore
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.maglev.engine.videosites.VideoSites
import java.io.File

/**
 * Private browsing on WebViews that support profiles (`WebViewFeature.MULTI_PROFILE`): each private WebView gets its own
 * profile before anything touches it, so its cookies never enter the Default profile's jar, which is the only jar a read
 * with your account looks at (specs/video-sites-cookies, `SignInFiles.tla`, `DESIGN = "profiles"`).
 *
 * A download from a private tab carries that session's own cookies while it is open ([jarFor], specs/private-download-cookies).
 *
 * A WebView never lets go of a profile it used, so `deleteProfile` throws for it until Maglev starts again. When the last
 * private view closes, the profile is therefore emptied at once ([empty]), and its folder is deleted at the next start
 * ([sweep]).
 *
 * Maglev names profiles, and reaches one through the WebView that uses it. Opening one by name through `ProfileStore` would
 * load it, so that is done only to empty a profile that can't be deleted in this run anyway. `MaglevBrowserView` calls
 * `WebViewCompat.setProfile(view, name)` on the main thread, before `loadUrl` or `evaluateJavascript`; if that throws, the
 * view is private through [com.maglev.engine.videosites.signin.PrivateMarker] instead.
 *
 * Docs: https://developer.android.com/reference/androidx/webkit/ProfileStore
 *       https://developer.android.com/reference/androidx/webkit/WebStorageCompat
 *       https://developer.android.com/reference/androidx/webkit/WebViewCompat#setProfile(android.webkit.WebView,java.lang.String)
 */
object PrivateProfiles {
    private const val TAG = "MaglevPrivateProfiles"

    /** How long after a closed session's cookies were removed they are removed a second time. Its name is never used again. */
    private const val COOKIES_AGAIN_MS = 1_000L

    /** Every private profile's name starts with this; [sweep] deletes only such names. */
    const val PREFIX = "private-"

    /**
     * Names this process's sessions apart from a crashed earlier process that had the same pid: its leftovers must still
     * be swept, so a pid alone can't tell them from ours.
     */
    private val token = java.util.UUID.randomUUID().toString().take(8)

    private fun ownPrefix(): String = "$PREFIX${android.os.Process.myPid()}-$token-"

    private val lock = Any()
    private var open = 0
    private var session = 0
    /** The live session's profile, from a WebView in it. In memory, and let go when the session ends. */
    private var profile: Profile? = null

    /**
     * True when private views can get their own profile. Asks androidx.webkit only once the WebView itself loaded
     * ([WebViewSupport.loaded]): `WebViewFeature` loads the WebView in a class's static setup, and a failure there
     * (no provider yet) would break the browser until Maglev restarts.
     */
    fun supported(): Boolean = try {
        WebViewSupport.loaded() && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
    } catch (t: Throwable) {
        WebViewSupport.noteBroken(t)
        false
    }

    /**
     * Like [supported], for a view whose WebView is already made: the WebView loaded, so androidx.webkit is safe to
     * ask directly. Not through [WebViewSupport.loaded], whose answer can still be unknown here: a private view would then
     * fall back to the marker, which signs every cookie out when its last view closes.
     */
    fun supportedAfterBuild(): Boolean = try {
        WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
    } catch (t: Throwable) {
        WebViewSupport.noteBroken(t)
        false
    }

    /** True for a name this object made. */
    fun isPrivateName(name: String?): Boolean = name != null && name.startsWith(PREFIX)

    /**
     * A private view is being created: the profile name for it. `private-<process id>-<token>-<n>`; `n` is new each time the number
     * of private views goes from 0 to 1, so a later private session in the same process starts empty. Views created while
     * another is open share the session's profile. Pair every call with [viewClosed] (also when `setProfile` throws).
     */
    fun viewOpened(): String = synchronized(lock) {
        if (open == 0) {
            session++
            profile = null
        }
        open++
        "${ownPrefix()}$session"
    }

    /**
     * A private view was destroyed, or left private mode, or never got its profile. [name] is the profile it had, if any.
     * When it was the last private view the session is over: no read gets its jar any more, and its profile is emptied. That
     * is posted to the main thread, so it runs after the caller's own main-thread work, which includes destroying the WebView.
     * Chromium ends the page in a task of its own, which may still come later: a script on it could write one more cookie.
     * So [empty] removes the cookies once more a moment after.
     */
    fun viewClosed(name: String? = null) {
        var used: Profile? = null
        val last = synchronized(lock) {
            if (open > 0) open--
            if (open == 0) {
                used = profile
                profile = null
            }
            open == 0
        }
        if (last) VideoSites.listAnswers.clear()
        if (last && name != null) onMain { empty(name, used) }
    }

    /** True when the next [viewClosed] ends the session. */
    fun isLastView(): Boolean = synchronized(lock) { open == 1 }

    /** True while a private view with its own profile is open: what is copied, shared or pasted now may come from it. */
    fun anyOpen(): Boolean = synchronized(lock) { open > 0 }

    /** Main thread, after `setProfile(w, name)` worked: keeps the session's jar for its own downloads. */
    fun keepJar(name: String, w: WebView) {
        val own = try {
            WebViewCompat.getProfile(w).takeIf { it.name == name }
        } catch (t: Throwable) {
            Log.w(TAG, "private jar not kept: ${t.javaClass.simpleName}")
            null
        } ?: return
        synchronized(lock) { if (name == liveName()) profile = own }
    }

    /** The jar of the private session [name], or null once that session closed or when it can't be reached. Never another session's. Any thread. */
    fun jarFor(name: String): CookieManager? = synchronized(lock) { if (name == liveName()) profile else null }?.cookieManager

    /** True while the private session [name] is open. */
    fun isLive(name: String): Boolean = name == liveName()

    /** The profile name the open private views share, or null when none is open. */
    private fun liveName(): String? = synchronized(lock) { if (open > 0) "${ownPrefix()}$session" else null }

    /**
     * Main thread, once no WebView of the session is left: removes what its sites stored. [used] is the session's profile, or
     * null when it was never reached. With `DELETE_BROWSING_DATA` that is everything a site can store, the page cache
     * and service workers too. An older WebView has no call for service workers and cache storage: those stay until the
     * profile is deleted at the next start.
     */
    private fun empty(name: String, used: Profile?) {
        if (isLive(name)) return
        val own = try {
            used ?: ProfileStore.getInstance().getProfile(name)
        } catch (t: Throwable) {
            Log.w(TAG, "profile not emptied: ${t.javaClass.simpleName}")
            null
        } ?: return
        // Each on its own: one that fails must not keep the others. The cookies first, they are the sign-in.
        part("cookies") {
            val jar = own.cookieManager
            jar.removeAllCookies { jar.flush() }
        }
        Handler(Looper.getMainLooper()).postDelayed({
            part("cookies") {
                val jar = own.cookieManager
                jar.removeAllCookies { jar.flush() }
            }
        }, COOKIES_AGAIN_MS)
        part("location") { own.geolocationPermissions.clearAll() }
        part("storage") {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
                WebStorageCompat.deleteBrowsingData(own.webStorage) { part("cookies") { own.cookieManager.flush() } }
            } else {
                own.webStorage.deleteAllData()
            }
        }
    }

    private fun part(what: String, block: () -> Unit) {
        try {
            block()
        } catch (t: Throwable) {
            Log.w(TAG, "private $what not emptied: ${t.javaClass.simpleName}")
        }
    }

    /**
     * "Clear browsing data": deletes every private profile no live view uses, and empties one this run used (see the class
     * comment). The live session's profile is left alone because its WebViews are still running.
     */
    fun deleteUnused() {
        if (!supported()) return
        onMain {
            try {
                val store = ProfileStore.getInstance()
                for (name in store.allProfileNames) {
                    if (!isPrivateName(name) || isLive(name)) continue
                    try {
                        store.deleteProfile(name)
                    } catch (_: IllegalStateException) {
                        empty(name, null)
                    }
                }
            } catch (t: Throwable) {
                Log.w(TAG, "clear skipped: ${t.javaClass.simpleName}")
            }
        }
    }

    private fun onMain(block: () -> Unit) {
        Handler(Looper.getMainLooper()).post { block() }
    }

    // Only this app names private profiles. A missing stamp (first launch, restore or failed write)
    // or a different install (including a downgrade and upgrade) requires a real sweep.
    private fun emptyFile(c: Context) = File(requireNotNull(c.noBackupFilesDir), "private-profiles-empty")
    private fun installStamp(c: Context) = c.packageManager.getPackageInfo(c.packageName, 0).lastUpdateTime.toString()

    /** Main thread, like profile creation and the sweep. A failed read leaves cleanup enabled. */
    fun confirmedEmpty(c: Context?): Boolean = runCatching {
        c != null && emptyFile(c).readText() == installStamp(c)
    }.getOrDefault(false)

    /** A crash in setProfile can leave a folder behind. Invalidate before Android can create it. */
    fun invalidateEmpty(c: Context): Boolean = try {
        Os.remove(emptyFile(c).path)
        true
    } catch (e: ErrnoException) {
        e.errno == OsConstants.ENOENT
    } catch (_: Throwable) {
        false
    }

    /**
     * `ProfileDelete`, from [WebViewSupport.warmWhenIdle] a moment after start (and only when the WebView loads:
     * with none there are no profiles to delete, and asking would break androidx.webkit): deletes every profile whose name
     * starts with [PREFIX] (the sessions of earlier processes). Runs on the main thread (posts there from another); holds
     * no lock. A throw (a living WebView uses the profile, or it was loaded) leaves that profile for the next start.
     */
    fun sweep(c: Context? = null) {
        if (!supported()) return
        val run = Runnable {
            try {
                val store = ProfileStore.getInstance()
                val names = store.allProfileNames
                // Do not cache the outcome of a deletion. A later launch must see the folder gone.
                if (c != null && !anyOpen() && names.none { isPrivateName(it) }) {
                    emptyFile(c).writeText(installStamp(c))
                }
                for (name in names) {
                    if (!isPrivateName(name)) continue
                    // The sweep can run after this process's first private view opened: leave its own sessions alone.
                    if (name.startsWith(ownPrefix())) continue
                    try {
                        store.deleteProfile(name)
                    } catch (t: Throwable) {
                        Log.w(TAG, "profile kept: ${t.javaClass.simpleName}")
                    }
                }
            } catch (t: Throwable) {
                Log.w(TAG, "sweep skipped: ${t.javaClass.simpleName}")
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) run.run() else Handler(Looper.getMainLooper()).post(run)
    }
}
