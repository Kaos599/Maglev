package com.maglev.engine.platform.webbrowser

import android.app.Activity
import android.content.Context
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * The web browser entry the TypeScript facade calls (`platform/webbrowser.ts`).
 *
 * It is a separate function so the engine module can declare it beside the other platform
 * groups without pushing `definition()` past the JVM's 64 KB method limit, the same reason the
 * clipboard and document picker groups live in their own files.
 *
 * AsyncFunction DSL: https://docs.expo.dev/modules/module-api/#asyncfunction
 */
internal fun ModuleDefinitionBuilder.webBrowserFunctions(context: () -> Context?, activity: () -> Activity?) {
    AsyncFunction("webBrowserOpen") { url: String, promise: Promise ->
        promise.resolve(WebBrowser.open(context(), activity(), url))
    }
}
