package com.maglev.engine.browser

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.PixelCopy
import android.view.Window
import android.webkit.WebView

/**
 * Takes a small picture of the page in front, on the UI thread. A hidden WebView is paused and draws nothing new, so
 * the picture is taken while the tab is in front: when the tab list opens, and just before the tab is paused. [store]
 * keeps it for [TabPictures].
 */
internal class PageThumbnail(
    private val eligible: (WebView, String) -> Boolean,
    private val store: (document: String, address: String, picture: Bitmap) -> Unit,
    private val forget: () -> Unit,
) {
    /** The document an open tab list shows. The list covers the page, so a picture taken for it stays right. */
    private var requested = ""
    /** The document taken from the screen as the tab list opened. That picture stays while the list is open. */
    private var copied = ""
    private var generation = 0L
    private var discards = 0L
    private var drawn = ""
    private var drawnAt = 0L

    private fun fresh(document: String) = document == drawn && SystemClock.uptimeMillis() - drawnAt < FRESH_MS

    private fun took(document: String) {
        drawn = document
        drawnAt = SystemClock.uptimeMillis()
    }

    /** Stop a picture that is still to come. The one already kept stays. */
    fun cancel() {
        // A card has no size yet when it appears, so nothing counts as shown until the list has asked for its picture.
        if (requested.isNotEmpty()) copied = ""
        stop()
    }

    private fun stop() {
        if (requested.isNotEmpty() && requested == drawn) took(drawn)
        requested = ""
        generation++
    }

    /** Stop, and drop the picture kept for this tab: its page is no longer the one that was drawn. */
    fun discard() {
        drawn = ""
        copied = ""
        discards++
        cancel()
        forget()
    }

    /**
     * The page has loaded, so a picture from halfway through may be drawn again. Not over one from the screen: drawing
     * would turn its playing video black.
     */
    fun loaded() {
        if (copied.isNotEmpty()) return
        drawn = ""
        cancel()
    }

    /**
     * The tab list is about to cover the page. Drawing a WebView leaves a playing video black, so take what the screen
     * shows. https://chromium.googlesource.com/chromium/src/+/refs/tags/92.0.4515.74/android_webview/docs/software_draw_deprecated.md
     */
    fun copy(view: WebView, window: Window, document: String) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        if (!view.isShown || !eligible(view, document)) return
        runCatching {
            val address = view.url ?: return
            val edge = minOf(view.width, view.height)
            val at = IntArray(2)
            view.getLocationInWindow(at)
            val area = Rect(at[0], at[1], at[0] + edge, at[1] + edge)
            // A page halfway through a swipe is only partly there.
            if (edge <= 0 || !Rect(0, 0, window.decorView.width, window.decorView.height).contains(area)) return
            val bitmap = blank(edge)
            val asked = discards
            PixelCopy.request(window, area, bitmap, { result ->
                if (asked == discards && eligible(view, document)) {
                    if (result == PixelCopy.SUCCESS) {
                        keep(document, address, bitmap)
                    } else {
                        copied = ""
                        draw(view, document)
                    }
                }
            }, Handler(Looper.getMainLooper()))
            copied = document
            took(document)
        }
    }

    /** The tab list shows [document]. An older picture stays on its card until this one is ready. */
    fun request(view: WebView, document: String) {
        if (requested == document) return
        stop()
        if (!view.isShown || !eligible(view, document)) return
        requested = document
        if (fresh(document)) return
        // Waits until what the page has now can be drawn.
        // https://developer.android.com/reference/android/webkit/WebView#postVisualStateCallback(long,android.webkit.WebView.VisualStateCallback)
        runCatching {
            view.postVisualStateCallback(generation, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    if (requestId == generation) draw(view, document)
                }
            })
        }.onFailure { cancel() }
    }

    /** The tab is about to be paused. A picture the tab list has, or one from a moment ago, still shows how it was left. */
    fun leave(view: WebView, document: String) {
        if (document.isNotEmpty() && requested == document && drawn == document) return
        copied = ""
        cancel()
        if (!fresh(document)) draw(view, document)
    }

    // A provider can fail before it delivers the renderer-gone callback. A tab without a picture is still a tab.
    private fun draw(view: WebView, document: String) {
        runCatching {
            if (!eligible(view, document) || view.width <= 0 || view.height <= 0) return
            val address = view.url ?: return
            val edge = minOf(view.width, view.height)
            val bitmap = blank(edge)
            val canvas = Canvas(bitmap)
            val scale = bitmap.width.toFloat() / edge
            canvas.scale(scale, scale)
            canvas.translate(-view.scrollX.toFloat(), -view.scrollY.toFloat())
            view.draw(canvas)
            keep(document, address, bitmap)
        }
    }

    // A page has no transparency to keep, and two bytes a pixel halve what twenty tabs hold.
    private fun blank(edge: Int): Bitmap = minOf(SIDE, edge).let { Bitmap.createBitmap(it, it, Bitmap.Config.RGB_565) }

    private fun keep(document: String, address: String, bitmap: Bitmap) {
        // Group tiles show it at a fraction of its size.
        bitmap.setHasMipMap(true)
        took(document)
        store(document, address, bitmap)
    }

    private companion object {
        const val SIDE = 320
        const val FRESH_MS = 2000L
    }
}
