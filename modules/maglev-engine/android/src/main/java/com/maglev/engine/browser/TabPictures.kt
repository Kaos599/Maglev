package com.maglev.engine.browser

import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap

/**
 * One small thing per tab, bounded by its size in bytes. The least recently used tab goes first. Every method is
 * synchronized: views use it on the main thread, and the module's calls come from its own queue.
 */
internal class PictureShelf<T : Any>(
    private val limit: Int,
    private val sessionOpen: (String) -> Boolean = { false },
    private val size: (T) -> Int,
) {
    private class Kept<T>(val document: String, val address: String, val picture: T, val session: String?)

    private val kept = LinkedHashMap<String, Kept<T>>(16, 0.75f, true)
    private var used = 0

    @Synchronized
    fun put(tab: String, document: String, address: String, picture: T, session: String? = null) {
        if (session != null && !sessionOpen(session)) return
        drop(tab)
        if (tab.isEmpty() || document.isEmpty() || address.isEmpty() || size(picture) > limit) return
        kept[tab] = Kept(document, address, picture, session)
        used += size(picture)
        while (used > limit) drop(kept.keys.first())
    }

    /** A loaded tab names its document. A sleeping tab has none, so it must still be at the address that was drawn. */
    @Synchronized
    fun find(tab: String, document: String, address: String, privateMode: Boolean = false): T? = kept[tab]?.takeIf {
        if (privateMode != (it.session != null) || (it.session != null && !sessionOpen(it.session))) return null
        if (document.isNotEmpty()) it.document == document else it.address == address
    }?.picture

    @Synchronized
    fun endSession(session: String) {
        for (tab in kept.filterValues { it.session == session }.keys) drop(tab)
    }

    @Synchronized
    fun drop(tab: String) {
        kept.remove(tab)?.let { used -= size(it.picture) }
    }

    @Synchronized
    fun retain(tabs: Collection<String>) {
        val keep = tabs.toHashSet()
        for (tab in kept.keys.filter { it !in keep }) drop(tab)
    }

    @Synchronized
    fun clear() {
        kept.clear()
        used = 0
    }

    @Synchronized
    fun isEmpty(): Boolean = kept.isEmpty()
}

/**
 * The tab overview's page pictures. Chromium's overview works the same way: it draws a tab while the tab is in front
 * and keeps a small copy, because a hidden page no longer renders and an unloaded one has nothing to draw.
 * https://chromium.googlesource.com/chromium/src/+/refs/tags/149.0.7827.5/chrome/browser/thumbnail/cc/thumbnail_cache.cc
 * Chromium also writes them to disk. These stay in memory: closing the tab, a new page, clearing data or history,
 * low memory and the end of the process each remove them.
 */
internal object TabPictures {
    /** Twenty pictures of 320 by 320 at two bytes a pixel. */
    private const val LIMIT_BYTES = 4 * 1024 * 1024

    private val shelf = PictureShelf<Bitmap>(LIMIT_BYTES, DownloadCookies::sessionOpen) { it.byteCount }
    private var app: Context? = null

    private val memory = object : ComponentCallbacks2 {
        // Going to another app sends UI_HIDDEN and BACKGROUND too, and is not a shortage by itself.
        @Suppress("DEPRECATION")
        override fun onTrimMemory(level: Int) {
            val short = level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE ||
                level in ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW until ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN
            if (short) MaglevBrowserView.hideThumbnails()
        }
        @Suppress("OVERRIDE_DEPRECATION")
        override fun onLowMemory() = MaglevBrowserView.hideThumbnails()
        override fun onConfigurationChanged(newConfig: Configuration) = Unit
    }

    fun put(context: Context, tab: String, document: String, address: String, picture: Bitmap, session: String?) {
        shelf.put(tab, document, address, picture, session)
        listen(context)
        TabThumbnailView.refresh(tab)
    }

    fun find(tab: String, document: String, address: String, privateMode: Boolean): Bitmap? =
        shelf.find(tab, document, address, privateMode)

    fun endSession(session: String) {
        shelf.endSession(session)
        settle()
        TabThumbnailView.refresh(null)
    }

    fun drop(tab: String) {
        shelf.drop(tab)
        settle()
        TabThumbnailView.refresh(tab)
    }

    fun retain(tabs: Collection<String>) {
        shelf.retain(tabs)
        settle()
    }

    fun clear() {
        shelf.clear()
        settle()
    }

    @Synchronized
    private fun listen(context: Context) {
        if (app != null || shelf.isEmpty()) return
        app = context.applicationContext.also { it.registerComponentCallbacks(memory) }
    }

    @Synchronized
    private fun settle() {
        if (!shelf.isEmpty()) return
        app?.unregisterComponentCallbacks(memory)
        app = null
    }
}
