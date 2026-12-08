package com.maglev.engine.platform.webbrowser

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * Opens a web address outside Maglev, in the browser the person uses.
 *
 * The build does not depend on `androidx.browser`, so this uses a plain `ACTION_VIEW` intent
 * rather than a Custom Tab: every Android browser answers it and nothing has to be added to the
 * build. A Custom Tab would only change the chrome around the page, not where it opens.
 */
internal object WebBrowser {

    /**
     * Asks the system to show [url]. Returns true when a browser took the link, false when there
     * is no screen to start it from, the link is not a web address, or no browser is installed.
     */
    fun open(context: Context?, activity: Activity?, url: String): Boolean {
        val uri = Uri.parse(url)
        // Only http(s): any other scheme could start whatever the link names, and this is for a web page.
        if (uri.scheme != "http" && uri.scheme != "https") return false
        val intent = Intent(Intent.ACTION_VIEW, uri)
        return try {
            when {
                activity != null -> activity.startActivity(intent)
                // A non-activity context needs its own task, or the system refuses the intent.
                context != null -> context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                else -> return false
            }
            true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }
}
