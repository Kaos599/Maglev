package com.maglev.engine.platform.webbrowser

import android.app.Activity
import android.content.Context
import com.maglev.engine.host.JsPromise

/**
 * The web browser entry the TypeScript facade calls (`platform/webbrowser.ts`).
 *
 * The module declares its ReactMethod; this class holds the work.
 */
internal class WebBrowserPart(
    private val context: () -> Context?,
    private val activity: () -> Activity?,
) {
    fun webBrowserOpen(url: String, promise: JsPromise) {
        promise.resolve(WebBrowser.open(context(), activity(), url))
    }
}
