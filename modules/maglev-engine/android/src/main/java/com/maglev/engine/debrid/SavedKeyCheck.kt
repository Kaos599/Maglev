package com.maglev.engine.debrid

import android.content.Context
import android.os.SystemClock
import android.util.Log
import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.util.Json
import kotlinx.coroutines.launch
import java.util.function.BooleanSupplier

/**
 * Asks a service once whose key Maglev holds, for a key saved by a version that did not record it.
 *
 * The answer's account ID is saved with the key and handed to Rust together, through the same commit as a sign-in. The
 * ID saved by the old version is never used: it may belong to an earlier sign-in. While the service can't be asked (no
 * internet, the service is down, the Keystore is not ready) the key stays, the account reads as "checking", and Rust
 * holds the service's jobs. Only the service's own refusal asks for a new sign-in.
 *
 * A service can also answer without settling it: it wants the user to confirm by email, it doesn't allow this network,
 * or its answer names no account. The key stays then too, but waiting alone may never end it, so [problem] tells the
 * screens what the service said. The user can act on it and check again, or sign in again.
 *
 * The check is not a sign-in attempt. It takes the account session's revision before asking and publishes only while that
 * revision stands, so a sign-in, a new key or a disconnect during the check wins.
 */
internal object SavedKeyCheck {
    private const val TAG = "SavedKeyCheck"
    private const val MOST_WAIT_MS = 6 * 60 * 60_000L
    private val pacers = DebridService.values().associateWith { CheckPacer() }
    /** Services with a key to check, so the poll does not read the store every second. */
    private val waiting: MutableSet<DebridService> = java.util.concurrent.ConcurrentHashMap.newKeySet()
    /** What a service said when it answered but the check could not end. A service that did not answer has no entry. */
    private val problems: MutableMap<DebridService, Problem> = java.util.concurrent.ConcurrentHashMap()

    /** The code of such an answer, and how many of them came in a row. */
    private data class Problem(val code: String, val times: Int)

    /** At the engine's start, before its first round: true when this service's key has to be checked first. */
    fun hold(c: Context, service: DebridService, session: AccountSession): Boolean {
        var held = false
        session.publish(session.capture(), Unit) {
            if (DebridTokenStore.isUnproven(c, service)) {
                held = true
                waiting += service
                val last = DebridTokenStore.lastCheck(c, service)
                if (last == null) {
                    problems -= service
                } else {
                    // Every restart would ask again at once, and the closed-app checks start a process every 15 minutes.
                    problems[service] = Problem(last.code, last.times)
                    val left = waitLeft(last.code, last.at, System.currentTimeMillis(), last.times)
                    pacers.getValue(service).resume(SystemClock.elapsedRealtime(), left)
                }
                call { NativeCore.nativeHoldDebridAccount(service.wire, true) }
            }
        }
        return held
    }

    /** A check that may end by itself. One that needs the user first is not worth keeping a background round open for. */
    fun pending(): Boolean = waiting.any { it !in problems }

    /** The error code of a check the service answered but that could not end, or null. */
    fun problem(service: DebridService): String? = problems[service]?.code

    /**
     * Starts the checks that are due, off this thread. [now] skips the wait after a check that got no answer. A service
     * that did answer is asked again early only when the user [opened] Maglev: they may just have done what it asked for,
     * and every try on their behalf may send them another email. That holds after a restart too, see [hold].
     */
    fun runDue(c: Context, now: Boolean = false, opened: Boolean = false) {
        for (s in waiting) {
            if (pacers.getValue(s).due(SystemClock.elapsedRealtime(), opened || (now && s !in problems))) {
                EngineHost.ioScope.launch { DebridAccounts.checkSavedKey(c, s) }
            }
        }
    }

    /** Runs one check, or waits for the one that is running. True when there is nothing left to check. */
    fun run(c: Context, service: DebridService, session: AccountSession, publication: Any): Boolean =
        pacers.getValue(service).run(
            SystemClock::elapsedRealtime,
            answered = { service in problems },
            answeredWait = { problems[service]?.let { waitAfter(it.code, it.times) } ?: CheckPacer.LONGEST_WAIT_MS },
        ) {
            val settled = check(
                session,
                read = { DebridTokenStore.readUnproven(c, service) },
                ask = { key -> call { NativeCore.nativeDebridCheckKey(service.wire, key) } },
                commit = { saved, key, account ->
                    synchronized(publication) {
                        val done = call {
                            NativeCore.nativeCommitDebridAccount(
                                service.wire,
                                key,
                                account["account_id"] as String,
                                account["plan"] as? String ?: "unknown",
                                BooleanSupplier {
                                    DebridTokenStore.proveKey(c, service, saved, DebridAccounts.accountJson(account))
                                },
                            )
                        }
                        if (done["ok"] != true) Log.w(TAG, "could not install the checked ${service.wire} key: ${done["code"]}")
                    }
                },
                refuse = { saved -> DebridTokenStore.refuseUnproven(c, service, saved) },
                answered = { code ->
                    val times = (problems[service]?.times ?: 0) + 1
                    if (code == null) problems -= service else problems[service] = Problem(code, times)
                    DebridTokenStore.saveCheck(c, service, code, times)
                },
            ) || !DebridTokenStore.isUnproven(c, service)
            if (settled) {
                waiting -= service
                problems -= service
                DebridTokenStore.saveCheck(c, service, null)
                // A commit or a disconnect ended the hold already. After a refusal the jobs ask for the sign-in.
                call { NativeCore.nativeHoldDebridAccount(service.wire, false) }
                EngineHost.pollNow()
            }
            settled
        }

    /**
     * One check, with the store and the service passed in. True when the store holds no unproven key to begin with.
     * [answered] gets the code of an answer that settles nothing, or null when no answer came.
     */
    fun check(
        session: AccountSession,
        read: () -> DebridTokenStore.UnprovenRead?,
        ask: (String) -> Map<String, Any?>,
        commit: (sealed: String, key: String, account: Map<String, Any?>) -> Unit,
        refuse: (sealed: String) -> Unit,
        answered: (code: String?) -> Unit = {},
    ): Boolean {
        val started = session.capture()
        val saved = read() ?: return true
        when (val key = saved.key) {
            // Nothing can open it any more, so nobody can ask the service about it.
            DebridTokenStore.Read.Dead -> session.publish(started, Unit) { refuse(saved.sealed) }
            DebridTokenStore.Read.Later -> Unit
            is DebridTokenStore.Read.Key -> session.publish(started, ask(key.plain)) { reply ->
                val account = reply["account_id"] as? String
                when {
                    reply["ok"] == true && !account.isNullOrBlank() -> commit(saved.sealed, key.plain, reply)
                    reply["code"] in REFUSALS -> refuse(saved.sealed)
                    else -> answered(answerOf(reply))
                }
            }
        }
        return false
    }

    /**
     * How long to leave a service that has answered [times] in a row without settling the check, [code] the last time.
     * Such a check may only end once the user does something, so each wait is twice the one before, up to 6 hours. With
     * DEBRID_CONFIRM the service has just emailed the user and may do so for every try, so that one starts at 6 hours.
     */
    private fun waitAfter(code: String, times: Int): Long =
        if (code == "DEBRID_CONFIRM") MOST_WAIT_MS
        else (CheckPacer.LONGEST_WAIT_MS shl (times - 1).coerceIn(0, 7)).coerceAtMost(MOST_WAIT_MS)

    /** What is left of that wait when the answer came [at], for a process that starts [now]. Both wall clock, ms. */
    internal fun waitLeft(code: String, at: Long, now: Long, times: Int = 1): Long =
        (at + waitAfter(code, times) - now).coerceAtLeast(0)

    /** The service knows the key and turns it down. Everything else (offline, busy, a page it can't read) may pass. */
    private val REFUSALS = setOf("DEBRID_SIGN_IN", "DEBRID_ACCOUNT_CLOSED")

    /** The service's own word for why the check did not end. Null when it was never reached or was busy. */
    private fun answerOf(reply: Map<String, Any?>): String? {
        // It knows the key but did not say whose it is.
        if (reply["ok"] == true) return "DEBRID_UNKNOWN"
        return (reply["code"] as? String)?.takeIf { it.startsWith("DEBRID_") && it != "DEBRID_UNAVAILABLE" }
    }

    private fun call(block: () -> String): Map<String, Any?> = try {
        Json.parseObject(block())
    } catch (t: Throwable) {
        Log.w(TAG, "native call failed", t)
        Json.failure("INTERNAL", "Engine call failed")
    }
}

/**
 * When to ask again: at once the first time, then after 30 seconds, doubling up to 5 minutes. A service that answered
 * without settling the check gets the caller's longer wait at once. One check at a time.
 */
internal class CheckPacer {
    private val running = Any()
    private var failures = 0
    private var next = 0L
    private var claimed = false

    /** Claims the next check for the caller, who must then call [run]. */
    @Synchronized
    fun due(now: Long, skipWait: Boolean = false): Boolean {
        if (claimed || (!skipWait && now < next)) return false
        claimed = true
        return true
    }

    /** Goes on with a wait an earlier process began. */
    @Synchronized
    fun resume(now: Long, left: Long) {
        next = now + left
    }

    fun run(
        clock: () -> Long,
        answered: () -> Boolean = { false },
        answeredWait: () -> Long = { LONGEST_WAIT_MS },
        check: () -> Boolean,
    ): Boolean = synchronized(running) {
        var settled = false
        try {
            settled = check()
            settled
        } finally {
            finished(clock(), settled, if (answered()) answeredWait() else null)
        }
    }

    @Synchronized
    private fun finished(now: Long, settled: Boolean, answeredWait: Long?) {
        claimed = false
        failures = if (settled) 0 else failures + 1
        next = when {
            settled -> 0
            answeredWait != null -> now + answeredWait
            else -> now + (FIRST_WAIT_MS shl (failures - 1).coerceAtMost(4)).coerceAtMost(LONGEST_WAIT_MS)
        }
    }

    companion object {
        const val FIRST_WAIT_MS = 30_000L
        const val LONGEST_WAIT_MS = 5 * 60_000L
    }
}
