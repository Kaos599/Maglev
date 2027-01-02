package com.maglev.engine.service

/** Confined to engine polls. A restored finished row or a removed download cannot trigger shutdown. */
internal class AutoExit {
    private val armed = mutableSetOf<String>()
    private var fired = false

    fun reset() {
        armed.clear()
        fired = false
    }

    /** Observe activity even while delivery is blocked, then wait for a complete, idle snapshot. */
    fun observe(
        torrents: List<Map<String, Any?>>,
        downloads: List<Map<String, Any?>>,
        finished: (Map<String, Any?>) -> Boolean,
        blocked: () -> Boolean,
    ): Boolean {
        if (fired) return false
        val present = mutableSetOf<String>()
        var done = true
        for (row in torrents) {
            val id = row["id"] as? String ?: return false
            present.add(id)
            if (!finished(row)) {
                done = false
                if (row["state"] == "DOWNLOADING") armed.add(id)
            }
        }
        for (row in downloads) {
            val id = "link:" + (row["id"] as? String ?: return false)
            present.add(id)
            when (row["state"]) {
                "finished" -> Unit
                "resolving", "downloading", "verifying" -> {
                    armed.add(id)
                    done = false
                }
                else -> done = false
            }
        }
        armed.retainAll(present)
        if (!done || armed.isEmpty() || blocked()) return false
        fired = true
        return true
    }
}
