package com.maglev.engine.share

import android.app.AlertDialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Rect
import android.view.Gravity
import android.view.View
import android.view.ViewTreeObserver
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.CheckBox
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

class PostChoices(
    val tiles: List<PostTile>,
    val selection: PostSelection,
    val enabled: Boolean,
    val previews: PostPreviews<Bitmap>,
)

/** These buttons are drawn as plain text, so a screen reader is told what they are. */
private fun TextView.spokenAsButton() {
    accessibilityDelegate = object : View.AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
            super.onInitializeAccessibilityNodeInfo(host, info)
            info.className = "android.widget.Button"
        }
    }
}

/** Keep focus and scroll position while ticks change. Only visible cells ask for a picture. */
class PostPicker(
    context: Context,
    private val palette: CardPalette,
    private val post: PostChoices,
    private val canDownload: (Boolean) -> Unit,
) : LinearLayout(context) {
    private fun dp(n: Int) = (resources.displayMetrics.density * n).toInt()
    private val available = post.tiles.count { it.selectable }
    private val count = TextView(context)
    private val bulk = TextView(context).apply { spokenAsButton() }
    private val checks = mutableMapOf<PostTile, CheckBox>()
    private val strip = LinearLayout(context)
    private val viewport = HorizontalScrollView(context)
    private val range = TextView(context)
    private val previous = pageButton(QuickShareText.PREVIOUS_ITEMS)
    private val next = pageButton(QuickShareText.NEXT_ITEMS)
    private var first = 0
    private val pictures = mutableMapOf<View, PreviewCell<Bitmap>>()
    private val scroll = ViewTreeObserver.OnScrollChangedListener { loadVisible() }
    private var dialog: AlertDialog? = null

    init {
        orientation = VERTICAL
        count.setTextColor(palette.text)
        count.accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
        addView(count)
        bulk.setTextColor(palette.accent)
        bulk.gravity = Gravity.CENTER_VERTICAL
        bulk.minHeight = dp(48)
        bulk.isEnabled = post.enabled
        bulk.setOnClickListener {
            post.selection.set(post.tiles, post.selection.picked(post.tiles).size != available)
            refresh()
        }
        addView(bulk)
        viewport.addView(strip)
        addView(viewport)
        if (post.tiles.size > POST_PAGE_SIZE) {
            range.setTextColor(palette.text)
            range.accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
            addView(range)
            previous.setOnClickListener { showPage(first - POST_PAGE_SIZE) }
            next.setOnClickListener { showPage(first + POST_PAGE_SIZE) }
            addView(LinearLayout(context).apply {
                addView(previous, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
                addView(next, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
            })
        }
        showPage(0)
    }

    private fun pageButton(label: String) = TextView(context).apply {
        text = label
        gravity = Gravity.CENTER
        minHeight = dp(48)
        setTextColor(palette.accent)
        isFocusable = true
        spokenAsButton()
    }

    private fun showPage(start: Int) {
        if (start !in post.tiles.indices) return
        first = start
        post.previews.show(emptyList())
        pictures.clear()
        checks.clear()
        strip.removeAllViews()
        viewport.scrollTo(0, 0)
        val page = postPage(start, post.tiles.size)
        range.text = QuickShareText.itemRange(start + 1, page.last + 1, post.tiles.size)
        previous.isEnabled = post.enabled && start > 0
        next.isEnabled = post.enabled && page.last < post.tiles.lastIndex
        previous.alpha = if (previous.isEnabled) 1f else 0.5f
        next.alpha = if (next.isEnabled) 1f else 0.5f
        val photos = post.tiles.count { it.photo }
        var photo = post.tiles.subList(0, start).count { it.photo }
        var video = start - photo
        for (index in page) {
            val tile = post.tiles[index]
            val name = if (tile.photo) QuickShareText.tileName(true, ++photo, photos)
                else QuickShareText.tileName(false, ++video, post.tiles.size - photos)
            val cell = LinearLayout(context).apply { orientation = VERTICAL }
            cell.addView(picture(tile, name), LayoutParams(LayoutParams.MATCH_PARENT, dp(112)))
            val check = CheckBox(context).apply {
                text = if (tile.selectable) name else "$name. ${QuickShareText.UNKNOWN_VIDEO}"
                setTextColor(palette.text)
                buttonTintList = ColorStateList.valueOf(palette.accent)
                minHeight = dp(48)
                isEnabled = post.enabled && tile.selectable
                setOnClickListener {
                    post.selection.set(listOf(tile), isChecked)
                    refresh()
                }
            }
            checks[tile] = check
            cell.addView(check)
            strip.addView(cell, LayoutParams(dp(144), LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(8) })
        }
        refresh()
    }

    private fun refresh() {
        val n = post.selection.picked(post.tiles).size
        count.text = QuickShareText.picked(n, available)
        bulk.text = if (n == available) QuickShareText.CLEAR_ALL else QuickShareText.SELECT_ALL
        checks.forEach { (tile, check) -> check.isChecked = post.selection.checked(tile) }
        canDownload(post.enabled && n > 0)
    }

    private fun picture(tile: PostTile, name: String): View {
        val frame = FrameLayout(context)
        frame.setBackgroundColor(palette.raised)
        val image = ImageView(context).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
        frame.addView(image)
        val fallback = TextView(context).apply {
            text = QuickShareText.NO_PREVIEW
            gravity = Gravity.CENTER
            setTextColor(palette.muted)
        }
        frame.addView(fallback)
        if (!tile.photo) {
            val play = IconView(context, Icon.PLAY, palette.onAccent, dp(28))
            play.setBackgroundColor(palette.accent)
            frame.addView(play, FrameLayout.LayoutParams(dp(28), dp(28), Gravity.TOP or Gravity.END))
        }
        val link = tile.preview ?: return frame
        if (post.enabled) pictures[frame] = PreviewCell<Bitmap>(link) { bitmap ->
            if (bitmap == null) {
                // Both the drawable and the enlargement listener can keep the bitmap alive.
                image.setImageDrawable(null)
                frame.setOnClickListener(null)
                frame.isClickable = false
                frame.isFocusable = false
                frame.contentDescription = null
                fallback.visibility = VISIBLE
            } else {
                fallback.visibility = GONE
                image.setImageBitmap(bitmap)
                frame.contentDescription = QuickShareText.enlarge(name)
                frame.isFocusable = true
                frame.setOnClickListener {
                    val full = ImageView(context).apply {
                        adjustViewBounds = true
                        scaleType = ImageView.ScaleType.FIT_CENTER
                        setImageBitmap(bitmap)
                        minimumHeight = dp(240)
                    }
                    dialog = AlertDialog.Builder(context).setTitle(name).setView(full)
                        .setPositiveButton(QuickShareText.CLOSE, null)
                        .setOnDismissListener { closed -> if (dialog === closed) dialog = null }
                        .show()
                }
            }
        }
        return frame
    }

    private fun loadVisible() {
        if (!isAttachedToWindow) return
        val bounds = Rect()
        post.previews.show(pictures.mapNotNull { (cell, preview) ->
            if (cell.getLocalVisibleRect(bounds)) preview else null
        })
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        viewTreeObserver.addOnScrollChangedListener(scroll)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        loadVisible()
    }

    override fun onDetachedFromWindow() {
        viewTreeObserver.removeOnScrollChangedListener(scroll)
        post.previews.show(emptyList())
        dialog?.dismiss()
        dialog = null
        super.onDetachedFromWindow()
    }
}
