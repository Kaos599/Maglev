package com.maglev.engine.browser.passwords

import android.content.Context
import android.os.Build
import android.view.View
import android.view.ViewStructure
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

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

    init {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_YES
    }

    override fun dispatchProvideAutofillStructure(structure: ViewStructure, flags: Int) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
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
}
