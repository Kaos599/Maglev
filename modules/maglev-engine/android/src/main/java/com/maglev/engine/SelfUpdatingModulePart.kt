package com.maglev.engine

import android.content.Context
import com.maglev.engine.host.JsPromise
import com.maglev.engine.lists.ListsUpdater
import com.maglev.engine.videosites.VideoSites
import kotlinx.coroutines.launch

/**
 * The module functions for the parts that update themselves (yt-dlp and the filter lists).
 *
 * The module declares one ReactMethod per function; this class holds the work.
 */
internal class SelfUpdatingPart(private val context: () -> Context?) {

    // The daily background filter list job: on or off. The job runs with Maglev closed and reads which lists are on
    // from FilterStore, which filtersConfigure keeps.
    fun listsConfigure(enabled: Boolean): Boolean {
        context()?.let { ListsUpdater.apply(it, enabled) }
        return true
    }

    // What Settings says about yt-dlp: `{ version, lastCheckAt, result, error, errorKind, builtIn }`, or null without a context.
    // Hashes the file once per change, so it runs off the main thread.
    fun videoSitesReport(promise: JsPromise) {
        val c = context()
        if (c == null) {
            promise.resolve(null)
        } else {
            EngineHost.ioScope.launch {
                promise.resolve(
                    try {
                        VideoSites.report(c)
                    } catch (t: Throwable) {
                        null
                    },
                )
            }
        }
    }
}
