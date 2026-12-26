package com.maglev.engine.videosites

/** Which entries of a list that filled storage may run again. */
internal object QueueRetryRules {
    fun full(result: String, blocked: Boolean): Boolean = !blocked && result != "added" && result != "duplicate"
}
