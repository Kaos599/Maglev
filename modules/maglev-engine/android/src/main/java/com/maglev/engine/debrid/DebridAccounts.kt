package com.maglev.engine.debrid

import android.content.Context
import android.util.Log
import com.maglev.engine.NativeCore
import com.maglev.engine.util.Json
import org.json.JSONObject

/**
 * Everything Kotlin does for a debrid account: stores the key, hands it to the Rust engine, and runs sign-in through Rust.
 *
 * Rust keeps keys in memory only, so [handTokensToEngine] runs at every start, app or headless (`EngineHost.startEngine`
 * calls it right after `nativeInit`). Calling it before the engine is initialised is fine: Rust's registry is process-wide.
 * Answers are raw snake_case maps like the rest of the engine's; the bridge camelizes them. No answer holds a key.
 */
object DebridAccounts {
    private val sessions = DebridService.values().associateWith { AccountSession() }

    /** Reserve before IO dispatch so worker scheduling cannot reorder user actions. */
    fun beginAttempt(service: DebridService): Long = sessions.getValue(service).beginAttempt()
    fun cancelAttempts(service: DebridService): Long = sessions.getValue(service).cancelAttempts()

    private fun superseded() = Json.failure("CANCELLED", "Sign-in was cancelled")

    /** Services whose saved key the Keystore could not open at this start. Settings says "Sign in again" for them, not "connected". */
    private val unopened: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()

    /**
     * Gives Rust each saved key that is not marked bad. A service with no usable key gets nothing: an empty key would
     * cancel its jobs, and a job that waits for "Sign in again" must keep waiting. Forgetting is [disconnect]'s job.
     */
    fun handTokensToEngine(c: Context) {
        if (!NativeCore.loaded) return
        for (s in DebridService.values()) {
            sessions.getValue(s).handover(
                usable = { DebridTokenStore.hasKey(c, s) && !DebridTokenStore.isBad(c, s) },
                read = {
                    val first = DebridTokenStore.read(c, s)
                    if (first is DebridTokenStore.Read.Later) {
                        Thread.sleep(300)
                        DebridTokenStore.read(c, s)
                    } else first
                },
            ) { read ->
                when (read) {
                    is DebridTokenStore.Read.Key -> {
                        unopened -= s.wire
                        NativeCore.nativeSetDebridToken(s.wire, read.plain, validated = false)
                    }
                    DebridTokenStore.Read.Dead -> DebridTokenStore.setBad(c, s, true)
                    else -> {
                        unopened += s.wire
                        Log.w(TAG, "the Keystore did not open the ${s.wire} key; it will be tried again at the next start")
                    }
                }
            }
        }
    }

    /** Saves a new key and gives it to Rust. False when the Keystore refused to store it. */
    private fun connect(c: Context, service: DebridService, token: String, account: Map<String, Any?>): Boolean =
        sessions.getValue(service).replace {
            if (!DebridTokenStore.save(c, service, token)) return@replace false
            unopened -= service.wire
            if (NativeCore.loaded) NativeCore.nativeSetDebridToken(service.wire, token.trim(), validated = true)
            rememberAccount(c, service, account)
            true
        }

    /**
     * Forgets the key everywhere: the store, and Rust, which ends the service's jobs but keeps their unfinished files and
     * records what stays on the service. The app asks the user about those before it calls this.
     */
    fun disconnect(c: Context, service: DebridService, revision: Long = cancelAttempts(service)): Boolean =
        sessions.getValue(service).forget(revision) {
            DebridTokenStore.forget(c, service)
            if (NativeCore.loaded) NativeCore.nativeSetDebridToken(service.wire, "", validated = false)
        }

    private const val TAG = "DebridAccounts"

    private fun call(block: () -> String): Map<String, Any?> = try {
        Json.parseObject(block())
    } catch (t: Throwable) {
        Log.w(TAG, "native call failed", t)
        Json.failure("INTERNAL", "Engine call failed")
    }

    private fun isOk(m: Map<String, Any?>) = m["ok"] == true

    private val ACCOUNT_FIELDS = listOf("account_id", "name", "plan", "premium_until", "is_trial", "limit_used", "booster_points")

    /** The non-secret part of an account answer, kept so the Settings page can show it without a call. */
    private fun rememberAccount(c: Context, service: DebridService, res: Map<String, Any?>) {
        val o = JSONObject()
        for (k in ACCOUNT_FIELDS) if (res.containsKey(k)) o.put(k, res[k] ?: JSONObject.NULL)
        DebridTokenStore.saveAccount(c, service, o.toString())
    }

    /** `debridAccounts()`: one entry per service, from what Kotlin saved. */
    fun accounts(c: Context): List<Map<String, Any?>> = DebridService.values().map { s ->
        val connected = DebridTokenStore.hasKey(c, s)
        val cached = DebridTokenStore.account(c, s)?.let { Json.parseObject(it) } ?: emptyMap()
        val expiry = (cached["premium_until"] as? Number)?.toLong()
        val expired = s == DebridService.PREMIUMIZE && expiry != null && expiry <= System.currentTimeMillis() / 1000
        linkedMapOf<String, Any?>(
            "service" to s.wire,
            "connected" to connected,
            "state" to if (connected && (DebridTokenStore.isBad(c, s) || s.wire in unopened)) "sign_in" else "ok",
            "name" to (if (connected) cached["name"] else null),
            "plan" to when {
                !connected -> "unknown"
                expired -> "free"
                else -> cached["plan"] ?: "unknown"
            },
            "premium_until" to (if (connected && !expired) expiry else null),
            "limit_used" to (if (connected) cached["limit_used"] else null),
            "booster_points" to (if (connected) cached["booster_points"] else null),
            "is_trial" to (connected && cached["is_trial"] == true),
        )
    }

    /** Device code (TorBox, Real-Debrid) or PIN (AllDebrid); Offcloud and Premiumize have none. Answers `{user_code, verify_url, expires_in_sec, interval_sec}`. */
    fun connectStart(service: DebridService): Map<String, Any?> = call { NativeCore.nativeDebridSignInStart(service.wire) }

    /**
     * One poll. When the user approved, the key from Rust is saved and given back to Rust; the answer holds only the
     * state and the account's name.
     */
    fun connectPoll(c: Context, service: DebridService): Map<String, Any?> {
        val res = call { NativeCore.nativeDebridSignInPoll(service.wire) }
        if (!isOk(res)) return res
        if (res["state"] != "connected") return linkedMapOf("ok" to true, "state" to res["state"])
        val key = res["key"] as? String ?: return Json.failure("DEBRID_UNKNOWN", "The service didn't send a key")
        if (!connect(c, service, key, res)) return Json.failure("INTERNAL", "Maglev couldn't keep the key safe on this phone")
        return linkedMapOf("ok" to true, "state" to "connected", "name" to res["name"])
    }

    fun connectCancel(service: DebridService): Map<String, Any?> = call { NativeCore.nativeDebridSignInCancel(service.wire) }

    /** A pasted key: Rust asks the service first, and the key is kept only when it works. Answers `{name}` or `DEBRID_SIGN_IN`. */
    fun saveKey(c: Context, service: DebridService, key: String, attempt: Long = beginAttempt(service)): Map<String, Any?> {
        val session = sessions.getValue(service)
        return session.validate(attempt, {
            call { NativeCore.nativeDebridCheckKey(service.wire, key.trim()) }
        }) { res ->
            when {
                !isOk(res) -> res
                !connect(c, service, key, res) -> Json.failure("INTERNAL", "Maglev couldn't keep the key safe on this phone")
                else -> linkedMapOf("ok" to true, "name" to res["name"])
            }
        } ?: superseded()
    }

    /** Asks the service about the saved key. A refused key is marked bad here, so the Settings page says "Sign in again". */
    fun refreshAccount(c: Context, service: DebridService): Map<String, Any?> {
        return sessions.getValue(service).refresh({
            if (!DebridTokenStore.hasKey(c, service)) linkedMapOf("ok" to true)
            else call { NativeCore.nativeDebridAccount(service.wire) }
        }) { res ->
            when {
                isOk(res) && res.containsKey("account_id") -> rememberAccount(c, service, res)
                res["code"] == "DEBRID_SIGN_IN" -> DebridTokenStore.setBad(c, service, true)
            }
        } ?: linkedMapOf("ok" to true) // The bridge reads the current account from the store.
    }

    /** Capture before asking Rust. A replacement invalidates only its own service's snapshot. */
    fun captureRevisions(): Map<DebridService, Long> = sessions.mapValues { it.value.capture() }

    /**
     * The snapshot's `debrid_accounts`: a service Rust says is signed out gets the bad mark, so a restart does not hand
     * the refused key back. Runs on every poll; the mark is written only when it changes.
     */
    fun syncBadMarks(c: Context, listAnswer: Map<String, Any?>, revisions: Map<DebridService, Long>) {
        for (a in Json.list(listAnswer["debrid_accounts"])) {
            val s = (a["service"] as? String)?.let { DebridService.fromWire(it) } ?: continue
            sessions.getValue(s).publish(revisions.getValue(s), a) { account ->
                if (account["state"] == "sign_in" && !DebridTokenStore.isBad(c, s)) DebridTokenStore.setBad(c, s, true)
                (account["plan"] as? String)?.let { keepPlan(c, s, it) }
            }
        }
    }

    /**
     * Rust re-reads the plan after a plan-type refusal (a paid plan that ran out, a Free one that was upgraded). The
     * saved copy follows, so the screens gate on the plan the service last reported. Written only when it changes.
     */
    private fun keepPlan(c: Context, service: DebridService, plan: String) {
        if (!DebridTokenStore.hasKey(c, service)) return
        val saved = DebridTokenStore.account(c, service)?.let { Json.parseObject(it) } ?: return
        if (saved["plan"] == plan) return
        val o = JSONObject()
        for (k in ACCOUNT_FIELDS) if (saved.containsKey(k)) o.put(k, saved[k] ?: JSONObject.NULL)
        o.put("plan", plan)
        DebridTokenStore.saveAccount(c, service, o.toString())
    }
}


/** One per service. Publish under the replacement lock, leaving the network call outside it. */
internal class AccountSession {
    private var revision = 0L
    // Refusing a candidate supersedes earlier candidates without changing the saved account.
    private var attempt = 0L

    @Synchronized
    fun beginAttempt(): Long = ++attempt

    /** Skip superseded work and release the lock during validation. Recheck before committing. */
    fun <T, R> validate(ticket: Long, request: () -> T, commit: (T) -> R): R? {
        synchronized(this) { if (ticket != attempt) return null }
        val reply = request()
        return finish(ticket) { commit(reply) }
    }

    /** A stale success and a stale refusal are both silent. Commit under the same lock as replacement. */
    @Synchronized
    fun <T> finish(ticket: Long, commit: () -> T): T? = if (ticket == attempt) commit() else null

    /** Cancel at bridge entry and capture which saved account a pending disconnect may clear. */
    @Synchronized
    fun cancelAttempts(): Long {
        attempt++
        return revision
    }

    /** A later submission may already be checking its key when this worker starts. */
    @Synchronized
    fun forget(expected: Long, clear: () -> Unit): Boolean {
        if (revision != expected) return false
        clear()
        revision++
        return true
    }

    @Synchronized
    fun replace(save: () -> Boolean): Boolean {
        if (!save()) return false
        attempt++
        revision++
        return true
    }

    @Synchronized
    fun capture(): Long = revision

    /** Check and publish together so a sign-in cannot land between the two. */
    @Synchronized
    fun <T> publish(started: Long, reply: T, save: (T) -> Unit): T? =
        if (started != revision) null else reply.also(save)

    /** Read outside the lock. A poll can mark this same revision bad while the Keystore retries. */
    fun <T> handover(usable: () -> Boolean, read: () -> T, install: (T) -> Unit) {
        val started = capture()
        if (!usable()) return
        publish(started, read()) { if (usable()) install(it) }
    }

    fun <T> refresh(request: () -> T, save: (T) -> Unit): T? {
        val started = capture()
        return publish(started, request(), save)
    }
}
