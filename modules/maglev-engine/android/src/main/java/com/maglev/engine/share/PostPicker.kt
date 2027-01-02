package com.maglev.engine.share

import android.app.Dialog
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.CheckBox
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.PathParser
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.LinearSmoothScroller
import androidx.recyclerview.widget.PagerSnapHelper
import androidx.recyclerview.widget.RecyclerView
import com.maglev.engine.R
import com.maglev.engine.text
import kotlin.math.abs

class PostChoices(
    val tiles: List<PostTile>,
    val selection: PostSelection,
    val place: PostPlace,
    val enabled: Boolean,
    val previews: PostPreviews<Bitmap>,
)

/** These are drawn as plain text or pictures, so a screen reader is told what they are and what a tap does. */
private fun View.spokenAs(type: String, tap: String? = null) {
    accessibilityDelegate = object : View.AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
            super.onInitializeAccessibilityNodeInfo(host, info)
            info.className = type
            if (tap != null && host.isClickable) {
                info.addAction(AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, tap))
            }
        }
    }
}

private const val BUTTON = "android.widget.Button"

/** Pictures the person left out are drawn faint. */
private const val LEFT_OUT = 0.35f
private const val DISABLED = 0.5f

/** The card's side margin. The carousel runs through it to the card's edge, so the next picture peeks in. */
internal const val CARD_SIDE = 16
/** What a page of the carousel leaves of the width, for the pictures before and after it. */
private const val PEEK = 72
private const val CAROUSEL_HEIGHT = 316
private const val LEAST_HEIGHT = 120
private const val SMALL = 48
private const val ACROSS = 3

private enum class Shape { PAGE, SQUARE, SMALL }

/**
 * The pictures of a post: one whole picture at a time with a row of small ones to jump, or an album of three in a row.
 * [PostChoices.selection] and [PostChoices.place] hold the ticks and the place, so both views and a redrawn card agree.
 * Views are recycled and only previews on screen are asked for: a post can have 500 items. [still] is reduced motion.
 */
class PostPicker(
    context: Context,
    private val palette: CardPalette,
    private val post: PostChoices,
    private val still: Boolean,
) : LinearLayout(context) {
    private fun dp(n: Int) = (resources.displayMetrics.density * n).toInt()

    /** Told after every change whether anything is picked, so Download can follow. */
    var onPicked: (Boolean) -> Unit = {}

    private val names = tileNames(post.tiles)
    private val available = post.tiles.count { it.selectable }
    private var ready = post.enabled
    private var current = post.place.index(post.tiles)
    private val main = Handler(Looper.getMainLooper())
    private val loading = Runnable { loadNear() }

    private val pages = row(Shape.PAGE)
    private val small = row(Shape.SMALL)
    private val album = RecyclerView(context).apply {
        layoutManager = GridLayoutManager(context, ACROSS)
        prepare(Shape.SQUARE)
    }
    /** Holds the carousel or the album. The card gives it the room that is left ([CardScroll]). */
    val pictures = PictureArea(context, dp(LEAST_HEIGHT), ::wantedHeight)
    private val count = label("", 14f, palette.text)
    private val bulk = label("", 14f, palette.accent, bold = true)
    private val toAlbum = IconView(context, Icon.GRID, palette.muted, dp(24))
    private val toPages = IconView(context, Icon.IMAGE, palette.muted, dp(24))
    private val switchView = FrameLayout(context)

    private var dialog: Dialog? = null
    private var whole: PreviewCell<Bitmap>? = null

    init {
        orientation = VERTICAL
        pictures.addView(pages, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        pictures.addView(album, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        addView(pictures, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        addView(small, LayoutParams(LayoutParams.MATCH_PARENT, dp(SMALL)).apply { topMargin = dp(10) })
        addView(bar(), LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(6) })

        if (still) snapWithoutMotion() else PagerSnapHelper().attachToRecyclerView(pages)
        pages.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(view: RecyclerView, dx: Int, dy: Int) {
                // A layout reports a scroll of nothing: only a real one moves the place.
                if (dx != 0) standAt(nearestPage(), smooth = !still)
                loadSoon()
            }
        })
        small.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(view: RecyclerView, dx: Int, dy: Int) = loadSoon()
        })
        album.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(view: RecyclerView, dx: Int, dy: Int) {
                if (dy != 0) {
                    val rows = album.layoutManager as GridLayoutManager
                    val first = rows.findFirstCompletelyVisibleItemPosition().takeIf { it >= 0 } ?: rows.findFirstVisibleItemPosition()
                    if (first >= 0) standAt(placeInAlbum(current, first, rows.findLastVisibleItemPosition()), smooth = false)
                }
                loadSoon()
            }
        })
        // Turning the phone changes what a picture is scaled to and where the place sits.
        pictures.addOnLayoutChangeListener { _, left, _, right, _, oldLeft, _, oldRight, _ ->
            val before = oldRight - oldLeft
            if (right - left != before) main.post {
                if (before > 0) for (list in listOf(pages, small, album)) list.adapter?.notifyDataSetChanged()
                putAtPlace()
            }
        }
        showView()
        refresh()
    }

    /** True while [choices] is the same post, so the card can keep this view, its place and its pictures over a redraw. */
    fun shows(choices: PostChoices) = choices.selection === post.selection && choices.tiles == post.tiles

    /** Off while the download starts: the pictures stay, nothing can be changed. */
    fun setReady(on: Boolean) {
        ready = on
        refresh()
    }

    // region the two views

    private fun row(shape: Shape) = RecyclerView(context).apply {
        layoutManager = LinearLayoutManager(context, LinearLayoutManager.HORIZONTAL, false)
        prepare(shape)
    }

    private fun RecyclerView.prepare(shape: Shape) {
        // The items carry the rest of the margin on both sides.
        val side = dp(CARD_SIDE) - margin(shape)
        setPadding(side, 0, side, 0)
        clipToPadding = false
        overScrollMode = View.OVER_SCROLL_NEVER
        itemAnimator = null
        setHasFixedSize(true)
        // It would take the first focus of the card for itself and scroll there. Its pictures and ticks still take focus.
        isFocusable = false
        isFocusableInTouchMode = false
        adapter = Tiles(shape)
    }

    private fun margin(shape: Shape) = if (shape == Shape.PAGE) dp(4) else dp(3)

    private fun wantedHeight(width: Int): Int {
        if (!post.place.album(post.tiles.size)) return dp(CAROUSEL_HEIGHT)
        val rows = (post.tiles.size + ACROSS - 1) / ACROSS
        // A width that doesn't divide by three makes some squares a pixel larger, and a row is as tall as its largest.
        return rows * ((width - 2 * (dp(CARD_SIDE) - margin(Shape.SQUARE)) + ACROSS - 1) / ACROSS)
    }

    private fun squareSide(width: Int): Int {
        val gap = margin(Shape.SQUARE)
        return maxOf(1, (width - 2 * (dp(CARD_SIDE) - gap)) / ACROSS - 2 * gap)
    }

    private fun showView() {
        val asAlbum = post.place.album(post.tiles.size)
        album.visibility = if (asAlbum) VISIBLE else GONE
        pages.visibility = if (asAlbum) GONE else VISIBLE
        small.visibility = if (asAlbum) GONE else VISIBLE
        toAlbum.visibility = if (asAlbum) GONE else VISIBLE
        toPages.visibility = if (asAlbum) VISIBLE else GONE
        switchView.contentDescription = if (asAlbum) QuickShareText.SHOW_ONE_BY_ONE else QuickShareText.SHOW_ALBUM
        pictures.requestLayout()
        putAtPlace()
        loadSoon()
    }

    private fun putAtPlace() {
        if (post.place.album(post.tiles.size)) {
            (album.layoutManager as GridLayoutManager).scrollToPositionWithOffset(current, 0)
        } else {
            centre(pages, current, smooth = false)
            centre(small, current, smooth = false)
        }
    }

    /** The page in the middle: where the carousel is. */
    private fun nearestPage(): Int {
        val middle = pages.width / 2
        val page = (0 until pages.childCount).map { pages.getChildAt(it) }.minByOrNull { abs((it.left + it.right) / 2 - middle) }
        return (page as? TileView)?.index ?: current
    }

    private fun standAt(index: Int, smooth: Boolean) {
        if (index == current || index !in post.tiles.indices) return
        current = index
        post.place.at(post.tiles[index])
        eachTile(small) { it.paint() }
        if (small.visibility == VISIBLE) centre(small, index, smooth)
    }

    /** Brings the carousel to [index]. Far away or with reduced motion it is simply there. */
    private fun jump(index: Int) {
        val smooth = !still && abs(index - current) <= 3
        if (!smooth) standAt(index, smooth = false)
        centre(pages, index, smooth)
        loadSoon()
    }

    private fun centre(list: RecyclerView, index: Int, smooth: Boolean) {
        val line = list.layoutManager as LinearLayoutManager
        if (smooth) {
            line.startSmoothScroll(object : LinearSmoothScroller(context) {
                override fun calculateDtToFit(viewStart: Int, viewEnd: Int, boxStart: Int, boxEnd: Int, snapPreference: Int) =
                    (boxStart + boxEnd) / 2 - (viewStart + viewEnd) / 2
            }.apply { targetPosition = index })
            return
        }
        list.stopScroll()
        // The lists are as wide as the picture area, which is always laid out. One that was hidden still has an old width or none.
        val item = if (list === pages) pictures.width - dp(PEEK) else dp(SMALL)
        line.scrollToPositionWithOffset(index, (pictures.width - item) / 2 - dp(CARD_SIDE))
    }

    /** Reduced motion: a swipe ends on the next picture at once, with no settling run. */
    private fun snapWithoutMotion() {
        var from = current
        pages.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrollStateChanged(view: RecyclerView, state: Int) {
                if (state == RecyclerView.SCROLL_STATE_DRAGGING) from = current
                if (state == RecyclerView.SCROLL_STATE_IDLE) centre(pages, current, smooth = false)
            }
        })
        pages.onFlingListener = object : RecyclerView.OnFlingListener() {
            override fun onFling(velocityX: Int, velocityY: Int): Boolean {
                val onward = (velocityX > 0) != (pages.layoutDirection == LAYOUT_DIRECTION_RTL)
                jump((if (onward) from + 1 else from - 1).coerceIn(post.tiles.indices))
                return true
            }
        }
    }

    // endregion

    // region the line below

    private fun bar(): View {
        val line = LinearLayout(context)
        line.orientation = HORIZONTAL
        line.gravity = Gravity.CENTER_VERTICAL
        line.minimumHeight = dp(48)
        // The icon lines up with the card's margin, its touch area reaches 12dp further.
        line.setPaddingRelative(dp(CARD_SIDE), 0, dp(CARD_SIDE - 12), 0)
        count.fontFeatureSettings = "tnum"
        count.accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
        line.addView(count, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        bulk.gravity = Gravity.CENTER
        bulk.minHeight = dp(48)
        bulk.setPadding(dp(8), 0, dp(8), 0)
        bulk.foreground = feedback(8)
        bulk.isFocusable = true
        bulk.spokenAs(BUTTON)
        bulk.setOnClickListener {
            post.selection.set(post.tiles, post.selection.picked(post.tiles).size != available)
            refresh()
        }
        line.addView(bulk)
        val middle = FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER)
        switchView.addView(toAlbum, middle)
        switchView.addView(toPages, FrameLayout.LayoutParams(middle))
        switchView.foreground = feedback(8)
        switchView.isFocusable = true
        switchView.spokenAs(BUTTON)
        switchView.setOnClickListener {
            pages.stopScroll()
            album.stopScroll()
            post.place.switchView(post.tiles.size)
            showView()
        }
        line.addView(switchView, LayoutParams(dp(48), dp(48)))
        return line
    }

    private fun refresh() {
        val n = post.selection.picked(post.tiles).size
        val said = QuickShareText.picked(n, available)
        if (count.text.toString() != said) count.text = said
        bulk.text = if (n == available) QuickShareText.CLEAR_ALL else QuickShareText.SELECT_ALL
        bulk.isEnabled = ready && available > 0
        switchView.isEnabled = ready
        for (button in listOf(bulk, switchView)) button.alpha = if (button.isEnabled) 1f else DISABLED
        for (list in listOf(pages, small, album)) eachTile(list) { it.paint() }
        onPicked(ready && n > 0)
    }

    private fun eachTile(list: RecyclerView, act: (TileView) -> Unit) {
        for (i in 0 until list.childCount) (list.getChildAt(i) as? TileView)?.let(act)
    }

    // endregion

    // region one picture

    private inner class Holder(val tile: TileView) : RecyclerView.ViewHolder(tile)

    private inner class Tiles(private val shape: Shape) : RecyclerView.Adapter<Holder>() {
        override fun getItemCount() = post.tiles.size
        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) = Holder(TileView(shape))
        override fun onBindViewHolder(holder: Holder, position: Int) = holder.tile.bind(position)
        override fun onViewRecycled(holder: Holder) = holder.tile.free()
        override fun onViewAttachedToWindow(holder: Holder) {
            // A view can come back without being bound again, after ticks or the place changed.
            holder.tile.paint()
            loadSoon()
        }
    }

    /** The size a preview is kept at, so a picture never holds more memory than it shows. */
    private fun box(shape: Shape): PreviewBox = when (shape) {
        Shape.PAGE -> PreviewBox(maxOf(1, pages.width - dp(PEEK)), dp(CAROUSEL_HEIGHT), false)
        Shape.SQUARE -> squareSide(album.width).let { PreviewBox(it, it, true) }
        Shape.SMALL -> PreviewBox(dp(SMALL), dp(SMALL), true)
    }

    private inner class TileView(private val shape: Shape) : FrameLayout(context) {
        var index = 0
            private set
        var preview: PreviewCell<Bitmap>? = null
            private set
        var shown: Bitmap? = null
            private set
        private val image = ImageView(context).apply {
            scaleType = if (shape == Shape.PAGE) ImageView.ScaleType.FIT_CENTER else ImageView.ScaleType.CENTER_CROP
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        private val note = NoteView(shape)
        private val play = FrameLayout(context)
        private val number = label("", 13f, palette.text)
        /** Takes the taps, under the tick. */
        private val taps = View(context)
        private val tick = if (shape == Shape.SMALL) null else TickBox(context, palette)
        private val mark = FrameLayout(context)
        private val outline = View(context)

        init {
            val round = if (shape == Shape.PAGE) 12 else 8
            background = GradientDrawable().apply { setColor(palette.raised); cornerRadius = dp(round).toFloat() }
            clipToOutline = true
            val m = margin(shape)
            layoutParams = RecyclerView.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                if (shape == Shape.SQUARE) ViewGroup.LayoutParams.WRAP_CONTENT else ViewGroup.LayoutParams.MATCH_PARENT,
            ).apply { setMargins(m, if (shape == Shape.SQUARE) m else 0, m, if (shape == Shape.SQUARE) m else 0) }
            val all = ViewGroup.LayoutParams.MATCH_PARENT
            val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
            addView(image, FrameLayout.LayoutParams(all, all))
            addView(note, FrameLayout.LayoutParams(all, wrap, Gravity.CENTER))
            if (shape != Shape.SMALL) {
                play.background = overPicture()
                play.addView(IconView(context, Icon.PLAY, palette.text, dp(18)), FrameLayout.LayoutParams(dp(18), dp(18), Gravity.CENTER))
                val edge = if (shape == Shape.PAGE) dp(10) else dp(6)
                addView(play, FrameLayout.LayoutParams(dp(26), dp(26), Gravity.TOP or Gravity.START).apply { topMargin = edge; marginStart = edge })
            }
            if (shape == Shape.PAGE) {
                number.fontFeatureSettings = "tnum"
                // Digits alone would take a right-to-left phone's direction and read "4 / 2".
                number.textDirection = TEXT_DIRECTION_LTR
                number.background = overPicture()
                number.setPadding(dp(8), dp(3), dp(8), dp(3))
                number.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
                addView(number, FrameLayout.LayoutParams(wrap, wrap, Gravity.BOTTOM or Gravity.START).apply { bottomMargin = dp(10); marginStart = dp(10) })
            }
            taps.foreground = feedback(round)
            taps.isFocusable = true
            taps.spokenAs(if (shape == Shape.SMALL) BUTTON else "android.widget.ImageView", if (shape == Shape.SMALL) null else QuickShareText.ENLARGE)
            taps.setOnClickListener { if (shape == Shape.SMALL) jump(index) else showWhole(index) }
            addView(taps, FrameLayout.LayoutParams(all, all))
            tick?.let { box ->
                box.foreground = feedback(8)
                box.setOnClickListener {
                    post.selection.set(listOf(post.tiles[index]), box.isChecked)
                    refresh()
                }
                addView(box, FrameLayout.LayoutParams(dp(48), dp(48), Gravity.TOP or Gravity.END))
            }
            if (shape == Shape.SMALL) {
                mark.background = GradientDrawable().apply { setColor(palette.accent); cornerRadius = dp(4).toFloat() }
                mark.addView(IconView(context, Icon.CHECK, palette.onAccent, dp(12)), FrameLayout.LayoutParams(dp(12), dp(12), Gravity.CENTER))
                addView(mark, FrameLayout.LayoutParams(dp(16), dp(16), Gravity.BOTTOM or Gravity.END).apply { bottomMargin = dp(3); marginEnd = dp(3) })
                outline.background = GradientDrawable().apply { setStroke(dp(2), palette.accent); cornerRadius = dp(round).toFloat() }
                addView(outline, FrameLayout.LayoutParams(all, all))
            }
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            fun exactly(size: Int) = MeasureSpec.makeMeasureSpec(maxOf(0, size), MeasureSpec.EXACTLY)
            val given = MeasureSpec.getSize(widthMeasureSpec)
            when (shape) {
                // The list measures an item as wide as itself without its two margins; a page leaves the rest of [PEEK] free.
                Shape.PAGE -> super.onMeasure(exactly(given - dp(PEEK - 2 * CARD_SIDE)), heightMeasureSpec)
                Shape.SQUARE -> super.onMeasure(exactly(given), exactly(given))
                Shape.SMALL -> super.onMeasure(exactly(dp(SMALL)), exactly(dp(SMALL)))
            }
        }

        fun bind(at: Int) {
            free()
            index = at
            val tile = post.tiles[at]
            preview = (if (shape == Shape.PAGE) tile.whole else tile.preview)?.let { cellOf(it, tile.preview) }
            paint()
        }

        /** A load can end after this view took another item, before [loadNear] says so. Its picture is then dropped. */
        private fun cellOf(link: String, spare: String?): PreviewCell<Bitmap> {
            lateinit var cell: PreviewCell<Bitmap>
            cell = PreviewCell(link, box(shape), spare) { if (preview === cell) put(it) }
            return cell
        }

        fun free() {
            preview = null
            put(null)
        }

        private fun put(bitmap: Bitmap?) {
            shown = bitmap
            if (bitmap == null) image.setImageDrawable(null) else image.setImageBitmap(bitmap)
            paintNote()
        }

        private fun paintNote() {
            val tile = post.tiles[index]
            note.show(QuickShareText.UNKNOWN_VIDEO.takeIf { !tile.selectable }, missing = shown == null && preview?.failed != false)
        }

        fun paint() {
            val tile = post.tiles[index]
            val name = names[index]
            val picked = post.selection.checked(tile)
            image.alpha = if (picked) 1f else LEFT_OUT
            play.visibility = if (tile.photo) GONE else VISIBLE
            number.text = QuickShareText.place(index + 1, post.tiles.size)
            taps.contentDescription = when {
                shape == Shape.SMALL -> QuickShareText.showItem(name)
                !tile.selectable -> text(R.string.maglev_share_picker_unavailable_accessibility, name)
                else -> QuickShareText.pictureState(name, picked)
            }
            taps.isSelected = shape == Shape.SMALL && index == current
            outline.visibility = if (index == current) VISIBLE else GONE
            mark.visibility = if (picked) VISIBLE else GONE
            tick?.let {
                it.contentDescription = if (tile.selectable) name else text(R.string.maglev_share_picker_unavailable_accessibility, name)
                it.isEnabled = ready && tile.selectable
                it.alpha = if (it.isEnabled) 1f else DISABLED
                if (it.isChecked != picked) it.isChecked = picked
            }
            paintNote()
        }
    }

    /** "No preview" with its icon, or why the item can't be saved. Over a picture the words get a plate to stay readable. */
    private inner class NoteView(private val shape: Shape?) : LinearLayout(context) {
        private val icon = IconView(context, Icon.IMAGE, palette.muted, dp(24))
        private val words = label("", 14f, palette.muted)

        init {
            orientation = VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            addView(icon, LayoutParams(dp(24), dp(24)))
            words.gravity = Gravity.CENTER
            words.setPadding(dp(6), dp(4), dp(6), dp(4))
            if (shape == Shape.SQUARE) {
                // A square is about 100dp wide at any text size, so its words stop growing before they break apart. The
                // whole-screen view says the same at full size.
                val metrics = resources.displayMetrics
                val sp = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 12f, metrics)
                words.setTextSize(TypedValue.COMPLEX_UNIT_PX, minOf(sp, dp(14).toFloat()))
            }
            if (shape != Shape.SMALL) addView(words, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
        }

        fun show(reason: String?, missing: Boolean) {
            icon.visibility = if (missing) VISIBLE else GONE
            words.text = reason ?: QuickShareText.NO_PREVIEW
            words.setTextColor(if (reason != null) palette.text else palette.muted)
            words.background = if (missing) null else overPicture()
            visibility = if (missing || (reason != null && shape != Shape.SMALL)) VISIBLE else GONE
        }
    }

    /** What is written on a picture sits on a plate of the card's own colour, readable over any picture in every theme. */
    private fun overPicture() = GradientDrawable().apply { setColor(onPicture(palette)); cornerRadius = dp(6).toFloat() }

    /** A keyboard's focus ring, and a tint while a finger is down. */
    private fun feedback(round: Int): Drawable {
        fun shape(fill: Int, ring: Int) = GradientDrawable().apply {
            setColor(fill)
            if (ring != 0) setStroke(dp(2), ring)
            cornerRadius = dp(round).toFloat()
        }
        return StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_pressed), shape(ColorUtils.setAlphaComponent(palette.text, 0x1F), 0))
            addState(intArrayOf(android.R.attr.state_focused), shape(Color.TRANSPARENT, palette.cyan))
            addState(intArrayOf(), shape(Color.TRANSPARENT, 0))
        }
    }

    private fun label(text: String, sp: Float, color: Int, bold: Boolean = false) = TextView(context).apply {
        this.text = text
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
        setTextColor(color)
        typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        includeFontPadding = false
    }

    // endregion

    // region the whole screen

    /** One picture on the whole screen, in a window of its own: Back closes it first and the card stays. It shows [PostTile.whole], never the original. */
    private fun showWhole(index: Int) {
        if (!ready || dialog != null) return
        val tile = post.tiles[index]
        val name = names[index]
        val inView = if (album.visibility == VISIBLE) album else pages
        var seen: Bitmap? = null
        // The album's square is only the middle of the picture. If the whole one didn't come, it would pass for it.
        if (inView === pages) eachTile(pages) { if (it.index == index) seen = it.shown }
        if (inView === pages) jump(index) else standAt(index, smooth = false)

        val sheet = LinearLayout(context)
        sheet.orientation = VERTICAL
        sheet.setBackgroundColor(palette.card)
        val shown = Dialog(context, android.R.style.Theme_Translucent_NoTitleBar)

        val top = LinearLayout(context)
        top.gravity = Gravity.CENTER_VERTICAL
        top.setPaddingRelative(dp(CARD_SIDE), 0, dp(4), 0)
        top.addView(label(name, 15f, palette.text), LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        val close = FrameLayout(context)
        close.contentDescription = QuickShareText.CLOSE
        close.foreground = feedback(8)
        close.isFocusable = true
        close.spokenAs(BUTTON)
        close.addView(IconView(context, Icon.CLOSE, palette.text, dp(24)), FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER))
        close.setOnClickListener { shown.dismiss() }
        top.addView(close, LayoutParams(dp(48), dp(48)))
        sheet.addView(top, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))

        val middle = FrameLayout(context)
        val image = ImageView(context)
        image.scaleType = ImageView.ScaleType.FIT_CENTER
        seen?.let { image.setImageBitmap(it) }
        val note = NoteView(null)
        middle.addView(image, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        middle.addView(note, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        sheet.addView(middle, LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f))

        val button = label("", 15f, palette.text, bold = true)
        button.gravity = Gravity.CENTER
        button.minHeight = dp(48)
        button.setPadding(dp(12), dp(8), dp(12), dp(8))
        button.background = GradientDrawable().apply { setStroke(dp(1), palette.border); cornerRadius = dp(10).toFloat() }
        button.foreground = feedback(10)
        button.spokenAs(BUTTON)
        button.accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
        fun write() {
            val picked = post.selection.checked(tile)
            image.contentDescription = if (tile.selectable) QuickShareText.pictureState(name, picked) else text(R.string.maglev_share_picker_unavailable_accessibility, name)
            button.text = when {
                !tile.selectable -> QuickShareText.UNKNOWN_VIDEO
                picked -> QuickShareText.DONT_SAVE_THIS
                else -> QuickShareText.PICK_THIS
            }
        }
        write()
        if (tile.selectable) {
            button.isFocusable = true
            button.setOnClickListener {
                post.selection.set(listOf(tile), !post.selection.checked(tile))
                write()
                refresh()
            }
        } else {
            button.isEnabled = false
        }
        sheet.addView(button, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { setMargins(dp(CARD_SIDE), dp(10), dp(CARD_SIDE), dp(CARD_SIDE)) })

        // The carousel's copy stands in until the sharper one is here, and stays when that one doesn't come. Only without it is
        // the small picture asked for instead.
        val screen = resources.displayMetrics
        val cell = tile.whole?.let { link ->
            PreviewCell<Bitmap>(link, PreviewBox(screen.widthPixels, screen.heightPixels, false), spare = if (seen == null) tile.preview else null) { bitmap ->
                if (bitmap != null) image.setImageBitmap(bitmap)
                note.show(null, missing = bitmap == null && image.drawable == null)
            }
        }
        note.show(null, missing = cell == null)

        ViewCompat.setOnApplyWindowInsetsListener(sheet) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        shown.setTitle(name)
        shown.setContentView(sheet, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        shown.window?.let { fillScreen(it, sheet) }
        shown.setOnDismissListener {
            image.setImageDrawable(null)
            if (dialog === shown) {
                dialog = null
                whole = null
            }
            loadSoon()
        }
        dialog = shown
        whole = cell
        shown.show()
        loadSoon()
    }

    @Suppress("DEPRECATION") // From Android 15 on the bars are always see-through and these two colours change nothing.
    private fun fillScreen(window: Window, content: View) {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        window.setWindowAnimations(0)
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        window.statusBarColor = Color.TRANSPARENT
        val light = ColorUtils.calculateLuminance(palette.card) > 0.5
        val bars = WindowCompat.getInsetsController(window, content)
        bars.isAppearanceLightStatusBars = light
        // Before Android 8 the buttons are always white, so their bar stays black.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            window.navigationBarColor = palette.card
            bars.isAppearanceLightNavigationBars = light
        }
    }

    // endregion

    // region previews

    private fun loadSoon() {
        main.removeCallbacks(loading)
        main.post(loading)
    }

    private fun loadNear() {
        if (!isAttachedToWindow) return
        fun near(list: RecyclerView): Map<Int, PreviewCell<Bitmap>> {
            val cells = LinkedHashMap<Int, PreviewCell<Bitmap>>()
            if (list.visibility == VISIBLE) eachTile(list) { tile -> tile.preview?.let { cells[tile.index] = it } }
            return cells
        }
        post.previews.show(previewsNear(whole, near(if (album.visibility == VISIBLE) album else pages), near(small), current))
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        loadSoon()
    }

    override fun onDetachedFromWindow() {
        main.removeCallbacks(loading)
        dialog?.dismiss()
        // A redraw takes the picker off the card and puts it back at once; only one that stays off lets its pictures go.
        main.post { if (!isAttachedToWindow) post.previews.show(emptyList()) }
        super.onDetachedFromWindow()
    }

    // endregion
}

private fun onPicture(palette: CardPalette) = ColorUtils.setAlphaComponent(palette.card, 0xD9)

/** The tick in a picture's corner: a check box with a 48dp touch area, drawn as a small square that shows on any picture. */
private class TickBox(context: Context, private val palette: CardPalette) : CheckBox(context) {
    private val unit = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val check = PathParser.createPathFromPathData(Icon.CHECK.path)

    init {
        buttonDrawable = null
        background = null
    }

    override fun setChecked(checked: Boolean) {
        super.setChecked(checked)
        // Without a button drawable the state change alone draws nothing.
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val side = 28 * unit
        val line = 2 * unit
        val x = (width - side) / 2
        val y = (height - side) / 2
        paint.style = Paint.Style.FILL
        paint.isAntiAlias = true
        paint.color = if (isChecked) palette.accent else onPicture(palette)
        canvas.drawRoundRect(x, y, x + side, y + side, 8 * unit, 8 * unit, paint)
        if (!isChecked) {
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = line
            paint.color = palette.text
            canvas.drawRoundRect(x + line / 2, y + line / 2, x + side - line / 2, y + side - line / 2, 7 * unit, 7 * unit, paint)
            return
        }
        paint.isAntiAlias = false
        paint.color = palette.onAccent
        canvas.save()
        canvas.translate(x + 4 * unit, y + 4 * unit)
        canvas.scale(20 * unit / 24f, 20 * unit / 24f)
        canvas.drawPath(check, paint)
        canvas.restore()
    }
}

/**
 * The part of the card that gives way first. It is as tall as [wants] says for its width, as long as [room] allows, and never
 * under [least], where the card scrolls instead. With no [room] yet it takes no height and measures none of its pictures.
 */
class PictureArea(context: Context, private val least: Int, private val wants: (Int) -> Int) : FrameLayout(context) {
    var room: Int? = null

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        val free = room ?: return setMeasuredDimension(width, 0)
        val height = pictureHeight(wants(width), free, least)
        super.onMeasure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
    }
}

/** Everything else on the card comes first; what is left is the pictures', but never so little that they can't be seen. */
internal fun pictureHeight(wanted: Int, room: Int, least: Int): Int = minOf(wanted, maxOf(room, least))

/** The card's scrolling part. It measures everything around the pictures first and gives them the height that is left. */
class CardScroll(context: Context) : ScrollView(context) {
    var pictures: PictureArea? = null

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val area = pictures ?: return super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        area.room = null
        measureAgain(area)
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        val most = if (MeasureSpec.getMode(heightMeasureSpec) == MeasureSpec.UNSPECIFIED) resources.displayMetrics.heightPixels else MeasureSpec.getSize(heightMeasureSpec)
        area.room = most - (getChildAt(0)?.measuredHeight ?: 0)
        measureAgain(area)
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    /** Every view between here and [area] would otherwise answer from the last measure, as its own limits did not change. */
    private fun measureAgain(area: View) {
        var view: View? = area
        while (view != null && view !== this) {
            view.forceLayout()
            view = view.parent as? View
        }
    }
}
