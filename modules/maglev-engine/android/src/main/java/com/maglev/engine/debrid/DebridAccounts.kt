package com.maglev.engine.debrid

import android.content.Context
import android.util.Log
import com.maglev.engine.NativeCore
import com.maglev.engine.util.Json
import org.json.JSONObject
import java.util.function.BooleanSupplier

/**
 * Everything Kotlin does for a debrid account: stores the key, hands it to the Rust engine, and runs sign-in through Rust.
 *
 * Rust keeps keys in memory only, so [handTokensToEngine] runs at every start, app or headless (`EngineHost.startEngine`
 * calls it right after `nativeInit`). Each engine waits for the saved account before running its debrid jobs.
 * Answers are raw snake_case maps like the rest of the engine's; the bridge camelizes them. No answer holds a key.
 */
object DebridAccounts {
    // All services share the alias. A save can reset it, so recheck each read and
    // install it in the same critical section as publication of a new credential.
    private val publication = Any()
    private val sessions = DebridService.values().associateWith { AccountSession() }

    /** Reserve before IO dispatch so worker scheduling cannot reorder user actions. */
    fun beginAttempt(service: DebridService, attemptId: String): Long = sessions.getValue(service).beginAttempt(attemptId)
    fun cancelAttempts(service: DebridService): Long = sessions.getValue(service).cancelAttempts()

    private fun superseded() = Json.failure("CANCELLED", "Sign-in was cancelled")

    /** Services whose saved account could not be opened or handed to Rust at startup. */
    private val unopened: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()

    /**
     * Gives Rust each saved key that is not marked bad. A service with no usable key gets nothing: an empty key would
     * cancel its jobs, and a job that waits for "Sign in again" must keep waiting. Forgetting is [disconnect]'s job.
     * A key saved without a record of its account goes to [SavedKeyCheck] first, which never holds up the start.
     */
    fun handTokensToEngine(c: Context) {
        if (!NativeCore.loaded) return
        for (s in DebridService.values()) {
            if (SavedKeyCheck.hold(c, s, sessions.getValue(s))) {
                unopened -= s.wire
                continue
            }
            sessions.getValue(s).handover(
                usable = { DebridTokenStore.hasKey(c, s) && !DebridTokenStore.isBad(c, s) },
                read = {
                    val first = DebridTokenStore.readForRestore(c, s)
                    if (first?.key is DebridTokenStore.Read.Later) {
                        Thread.sleep(300)
                        DebridTokenStore.readForRestore(c, s)
                    } else first
                },
            ) { read ->
                synchronized(publication) {
                    if (read == null || !DebridTokenStore.isCurrentRestore(c, s, read.pair)) {
                        unopened += s.wire
                        return@handover
                    }
                    when (val key = read.key) {
                        is DebridTokenStore.Read.Key -> {
                            val installed = call { NativeCore.nativeRestoreDebridAccount(s.wire, key.plain, read.pair.accountId) }
                            if (isOk(installed)) {
                                unopened -= s.wire
                            } else {
                                unopened += s.wire
                                Log.w(TAG, "could not restore the ${s.wire} key: ${installed["code"]}")
                            }
                        }
                        DebridTokenStore.Read.Dead -> DebridTokenStore.setBad(c, s)
                        else -> {
                            unopened += s.wire
                            Log.w(TAG, "the Keystore did not open the ${s.wire} key; it will be tried again at the next start")
                        }
                    }
                }
            }
        }
        SavedKeyCheck.runDue(c, now = true)
    }

    internal fun checkSavedKey(c: Context, service: DebridService): Boolean =
        SavedKeyCheck.run(c, service, sessions.getValue(service), publication)

    /** Called under the winning attempt's lock. Rust asks for the save only after admitting the commit. */
    private fun connect(c: Context, service: DebridService, token: String, account: Map<String, Any?>): Map<String, Any?> {
        if (!NativeCore.loaded) return Json.failure("ENGINE_UNAVAILABLE", "The download engine isn't running yet")
        val session = sessions.getValue(service)
        val cached = accountJson(account)
        return call {
            synchronized(publication) {
                NativeCore.nativeCommitDebridAccount(
                    service.wire,
                    token.trim(),
                    account["account_id"] as? String ?: "",
                    account["plan"] as? String ?: "unknown",
                    BooleanSupplier { session.replace { DebridTokenStore.save(c, service, token, cached) } },
                )
            }
        }.also {
            if (isOk(it)) unopened -= service.wire
        }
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

    /** Keep only the scalar fields Settings reads. The device poll also carries the key. */
    internal fun accountJson(res: Map<String, Any?>): String {
        val o = JSONObject()
        for (k in ACCOUNT_FIELDS) {
            when (val value = res[k]) {
                null -> if (res.containsKey(k)) o.put(k, JSONObject.NULL)
                is String, is Number, is Boolean -> o.put(k, value)
            }
        }
        return o.toString()
    }

    private fun rememberAccount(c: Context, service: DebridService, res: Map<String, Any?>) {
        DebridTokenStore.saveAccount(c, service, accountJson(res))
    }

    /** `debridAccounts()`: one entry per service, from what Kotlin saved. */
    fun accounts(c: Context): List<Map<String, Any?>> = DebridService.values().map { s ->
        val saved = DebridTokenStore.savedAccount(c, s)
        val connected = saved.hasKey
        val cached = saved.json?.let { Json.parseObject(it) } ?: emptyMap()
        val expiry = (cached["premium_until"] as? Number)?.toLong()
        val expired = s == DebridService.PREMIUMIZE && expiry != null && expiry <= System.currentTimeMillis() / 1000
        linkedMapOf<String, Any?>(
            "service" to s.wire,
            "connected" to connected,
            "state" to when {
                !connected -> "ok"
                saved.checking -> "checking"
                !saved.canRestore || s.wire in unopened -> "sign_in"
                else -> "ok"
            },
            // Why a check that the service answered could not end: the screen says so and offers a way on.
            "check_error" to (if (connected && saved.checking) SavedKeyCheck.problem(s) else null),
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

    /** Device code (TorBox, Real-Debrid) or PIN (AllDebrid); Offcloud, Premiumize and Debrid-Link use pasted keys. Answers `{user_code, verify_url, expires_in_sec, interval_sec}`. */
    fun connectStart(service: DebridService, ticket: Long): Map<String, Any?> =
        sessions.getValue(service).deviceCommand(ticket, {
            call { NativeCore.nativeDebridSignInStart(service.wire) }
        }, ::isOk) ?: superseded()

    internal fun capturePoll(service: DebridService, attemptId: String) = sessions.getValue(service).capturePoll(attemptId)

    fun cancelSignIn(service: DebridService, attemptId: String): Long? = sessions.getValue(service).cancelSignIn(attemptId)

    /**
     * One poll. When the user approved, the key from Rust is saved and given back to Rust; the answer holds only the
     * state and the account's name.
     */
    internal fun connectPoll(c: Context, service: DebridService, ticket: AccountSession.Poll?): Map<String, Any?> {
        if (ticket == null) return superseded()
        val session = sessions.getValue(service)
        return session.poll(ticket, {
            call { NativeCore.nativeDebridSignInPoll(service.wire) }
        }) { res ->
            if (!isOk(res)) return@poll res
            if (res["state"] != "connected") return@poll linkedMapOf("ok" to true, "state" to res["state"])
            val key = res["key"] as? String ?: return@poll Json.failure("DEBRID_UNKNOWN", "The service didn't send a key")
            val installed = connect(c, service, key, res)
            if (!isOk(installed)) return@poll installed
            linkedMapOf("ok" to true, "state" to "connected", "name" to res["name"])
        } ?: superseded()
    }

    fun connectCancel(service: DebridService, ticket: Long?): Map<String, Any?> {
        if (ticket == null) return superseded()
        return sessions.getValue(service).deviceCommand(ticket, {
            call { NativeCore.nativeDebridSignInCancel(service.wire) }
        }) ?: superseded()
    }

    /** A pasted key: Rust asks the service first, and the key is kept only when it works. Answers `{name}` or `DEBRID_SIGN_IN`. */
    fun saveKey(c: Context, service: DebridService, key: String, attempt: Long): Map<String, Any?> {
        val session = sessions.getValue(service)
        return session.validate(attempt, {
            call { NativeCore.nativeDebridCheckKey(service.wire, key.trim()) }
        }) { res ->
            if (!isOk(res)) return@validate res
            val installed = connect(c, service, key, res)
            if (!isOk(installed)) return@validate installed
            linkedMapOf("ok" to true, "name" to res["name"])
        } ?: superseded()
    }

    /** Asks the service about the saved key. A refused key is marked bad here, so the Settings page says "Sign in again". */
    fun refreshAccount(c: Context, service: DebridService): Map<String, Any?> {
        // Rust has no key to ask with until the check ends, and "no key" must not mark a good one as refused.
        if (DebridTokenStore.isUnproven(c, service)) {
            checkSavedKey(c, service)
            return linkedMapOf("ok" to true)
        }
        val res = sessions.getValue(service).refresh({
            if (!DebridTokenStore.hasKey(c, service)) linkedMapOf("ok" to true)
            // A key the Keystore could not open at the start is not in Rust either. It stays for the next start.
            else if (service.wire in unopened) linkedMapOf("ok" to true)
            else call { NativeCore.nativeDebridAccount(service.wire) }
        }) { res ->
            when {
                isOk(res) && res.containsKey("account_id") -> rememberAccount(c, service, res)
                res["code"] == "DEBRID_SIGN_IN" -> DebridTokenStore.setBad(c, service)
            }
        } ?: linkedMapOf("ok" to true) // The bridge reads the current account from the store.
        // The service named another account than the one saved beside this key. The check asks once more and hands the
        // key and that account to Rust together.
        if (SavedKeyCheck.hold(c, service, sessions.getValue(service))) checkSavedKey(c, service)
        return res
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
                if (account["state"] == "sign_in" && !DebridTokenStore.isBad(c, s)) DebridTokenStore.setBad(c, s)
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
        rememberAccount(c, service, saved + ("plan" to plan))
    }
}


/** One per service. Publish under the replacement lock, leaving the network call outside it. */
internal class AccountSession {
    private var revision = 0L
    // Refusing a candidate supersedes earlier candidates without changing the saved account.
    private var attempt = 0L
    private var originatingId: String? = null

    @Synchronized
    fun beginAttempt(attemptId: String? = null): Long {
        originatingId = attemptId
        return ++attempt
    }

    @Synchronized
    fun cancelSignIn(attemptId: String): Long? = if (originatingId == attemptId) beginAttempt() else null

    // Rust keeps one device session per service. A delayed JNI reply can change it
    // even if Kotlin discards the answer. Serialize those calls without holding the
    // account lock over the network, so dismissal can still invalidate work immediately.
    private val device = Any()
    private var started: Long? = null

    fun <T> deviceCommand(ticket: Long, request: () -> T, opened: (T) -> Boolean = { false }): T? =
        synchronized(device) {
            validate(ticket, request) { reply ->
                started = ticket.takeIf { opened(reply) }
                reply
            }
        }

    data class Poll(val attempt: Long, val revision: Long, val attemptId: String)

    @Synchronized
    fun capturePoll(attemptId: String): Poll? =
        if (originatingId == attemptId && started == attempt) Poll(attempt, revision, attemptId) else null

    fun <T, R> poll(ticket: Poll, request: () -> T, commit: (T) -> R): R? =
        synchronized(device) {
            if (ticket != capturePoll(ticket.attemptId)) return null
            val reply = request()
            synchronized(this) {
                if (ticket == capturePoll(ticket.attemptId)) commit(reply) else null
            }
        }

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
        beginAttempt()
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
        beginAttempt()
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
