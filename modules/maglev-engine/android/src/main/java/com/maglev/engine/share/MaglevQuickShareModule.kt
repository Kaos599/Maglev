package com.maglev.engine.share

import android.content.Intent
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.maglev.engine.host.emitJsEvent
import com.maglev.engine.host.toJsValue

/**
 * Lets the app open its own quick share card for a link (the clipboard chip on Home). The card gets
 * the same ACTION_SEND text a share from another app carries. Registered by MaglevEnginePackage.
 */
class MaglevQuickShareModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName(): String = "MaglevQuickShare"

    override fun initialize() {
        // The card runs in this process but is not a module, so it reaches the live module through a static emitter.
        emitter = { name, body -> reactApplicationContext.emitJsEvent(name, body) }
    }

    override fun invalidate() {
        emitter = null
    }

    // The link the share card left for the app, once (see ShareHandoff). Null when none is waiting.
    // startUp is true for the start-up take (reads the disk and sweeps old copies) and false for a take while running.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun takePendingShare(startUp: Boolean): WritableMap? =
        reactApplicationContext.let { ShareHandoff.take(it, startUp)?.let { m -> toJsValue(m) as WritableMap } }

    // Clears the entry without reading it (a newer link arrived another way). No trusted mark is recorded.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun dropPendingShare(): Boolean {
        ShareHandoff.drop(reactApplicationContext)
        return true
    }

    // Settings › Browser › Open links from other apps: switches the manifest alias that makes Maglev a browser.
    // True when the state now matches. A failure never crashes the app: the screen puts the switch back.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun setOpenLinks(on: Boolean): Boolean = OpenLinks.set(reactApplicationContext, on)

    // { on, isDefault }: whether the alias answers links and whether Maglev is the default browser.
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun openLinksState(): WritableMap? = OpenLinks.state(reactApplicationContext)?.let { toJsValue(it) as WritableMap }

    // NativeEventEmitter requires both of these; the card's event goes out through emitJsEvent.
    @ReactMethod
    fun addListener(eventName: String) = Unit

    @ReactMethod
    fun removeListeners(count: Int) = Unit

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun open(url: String): Boolean {
        val activity = reactApplicationContext.currentActivity
        val context = activity ?: reactApplicationContext
        val i = Intent(Intent.ACTION_SEND).apply {
            setClass(context, QuickShareActivity::class.java)
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, url)
            if (activity == null) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            context.startActivity(i)
            true
        } catch (e: Exception) {
            false
        }
    }

    companion object {
        @Volatile private var emitter: ((String, Map<String, Any?>) -> Unit)? = null

        /** Tells JS something is waiting in [ShareHandoff]. Does nothing when no module instance is alive. */
        fun notifyWaiting() {
            try {
                emitter?.invoke("onShareWaiting", emptyMap())
            } catch (e: Throwable) {
                // JS may be shutting down; the next take still finds the entry.
            }
        }
    }
}
