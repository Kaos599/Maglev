package com.maglev.engine.browser.passwords

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.ViewStructure
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.TextView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.WeakHashMap

/**
 * Goes around Maglev's own name and password boxes and decides what the phone's password app sees of them.
 *
 * With [site], it is what a web page is to Android: a node that carries the site's address, with the boxes inside, so the
 * app can offer that site's sign-in. The address belongs on "a container for a HTML document", so the text boxes stay
 * React Native's own (https://developer.android.com/reference/android/view/ViewStructure#setWebDomain(java.lang.String)).
 * Android passes on the scheme (from Android 9) and the host, never the port.
 *
 * Without [site], Android gets this view and nothing inside it. Marking the boxes unimportant is not enough: from
 * Android 14 a box that looks like a sign-in is described anyway. This view is marked important so that it is always the
 * one asked to describe what is inside: Android walks past an unimportant group to its children (populateChildrenForAutofill,
 * https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android14-release/core/java/android/view/ViewGroup.java).
 */
class PasswordBoxView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    var site: String? = null

    /** A password can be read on screen: no screenshots, no recording and no picture in the recent apps, for this window. */
    var secure: Boolean = false
        set(value) {
            field = value
            guardWindow()
        }

    /** The name must match Events(...) in PasswordBoxModulePart. */
    private val onWindowFocus by EventDispatcher<Map<String, Any?>>()

    /** The window this view keeps out of screenshots now. A dialog is a window of its own. */
    private var guarded: View? = null

    /**
     * React Native has already given this view and the boxes inside their places. Expo's base class is a horizontal
     * LinearLayout: left alone it puts the boxes side by side, and all but the first end up off the screen.
     */
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
        setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        guardWindow()
    }

    override fun onDetachedFromWindow() {
        letGo()
        super.onDetachedFromWindow()
    }

    /** Android calls this for the window the view is in. React Native tells its app state about the activity's window only. */
    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
        super.onWindowFocusChanged(hasWindowFocus)
        onWindowFocus(mapOf("focused" to hasWindowFocus))
        if (hasWindowFocus && site != null && onAndroid8) nameScreen()
    }

    /**
     * Android 8 tells the phone's password app only about windows that say which screen (activity) they belong to
     * (WindowManagerGlobal.getRootViews), and finds the boxes to fill in the same way. It notes that in a copy of a
     * dialog's settings (Dialog.show). React Native changes the settings right after it opened the dialog, and the
     * originals, which say nothing, take the copy's place: the app heard of a sign-in with no boxes. Android 9 makes no
     * copy. This runs before the boxes hear of the focus, which is when Android asks the app
     * (https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-8.0.0_r36/core/java/android/app/Dialog.java).
     */
    private fun nameScreen() {
        val params = rootView.layoutParams as? WindowManager.LayoutParams ?: return
        if (params.token == null) params.token = appContext.currentActivity?.window?.attributes?.token
    }

    /**
     * Android tells the phone's password app nothing of what is inside a view that wasn't laid out since it came into its
     * window, on every version: 8.0 leaves out the view itself, later ones what is in it. React Native lays a dialog out
     * before that, see [requestChildFocus], and afterwards only what changes its size or place. So the app was told the
     * site, but no boxes, unless something in here happened to move once the dialog was open
     * (dispatchProvideAutofillStructure,
     * https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-16.0.0_r1/core/java/android/view/ViewGroup.java#3652).
     */
    private fun layOutInPlace(view: View) {
        if (!view.isLaidOut) view.layout(view.left, view.top, view.right, view.bottom)
        if (view is ViewGroup) for (i in 0 until view.childCount) layOutInPlace(view.getChildAt(i))
    }

    /**
     * With the eye open a password is plain text to the keyboard, which may learn it as a word. Android calls this before
     * it tells the keyboard about the box (View.handleFocusGainInternal). The flag is there from Android 8, and it is a
     * request: it depends on the keyboard. React Native has no way to set it, and its "visible-password" keyboard takes
     * the text class away from a box, so the keyboard would no longer be told that it types text.
     *
     * The phone's password app is asked when the cursor comes into a box, but Android holds that back until the box has
     * been laid out since it came into its window (notifyEnterOrExitForAutoFillIfNeeded). React Native lays out what is
     * in a dialog before the dialog has a window, and not again, so the app was never asked there. Laying the box out
     * where it already is changes nothing on screen. This runs before Android looks (handleFocusGainInternal,
     * https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/core/java/android/view/View.java).
     */
    override fun requestChildFocus(child: View?, focused: View?) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focused is TextView) {
            focused.imeOptions = focused.imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
            if (site != null && !focused.isLaidOut) {
                focused.layout(focused.left, focused.top, focused.right, focused.bottom)
            }
        }
        super.requestChildFocus(child, focused)
    }

    private fun guardWindow() {
        if (!secure || !isAttachedToWindow) return letGo()
        if (guarded != null) return
        val root = rootView
        guarded = root
        val before = secureViews[root] ?: 0
        secureViews[root] = before + 1
        if (before == 0) setSecure(root, true)
    }

    private fun letGo() {
        val root = guarded ?: return
        guarded = null
        val left = (secureViews[root] ?: 1) - 1
        if (left > 0) {
            secureViews[root] = left
        } else {
            secureViews.remove(root)
            // The dots are drawn a frame after this. Until then a recording would still see the password.
            // One wait for each window, counted from the last time: an earlier one would end this one too soon.
            later.removeCallbacksAndMessages(root)
            later.postAtTime({ if (secureViews[root] == null) setSecure(root, false) }, root, SystemClock.uptimeMillis() + DOTS_DRAWN_MS)
        }
    }

    private fun setSecure(root: View, on: Boolean) {
        val flag = WindowManager.LayoutParams.FLAG_SECURE
        val window = appContext.currentActivity?.window
        if (window != null && window.decorView === root) {
            if (on) window.addFlags(flag) else window.clearFlags(flag)
            return
        }
        val params = root.layoutParams as? WindowManager.LayoutParams ?: return
        params.flags = if (on) params.flags or flag else params.flags and flag.inv()
        val windows = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
        // A dialog that is closing has already left the window manager, which then throws.
        runCatching { windows?.updateViewLayout(root, params) }
    }

    init {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_YES
    }

    override fun dispatchProvideAutofillStructure(structure: ViewStructure, flags: Int) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        if (site != null) layOutInPlace(this)
        if (site != null) {
            super.dispatchProvideAutofillStructure(structure, flags)
        } else {
            structure.setAutofillId(autofillId)
            structure.setClassName(View::class.java.name)
        }
    }

    override fun onProvideAutofillStructure(structure: ViewStructure, flags: Int) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        super.onProvideAutofillStructure(structure, flags)
        site?.let { structure.setWebDomain(it) }
    }

    private companion object {
        /** How many views keep each window secure. Main thread only. */
        val secureViews = WeakHashMap<View, Int>()

        val later = Handler(Looper.getMainLooper())

        const val DOTS_DRAWN_MS = 100L

        /** 8.0 and 8.1. */
        val onAndroid8 = Build.VERSION.SDK_INT in Build.VERSION_CODES.O..Build.VERSION_CODES.O_MR1
    }
}
