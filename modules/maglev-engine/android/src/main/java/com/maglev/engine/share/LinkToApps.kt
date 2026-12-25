package com.maglev.engine.share

import android.content.ComponentName
import android.content.Context
import android.content.Intent

/**
 * "Open in another app": hands a video link Maglev couldn't read to Android's share sheet. The link is all that goes
 * out: nothing from Maglev's browser or your account comes with it.
 */
object LinkToApps {
    const val OPENED = "opened"
    const val NO_APP = "noApp"
    const val FAILED = "failed"

    /**
     * Opens the share sheet for [url] without Maglev in it, or the link would come straight back here. When no other app
     * takes a shared link nothing opens and the answer is [NO_APP].
     * https://developer.android.com/reference/android/content/Intent#EXTRA_EXCLUDE_COMPONENTS
     */
    fun open(context: Context, url: String): String {
        val link = url.trim()
        if (!link.startsWith("https://", ignoreCase = true) && !link.startsWith("http://", ignoreCase = true)) return FAILED
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, link)
        return try {
            val takers = context.packageManager.queryIntentActivities(send, 0).mapNotNull { it.activityInfo }
            val (mine, others) = takers.partition { it.packageName == context.packageName }
            if (others.isEmpty()) return NO_APP
            val own = mine.map { ComponentName(it.packageName, it.name) }.toTypedArray()
            val chooser = Intent.createChooser(send, null)
                .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, own)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(chooser)
            OPENED
        } catch (_: RuntimeException) {
            FAILED
        }
    }
}
