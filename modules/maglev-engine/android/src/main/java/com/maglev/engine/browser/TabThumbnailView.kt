package com.maglev.engine.browser

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** Draws a tab's kept picture over its fallback. A card never holds a bitmap. */
@SuppressLint("ViewConstructor")
class TabThumbnailView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val bounds = Rect()
    internal var documentId = ""
        set(value) {
            if (field == value) return
            val previous = field
            field = value
            if (isAttachedToWindow) {
                MaglevBrowserView.previewChanged(previous)
                MaglevBrowserView.previewChanged(value)
            }
            invalidate()
        }

    /** The tab on the card, and the address a sleeping tab would open again. A sleeping tab has no document. */
    internal var tabId = ""
        set(value) {
            field = value
            invalidate()
        }
    internal var privateMode = false
        set(value) {
            field = value
            invalidate()
        }
    internal var address = ""
        set(value) {
            field = value
            invalidate()
        }

    init {
        setWillNotDraw(false)
        isSaveEnabled = false
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        cards.add(this)
        MaglevBrowserView.previewChanged(documentId)
        invalidate()
    }

    override fun onDetachedFromWindow() {
        cards.remove(this)
        MaglevBrowserView.previewChanged(documentId)
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (isAttachedToWindow) MaglevBrowserView.previewChanged(documentId)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val image = MaglevBrowserView.thumbnailFor(tabId, documentId, address, privateMode) ?: return
        val size = maxOf(width, height)
        val start = (width - size) / 2
        bounds.set(start, 0, start + size, size)
        canvas.drawBitmap(image, null, bounds, paint)
    }

    companion object {
        private val cards = mutableSetOf<TabThumbnailView>()

        internal fun wanted(document: String): Boolean =
            document.isNotEmpty() && cards.any { it.documentId == document && it.isShown && it.width > 0 && it.height > 0 }

        /** Main thread. Null redraws every card. */
        internal fun refresh(tab: String?) {
            for (card in cards) if (tab == null || card.tabId == tab) card.invalidate()
        }
    }
}
