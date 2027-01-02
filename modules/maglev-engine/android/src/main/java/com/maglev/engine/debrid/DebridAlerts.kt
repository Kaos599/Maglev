package com.maglev.engine.debrid

import com.maglev.engine.R
import com.maglev.engine.text

/**
 * The notification for a debrid job that stops and needs you, decided from the snapshot alone (no JS runs while Maglev is
 * closed). Pure, so it can be read and tested apart from Android. The words match the Transfers row's status line
 * (`utils/debridCopy.ts`, `debridRowCopy`); the screen can't be asked for them while it is closed.
 */
object DebridAlerts {
    /** What to post and clear after one look at the jobs, and what the next look compares against. */
    data class Plan(val post: List<Alert>, val clear: List<String>, val next: Map<String, String>)

    data class Alert(val jobId: String, val title: String, val text: String)

    fun serviceName(wire: String?): String =
        wire?.let { DebridService.fromWire(it) }?.label ?: text(R.string.maglev_debrid_alert_service_fallback)

    /**
     * The status line of a phase that needs the user, or null when nothing is asked of them. [onService]: the torrent
     * already is on the account, in a copy Maglev leaves there. [code] is the error of a job that stopped.
     */
    fun line(service: String?, phase: String?, onService: Boolean = false, code: String? = null): String? {
        val n = serviceName(service)
        return when (phase) {
            "choose" -> text(R.string.maglev_debrid_alert_choose, n)
            "limit" -> if (code == "DEBRID_QUOTA") text(R.string.maglev_debrid_alert_quota, n) else text(R.string.maglev_debrid_alert_limit, n)
            "sign_in" -> text(R.string.maglev_debrid_alert_sign_in, n)
            // The service did nothing wrong here: the copy belongs to an account this one can't be matched with.
            "failed" -> when (code) {
                "DEBRID_ACCOUNT_UNKNOWN" -> text(R.string.maglev_debrid_alert_account_unknown, n)
                "DEBRID_OTHER_ACCOUNT" -> text(R.string.maglev_debrid_alert_other_account, n)
                else -> text(R.string.maglev_debrid_alert_fetch_failed, n)
            }
            "ask" -> if (onService) text(R.string.maglev_debrid_alert_not_ready, n) else text(R.string.maglev_debrid_alert_not_found, n)
            else -> null
        }
    }

    /**
     * [alerted] is job id to the phase already told. A job in a stopped phase that was not told in that phase gets one
     * alert; a job that left it has its alert cleared and may be told again if it stops again. With [announce] false (the
     * app is on screen) nothing is posted but the phases are still recorded, so leaving the app later says nothing about
     * what the user already saw.
     */
    fun plan(alerted: Map<String, String>, jobs: List<Map<String, Any?>>, announce: Boolean): Plan {
        val next = LinkedHashMap<String, String>()
        val post = ArrayList<Alert>()
        for (j in jobs) {
            val id = j["id"] as? String ?: continue
            val phase = j["phase"] as? String ?: continue
            val code = (j["error"] as? Map<*, *>)?.get("code") as? String
            val body = line(j["service"] as? String, phase, j["on_service"] == true, code) ?: continue
            next[id] = phase
            if (announce && alerted[id] != phase) {
                val name = (j["name"] as? String)?.takeIf { it.isNotBlank() } ?: text(R.string.maglev_debrid_alert_torrent_fallback)
                post.add(Alert(id, text(R.string.maglev_debrid_alert_title, serviceName(j["service"] as? String), name), body))
            }
        }
        val clear = alerted.keys.filter { it !in next }
        return Plan(post, clear, next)
    }
}
