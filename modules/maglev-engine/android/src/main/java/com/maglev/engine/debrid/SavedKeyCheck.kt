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
 * The check is not a sign-in attempt. It takes the account session's revision before asking and publishes only while that
 * revision stands, so a sign-in, a new key or a disconnect during the check wins.
 */
internal object SavedKeyCheck {
    private const val TAG = "SavedKeyCheck"
    private val pacers = DebridService.values().associateWith { CheckPacer() }
    /** Services with a key to check, so the poll does not read the store every second. */
    private val waiting: MutableSet<DebridService> = java.util.concurrent.ConcurrentHashMap.newKeySet()

    /** At the engine's start, before its first round: true when this service's key has to be checked first. */
    fun hold(c: Context, service: DebridService, session: AccountSession): Boolean {
        var held = false
        session.publish(session.capture(), Unit) {
            if (DebridTokenStore.isUnproven(c, service)) {
                held = true
                waiting += service
                call { NativeCore.nativeHoldDebridAccount(service.wire, true) }
            }
        }
        return held
    }

    fun pending(): Boolean = waiting.isNotEmpty()

    /** Starts the checks that are due, off this thread. [now] skips the wait after a failed one. */
    fun runDue(c: Context, now: Boolean = false) {
        for (s in waiting) {
            if (pacers.getValue(s).due(SystemClock.elapsedRealtime(), now)) {
                EngineHost.ioScope.launch { DebridAccounts.checkSavedKey(c, s) }
            }
        }
    }

    /** Runs one check, or waits for the one that is running. True when there is nothing left to check. */
    fun run(c: Context, service: DebridService, session: AccountSession, publication: Any): Boolean =
        pacers.getValue(service).run(SystemClock::elapsedRealtime) {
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
            ) || !DebridTokenStore.isUnproven(c, service)
            if (settled) {
                waiting -= service
                // A commit or a disconnect ended the hold already. After a refusal the jobs ask for the sign-in.
                call { NativeCore.nativeHoldDebridAccount(service.wire, false) }
                EngineHost.pollNow()
            }
            settled
        }

    /** One check, with the store and the service passed in. True when the store holds no unproven key to begin with. */
    fun check(
        session: AccountSession,
        read: () -> DebridTokenStore.UnprovenRead?,
        ask: (String) -> Map<String, Any?>,
        commit: (sealed: String, key: String, account: Map<String, Any?>) -> Unit,
        refuse: (sealed: String) -> Unit,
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
                    reply["ok"] == true -> if (!account.isNullOrBlank()) commit(saved.sealed, key.plain, reply)
                    reply["code"] in REFUSALS -> refuse(saved.sealed)
                }
            }
        }
        return false
    }

    /** The service knows the key and turns it down. Everything else (offline, busy, a page it can't read) may pass. */
    private val REFUSALS = setOf("DEBRID_SIGN_IN", "DEBRID_ACCOUNT_CLOSED")

    private fun call(block: () -> String): Map<String, Any?> = try {
        Json.parseObject(block())
    } catch (t: Throwable) {
        Log.w(TAG, "native call failed", t)
        Json.failure("INTERNAL", "Engine call failed")
    }
}

/** When to ask again: at once the first time, then after 30 seconds, doubling up to 5 minutes. One check at a time. */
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

    fun run(clock: () -> Long, check: () -> Boolean): Boolean = synchronized(running) {
        var settled = false
        try {
            settled = check()
            settled
        } finally {
            finished(clock(), settled)
        }
    }

    @Synchronized
    private fun finished(now: Long, settled: Boolean) {
        claimed = false
        failures = if (settled) 0 else failures + 1
        next = if (settled) 0 else now + (FIRST_WAIT_MS shl (failures - 1).coerceAtMost(4)).coerceAtMost(LONGEST_WAIT_MS)
    }

    companion object {
        const val FIRST_WAIT_MS = 30_000L
        const val LONGEST_WAIT_MS = 5 * 60_000L
    }
}
