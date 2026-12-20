package com.maglev.engine.watch

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.maglev.engine.EngineHost
import com.maglev.engine.host.toJsValue
import com.maglev.engine.host.toKotlinMap

/**
 * The small native surface the watch background task needs: the network the job is running on,
 * and the notification. Registered by MaglevEnginePackage.
 */
class MaglevWatchModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    private val context: Context?
        get() = reactApplicationContext

    override fun getName(): String = "MaglevWatch"

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun getNetwork(): WritableMap {
        val c = context
        val value = if (c == null) {
            linkedMapOf("connected" to false, "unmetered" to false, "globalWifiOnly" to false)
        } else {
            networkOf(c)
        }
        return toJsValue(value) as WritableMap
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun notify(n: com.facebook.react.bridge.ReadableMap): Boolean {
        val c = context ?: return false
        return WatchNotifier.notify(c, n.toKotlinMap())
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun cancel(watchId: String): Boolean {
        context?.let { WatchNotifier.cancel(it, watchId) }
        return true
    }

    private fun networkOf(c: Context): Map<String, Any?> {
        val wifiOnly = c.getSharedPreferences(EngineHost.GOV_PREFS, Context.MODE_PRIVATE).getBoolean("wifiOnly", false)
        val cm = c.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val caps = try {
            cm?.getNetworkCapabilities(cm.activeNetwork)
        } catch (_: Exception) {
            null
        }
        val connected = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        val unmetered = connected && caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) == true
        return linkedMapOf("connected" to connected, "unmetered" to unmetered, "globalWifiOnly" to wifiOnly)
    }
}
