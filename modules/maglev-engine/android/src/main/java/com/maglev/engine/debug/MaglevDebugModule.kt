package com.maglev.engine.debug

import android.content.Context
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.maglev.engine.host.JsPromise
import com.maglev.engine.host.emitJsEvent
import com.maglev.engine.host.toJsValue
import com.maglev.engine.util.Json

/**
 * The calls the debug hooks and the start-up notes need, in a module of their own: MaglevEngineModule's
 * method list is already long enough to keep them apart.
 *
 * Registered by MaglevEnginePackage.
 */
class MaglevDebugModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    private val context: Context?
        get() = reactApplicationContext

    override fun getName(): String = "MaglevDebug"

    override fun initialize() {
        DebugActions.toApp = { body -> reactApplicationContext.emitJsEvent("debugAction", body) }
        DebugActions.refreshApp = { reactApplicationContext.emitJsEvent("debugUiRefresh", emptyMap()) }
    }

    override fun invalidate() {
        DebugActions.toApp = null
        DebugActions.refreshApp = null
        DebugActions.appReady = false
    }

    // How much debugging this build carries (see PrDebugHooks.level): 0 in the released app. JS reads it once.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun debugLevel(): Int = context?.let { PrDebugHooks.level(it) } ?: 0

    // JS sends the screen state (on every change at level 2, when a dump asks at level 1); PrDebugHooks drops it at level 0.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun setUiTrace(json: String): Boolean {
        context?.let { PrDebugHooks.setUi(it, json) }
        return true
    }

    // JS sends its settings after a dump asked for the state; this also lets the waiting dump go on.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun setAppSettings(json: String): Boolean {
        context?.let { PrDebugHooks.setAppSettings(it, json) }
        return true
    }

    // JS says its action handler is listening, so a debug action is not sent into nothing.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun debugActionsReady(ready: Boolean): Boolean {
        DebugActions.appReady = ready && (context?.let { PrDebugHooks.enabled(it) } ?: false)
        return true
    }

    // "Test this download's connection" on a found file (ConnectionTest), pull request builds only. On a thread of its
    // own: four requests can take a minute and must not hold the module's queue.
    @ReactMethod
    fun testConnection(url: String, optionsJson: String, promise: Promise) {
        val p = JsPromise(promise)
        val c = context
        if (c == null) {
            p.resolve(Json.failure("ENGINE_UNAVAILABLE", "The app isn't ready"))
        } else {
            Thread({
                val out = try {
                    ConnectionTest.run(c, url, optionsJson)
                } catch (t: Throwable) {
                    Json.failure("INTERNAL", t.message ?: "The test failed")
                }
                p.resolve(out)
            }, "maglev-connection-test").start()
        }
    }

    // Notes the splash check (SplashWatchdog.kt) wrote, as a JSON array, once: JS puts them in the crash log. Every build.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun takeStartupNotes(): String = context?.let { com.maglev.engine.SplashNotes.take(it) } ?: "[]"

    // JS's answer to an action: ok, an error text, and a JSON object as text. Ignored outside pull request builds.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun debugActionDone(id: String, ok: Boolean, error: String?, resultJson: String?): Boolean {
        context?.let { if (PrDebugHooks.enabled(it)) DebugActions.finishFromApp(it, id, ok, error, resultJson) }
        return true
    }

    // NativeEventEmitter requires both of these; the debug events go out through emitJsEvent.
    @ReactMethod
    fun addListener(eventName: String) = Unit

    @ReactMethod
    fun removeListeners(count: Int) = Unit
}
