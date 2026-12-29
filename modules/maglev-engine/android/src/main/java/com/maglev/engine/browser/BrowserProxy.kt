package com.maglev.engine.browser

import android.os.Handler
import android.os.Looper
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import java.util.concurrent.Executor

/** ProxyController applies to the entire WebView process. Only acknowledge the change after Chromium has applied it.
 * https://developer.android.com/reference/androidx/webkit/ProxyController
 */
internal object BrowserProxy {
    fun configure(address: String?, done: (Boolean) -> Unit) {
        Handler(Looper.getMainLooper()).post {
            try {
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
                    done(address == null)
                } else {
                    val controller = ProxyController.getInstance()
                    val executor = Executor { it.run() }
                    if (address == null) {
                        controller.clearProxyOverride(executor) { done(true) }
                    } else {
                        require(address.startsWith("socks5://") && '@' !in address)
                        val config = ProxyConfig.Builder().addProxyRule(address)
                            .removeImplicitRules().build()
                        controller.setProxyOverride(config, executor) { done(true) }
                    }
                }
            } catch (_: Exception) {
                done(false)
            }
        }
    }
}
