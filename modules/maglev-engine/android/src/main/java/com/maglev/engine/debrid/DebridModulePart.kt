package com.maglev.engine.debrid

import android.content.Context
import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.storage.StorageManager
import com.maglev.engine.util.Json
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder
import kotlinx.coroutines.launch

/**
 * The module functions for debrid services. They live here, out of MaglevEngineModule.definition(), which is at the
 * JVM's 64 KB method limit; definition() calls this once.
 *
 * AsyncFunction DSL: https://docs.expo.dev/modules/module-api/#asyncfunction
 */
internal fun ModuleDefinitionBuilder.debridFunctions(context: () -> Context?) {
    /** Runs [block] off the serialized engine thread and resolves its answer camelized, like the module's `io`. */
    fun debrid(promise: Promise, block: (Context) -> Map<String, Any?>) {
        val c = context()
        if (c == null) {
            promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
            return
        }
        EngineHost.ioScope.launch {
            val result = try {
                block(c)
            } catch (t: Throwable) {
                Json.failure("INTERNAL", t.message ?: "Engine call failed")
            }
            promise.resolve(Json.camelize(result))
        }
    }

    /** Reserve the service action here, before debrid schedules its IO coroutine. */
    fun <T> ordered(
        promise: Promise,
        service: String,
        reserve: (DebridService) -> T,
        block: (Context, DebridService, T) -> Map<String, Any?>,
    ) {
        val s = DebridService.fromWire(service)
        if (s == null) {
            promise.resolve(Json.failure("INVALID_ARGUMENT", "Unknown debrid service"))
            return
        }
        val ticket = reserve(s)
        debrid(promise) { c -> block(c, s, ticket) }
    }

    fun debridWith(promise: Promise, service: String, block: (Context, DebridService) -> Map<String, Any?>) {
        ordered(promise, service, { Unit }) { c, s, _ -> block(c, s) }
    }

    // Debrid services (TorBox, AllDebrid, Real-Debrid, Offcloud, Premiumize, Debrid-Link). Accounts, keys and sign-in run in Kotlin; checks, jobs and file choices go to
    // Rust. No answer holds a key. All of it is off the serialized engine thread: the calls reach a service over the net.
    AsyncFunction("debridAccounts") { promise: Promise ->
        debrid(promise) { c -> linkedMapOf("ok" to true, "accounts" to DebridAccounts.accounts(c)) }
    }
    AsyncFunction("debridConnectStart") { service: String, attemptId: String, promise: Promise ->
        ordered(promise, service, { DebridAccounts.beginAttempt(it, attemptId) }) { _, s, ticket -> DebridAccounts.connectStart(s, ticket) }
    }
    AsyncFunction("debridConnectPoll") { service: String, attemptId: String, promise: Promise ->
        ordered(promise, service, { DebridAccounts.capturePoll(it, attemptId) }) { c, s, ticket ->
            DebridAccounts.connectPoll(c, s, ticket).also { EngineHost.pollNow() }
        }
    }
    AsyncFunction("debridConnectCancel") { service: String, attemptId: String, promise: Promise ->
        ordered(promise, service, { DebridAccounts.cancelSignIn(it, attemptId) }) { _, s, ticket -> DebridAccounts.connectCancel(s, ticket) }
    }
    AsyncFunction("debridSaveKey") { service: String, key: String, attemptId: String, promise: Promise ->
        ordered(promise, service, { DebridAccounts.beginAttempt(it, attemptId) }) { c, s, attempt ->
            DebridAccounts.saveKey(c, s, key, attempt).also { if (it["ok"] == true) EngineHost.pollNow() }
        }
    }
    AsyncFunction("debridDisconnect") { service: String, promise: Promise ->
        ordered(promise, service, DebridAccounts::cancelAttempts) { c, s, revision ->
            if (!DebridAccounts.disconnect(c, s, revision)) return@ordered Json.failure("CANCELLED", "Account changed")
            EngineHost.pollNow()
            linkedMapOf("ok" to true)
        }
    }
    // `{ ok: true, account }` even when the service refused the key (the entry then says `sign_in`); only a call that
    // could not ask (no network, service down) is an error.
    AsyncFunction("debridRefreshAccount") { service: String, promise: Promise ->
        debridWith(promise, service) { c, s ->
            val res = DebridAccounts.refreshAccount(c, s)
            if (res["ok"] == true || res["code"] == "DEBRID_SIGN_IN") {
                val account = DebridAccounts.accounts(c).first { it["service"] == s.wire }
                linkedMapOf("ok" to true, "account" to account)
            } else {
                res
            }
        }
    }
    AsyncFunction("debridCheck") { service: String, source: String, promise: Promise ->
        debridWith(promise, service) { _, s -> EngineHost.call { NativeCore.nativeDebridCheck(s.wire, source) } }
    }
    AsyncFunction("addDebridTorrent") { source: String, options: Map<String, Any?>?, promise: Promise ->
        debrid(promise) { c ->
            val opts = LinkedHashMap(Json.snakeify(options ?: emptyMap<String, Any?>()) as Map<String, Any?>)
            if (DebridService.fromWire(opts["service"] as? String ?: "") == null) {
                return@debrid Json.failure("INVALID_ARGUMENT", "Unknown debrid service")
            }
            opts["folder"] = StorageManager.debridFolder(c, opts["folder"] as? String)
                ?: return@debrid Json.failure("STORAGE_UNAVAILABLE", "Pick the download folder again")
            val isLocal = source.startsWith("file://", true) || source.startsWith("content://", true) || source.startsWith("/")
            val result = if (opts["service"] == DebridService.DEBRIDLINK.wire && isLocal) {
                val (path, failure) = EngineHost.fetchTorrentOnce(source)
                if (failure != null) return@debrid failure
                try {
                    TorrentStage.withCopy(c.cacheDir, java.io.File(path).inputStream()) { staged ->
                        EngineHost.admit { NativeCore.nativeAddDebridTorrent(staged.absolutePath, Json.toJson(opts)) }
                    }
                } catch (_: Exception) {
                    Json.failure("FILE_UNREADABLE", "Could not open the torrent file")
                } finally {
                    if (path != source && EngineHost.isTempCopy(source)) java.io.File(path).delete()
                }
            } else EngineHost.admit { NativeCore.nativeAddDebridTorrent(source, Json.toJson(opts)) }
            result.also { EngineHost.pollNow() }
        }
    }
    AsyncFunction("debridJobAction") { id: String, action: String, childInstancesJson: String, promise: Promise ->
        debrid(promise) { _ ->
            EngineHost.admit {
                if (action == "cancel") NativeCore.nativeDebridCancelJob(id, childInstancesJson)
                else NativeCore.nativeDebridJobAction(id, action)
            }.also { EngineHost.pollNow() }
        }
    }
    // `filesJson` is `"all"` or a JSON list of file keys.
    AsyncFunction("debridChooseFiles") { id: String, filesJson: String, promise: Promise ->
        debrid(promise) { _ -> EngineHost.admit { NativeCore.nativeDebridChooseFiles(id, filesJson) }.also { EngineHost.pollNow() } }
    }
    AsyncFunction("debridToTorrent") { id: String, promise: Promise ->
        debrid(promise) { _ -> EngineHost.admit { NativeCore.nativeDebridToTorrent(id) }.also { EngineHost.pollNow() } }
    }
    AsyncFunction("debridRefreshLink") { id: String, promise: Promise ->
        debrid(promise) { _ -> EngineHost.admit { NativeCore.nativeDebridRefreshLink(id) }.also { EngineHost.pollNow() } }
    }
}
