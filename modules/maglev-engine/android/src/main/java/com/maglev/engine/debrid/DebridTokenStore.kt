package com.maglev.engine.debrid

import com.maglev.engine.KeystoreKey
import com.maglev.engine.NativeCore
import com.maglev.engine.util.Json
import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.security.InvalidKeyException
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The debrid services Maglev can sign in to. [wire] is the name Rust and the bridge use; [label] is the name people see.
 * Only TorBox has been tried on a real account; the app marks the others Experimental.
 */
enum class DebridService(val wire: String, val label: String) {
    DEBRIDLINK("debridlink", "Debrid-Link"),
    TORBOX("torbox", "TorBox"),
    ALLDEBRID("alldebrid", "AllDebrid"),
    REALDEBRID("realdebrid", "Real-Debrid"),
    OFFCLOUD("offcloud", "Offcloud"),
    PREMIUMIZE("premiumize", "Premiumize");

    companion object {
        fun fromWire(s: String): DebridService? = values().firstOrNull { it.wire == s }
    }
}

/**
 * Where the API keys live.
 *
 * Each key is encrypted with an AES-GCM key that never leaves the Android Keystore (alias [ALIAS]); the ciphertext sits in
 * the private SharedPreferences file [PREFS], which `plugins/withBackupRules.js` keeps out of Android backup. A restore onto
 * another phone brings no Keystore key, so a ciphertext that can't be opened for good is marked bad and the service asks
 * the user to sign in again. A key is never deleted behind the user's back, and reading it never changes the store.
 *
 * Not `androidx.security:security-crypto` (deprecated) and not `expo-secure-store`: a headless start has no JS to read it.
 * Rust holds the keys in memory only; [DebridAccounts.handTokensToEngine] hands them over at every start.
 *
 * The bad-key mark sits beside the key. A service refusal or Keystore reset makes the app show "Sign in again" and
 * blocks handing the stored key to the engine.
 */
object DebridTokenStore {
    private const val ALIAS = "maglev_debrid"
    private const val PREFS = "maglev_debrid"
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val TRANSFORM = "AES/GCM/NoPadding"
    private const val GCM_TAG_BITS = 128
    private const val KEY_PREFIX = "key_"
    private const val BAD_PREFIX = "bad_"
    private const val ACCOUNT_PREFIX = "acct_"
    private const val PAIR_PREFIX = "pair_v1_"
    private const val CHECK_PREFIX = "check_v1_"

    private val lock = Any()

    private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun hasSealed(p: SharedPreferences) = p.all.keys.any { it.startsWith(KEY_PREFIX) }

    private fun newKey(): SecretKey {
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    private fun secretKey(c: Context): SecretKey = KeystoreKey.obtain(ALIAS, hasSealed(prefs(c))) { newKey() }

    internal fun keyForSave(p: SharedPreferences, make: () -> SecretKey, beforeReset: () -> Unit): SecretKey =
        KeystoreKey.obtainForSave(ALIAS, hasSealed(p), make, beforeReset = beforeReset)

    private fun markResetCredentials(p: SharedPreferences) {
        // The alias sealed every saved credential. Keep the old entries and mark each one before deleting the alias.
        val keys = p.all.keys.filter { it.startsWith(KEY_PREFIX) }
        if (keys.isEmpty()) return
        val edit = p.edit()
        for (name in keys) {
            val service = name.removePrefix(KEY_PREFIX)
            edit.putBoolean(BAD_PREFIX + service, true).remove(PAIR_PREFIX + service)
        }
        // Even if the disk write fails, commit has applied the marks to memory. Leave them in place and abort.
        check(edit.commit()) { "Could not persist sign-in marks before resetting the debrid Keystore alias" }
    }

    /** iv (12 bytes) followed by the ciphertext, base64 without wrapping. */
    internal fun pack(iv: ByteArray, ciphertext: ByteArray): String =
        Base64.encodeToString(iv + ciphertext, Base64.NO_WRAP)

    private fun encrypt(p: SharedPreferences, plain: String, beforeReset: () -> Unit): String {
        val cipher = Cipher.getInstance(TRANSFORM)
        cipher.init(Cipher.ENCRYPT_MODE, keyForSave(p, ::newKey, beforeReset))
        return pack(cipher.iv, cipher.doFinal(plain.toByteArray(Charsets.UTF_8)))
    }

    /** What opening a saved key came to. */
    sealed class Read {
        data class Key(val plain: String) : Read()

        /** Nothing can open this ciphertext any more (the Keystore key is gone or changed, or the bytes are damaged). */
        object Dead : Read()

        /** The Keystore failed for now (after boot, an OEM hiccup). The key may open next time. */
        object Later : Read()
    }

    private fun decrypt(c: Context, packed: String): Read {
        val raw = try { Base64.decode(packed, Base64.NO_WRAP) } catch (_: IllegalArgumentException) { return Read.Dead }
        if (raw.size <= 12) return Read.Dead
        return try {
            val cipher = Cipher.getInstance(TRANSFORM)
            cipher.init(Cipher.DECRYPT_MODE, secretKey(c), GCMParameterSpec(GCM_TAG_BITS, raw, 0, 12))
            Read.Key(String(cipher.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8))
        } catch (_: AEADBadTagException) {
            Read.Dead
        } catch (_: InvalidKeyException) {
            // Includes KeyPermanentlyInvalidatedException.
            Read.Dead
        } catch (_: Exception) {
            Read.Later
        }
    }

    /** A new credential becomes usable only after its sealed key and account are saved together. */
    fun save(c: Context, service: DebridService, token: String, accountJson: String): Boolean = synchronized(lock) {
        val t = token.trim()
        if (t.isEmpty()) return false
        val p = prefs(c)
        val packed = sealForSave(p, ::suspendSessions) { beforeReset -> encrypt(p, t, beforeReset) } ?: return false
        saveSealed(p, service, packed, accountJson)
    }

    private fun suspendSessions() {
        check(Json.parseObject(NativeCore.nativeSuspendDebridSessions())["ok"] == true) {
            "Could not suspend debrid sessions before resetting the Keystore alias"
        }
    }

    /** Called under [lock] so a reader cannot see an invalidated key as usable during the reset. */
    internal fun sealForSave(p: SharedPreferences, suspendSessions: () -> Unit, seal: (() -> Unit) -> String): String? = try {
        seal {
            suspendSessions()
            markResetCredentials(p)
        }
    } catch (e: Exception) {
        Log.w("DebridTokenStore", "Could not seal the debrid credential", e)
        null
    }

    /** The caller holds [lock] across this write and any rollback. */
    internal fun saveSealed(p: SharedPreferences, service: DebridService, sealed: String, accountJson: String): Boolean {
        if (accountId(accountJson) == null) return false
        val key = KEY_PREFIX + service.wire
        val account = ACCOUNT_PREFIX + service.wire
        val bad = BAD_PREFIX + service.wire
        val pair = PAIR_PREFIX + service.wire
        val previousKey = p.getString(key, null)
        val previousAccount = p.getString(account, null)
        val previousBad = if (p.contains(bad)) p.getBoolean(bad, false) else null
        val previousProof = p.getString(pair, null)
        if (p.edit().putPair(service, sealed, accountJson).remove(bad).commit()) return true

        // SharedPreferences changes its in-memory map before writing to disk. Restore it under the store lock so
        // readers and later editors see the last accepted pair, even if the rollback write also fails.
        val rollback = p.edit().putString(key, previousKey).putString(account, previousAccount).putString(pair, previousProof)
        if (previousBad == null) rollback.remove(bad) else rollback.putBoolean(bad, previousBad)
        if (!rollback.commit()) Log.w("DebridTokenStore", "Could not confirm credential rollback for ${service.wire}")
        return false
    }

    private fun accountId(accountJson: String?): String? =
        (Json.parseObject(accountJson)["account_id"] as? String)?.takeUnless { it.isBlank() }

    private fun pairProof(service: DebridService, sealed: String, accountJson: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest("${service.wire}\u0000$sealed\u0000$accountJson".toByteArray(Charsets.UTF_8))
            .joinToString("") { it.toUByte().toString(16).padStart(2, '0') }

    private fun SharedPreferences.Editor.putPair(service: DebridService, sealed: String, accountJson: String) =
        putString(KEY_PREFIX + service.wire, sealed)
            .putString(ACCOUNT_PREFIX + service.wire, accountJson)
            .putString(PAIR_PREFIX + service.wire, pairProof(service, sealed, accountJson))

    internal data class RestorePair(val sealed: String, val accountId: String)
    internal data class RestoreRead(val pair: RestorePair, val key: Read)

    internal fun restorePair(p: SharedPreferences, service: DebridService): RestorePair? {
        if (p.getBoolean(BAD_PREFIX + service.wire, false)) return null
        val proof = p.getString(PAIR_PREFIX + service.wire, null) ?: return null
        val sealed = p.getString(KEY_PREFIX + service.wire, null) ?: return null
        val json = p.getString(ACCOUNT_PREFIX + service.wire, null) ?: return null
        if (proof != pairProof(service, sealed, json)) return null
        val id = accountId(json) ?: return null
        return RestorePair(sealed, id)
    }

    internal fun readForRestore(c: Context, service: DebridService): RestoreRead? = synchronized(lock) {
        val pair = restorePair(prefs(c), service) ?: return null
        RestoreRead(pair, decrypt(c, pair.sealed))
    }

    internal fun isCurrentRestore(c: Context, service: DebridService, pair: RestorePair): Boolean = synchronized(lock) {
        restorePair(prefs(c), service) == pair
    }

    /**
     * The sealed key of a service whose account was never recorded beside it. Versions before the proof saved keys this
     * way, so this is every signed-in user's first start after the update. The key is good until the service says
     * otherwise, but the saved account ID proves nothing. A proof that no longer matches is not this case: the two
     * entries were written apart, and only a new sign-in settles that.
     */
    internal fun unprovenKey(p: SharedPreferences, service: DebridService): String? {
        if (p.getBoolean(BAD_PREFIX + service.wire, false) || p.contains(PAIR_PREFIX + service.wire)) return null
        return p.getString(KEY_PREFIX + service.wire, null)
    }

    /** Saves what the service said about an unproven key. False when that key was replaced, refused or removed since. */
    internal fun proveKey(p: SharedPreferences, service: DebridService, sealed: String, accountJson: String): Boolean =
        unprovenKey(p, service) == sealed && saveSealed(p, service, sealed, accountJson)

    /** Marks an unproven key refused, unless another key took its place. */
    internal fun refuseUnproven(p: SharedPreferences, service: DebridService, sealed: String) {
        if (unprovenKey(p, service) == sealed) markBad(p, service)
    }

    internal data class UnprovenRead(val sealed: String, val key: Read)

    /**
     * What the service last said about an unproven key without settling whose it is, when (wall clock, ms), and how many
     * times in a row it has answered like that.
     */
    internal data class LastCheck(val code: String, val at: Long, val times: Int = 1)

    /**
     * Keeps the service's last answer about the unproven key, so a new process does not ask again too soon. Null when
     * the service was not reached. It is saved with a proof of the key it is about, so it never counts for another.
     */
    internal fun saveCheck(p: SharedPreferences, service: DebridService, code: String?, now: Long, times: Int = 1) {
        val name = CHECK_PREFIX + service.wire
        val sealed = unprovenKey(p, service)
        if (code == null || sealed == null) {
            if (p.contains(name)) p.edit().remove(name).apply()
        } else {
            p.edit().putString(name, "$now $code ${pairProof(service, sealed, code)} $times").apply()
        }
    }

    internal fun lastCheck(p: SharedPreferences, service: DebridService, now: Long): LastCheck? {
        val sealed = unprovenKey(p, service) ?: return null
        val parts = p.getString(CHECK_PREFIX + service.wire, null)?.split(' ')?.takeIf { it.size in 3..4 } ?: return null
        val (at, code, proof) = parts
        // An answer saved by a version that did not count them is the first.
        val times = parts.getOrNull(3)?.toIntOrNull() ?: 1
        val time = at.toLongOrNull() ?: return null
        if (proof != pairProof(service, sealed, code)) return null
        if (time <= now) return LastCheck(code, time, times)
        // The clock was set back. Counted from now on, or the wait would last until the old date comes round.
        saveCheck(p, service, code, now, times)
        return LastCheck(code, now, times)
    }

    internal fun saveCheck(c: Context, service: DebridService, code: String?, times: Int = 1) =
        synchronized(lock) { saveCheck(prefs(c), service, code, System.currentTimeMillis(), times) }

    internal fun lastCheck(c: Context, service: DebridService): LastCheck? =
        synchronized(lock) { lastCheck(prefs(c), service, System.currentTimeMillis()) }

    internal fun isUnproven(c: Context, service: DebridService): Boolean = synchronized(lock) {
        unprovenKey(prefs(c), service) != null
    }

    internal fun readUnproven(c: Context, service: DebridService): UnprovenRead? = synchronized(lock) {
        val sealed = unprovenKey(prefs(c), service) ?: return null
        UnprovenRead(sealed, decrypt(c, sealed))
    }

    internal fun proveKey(c: Context, service: DebridService, sealed: String, accountJson: String): Boolean =
        synchronized(lock) { proveKey(prefs(c), service, sealed, accountJson) }

    internal fun refuseUnproven(c: Context, service: DebridService, sealed: String) =
        synchronized(lock) { refuseUnproven(prefs(c), service, sealed) }

    /** Opens the saved key. Changes nothing: the debug-log export reads keys through here too. */
    fun read(c: Context, service: DebridService): Read? = synchronized(lock) {
        val packed = prefs(c).getString(KEY_PREFIX + service.wire, null) ?: return null
        decrypt(c, packed)
    }

    /** The saved key, or null when none is saved or it can't be opened right now. Never changes the store. */
    fun get(c: Context, service: DebridService): String? = (read(c, service) as? Read.Key)?.plain

    fun forget(c: Context, service: DebridService) = synchronized(lock) { forgetLocked(c, service) }

    private fun forgetLocked(c: Context, service: DebridService) {
        prefs(c).edit().remove(KEY_PREFIX + service.wire).remove(BAD_PREFIX + service.wire)
            .remove(ACCOUNT_PREFIX + service.wire).remove(PAIR_PREFIX + service.wire)
            .remove(CHECK_PREFIX + service.wire).apply()
    }

    /** What the service last said about the account (name, plan, end date): never the key. JSON text. */
    fun saveAccount(c: Context, service: DebridService, json: String) = synchronized(lock) {
        saveAccount(prefs(c), service, json)
    }

    internal fun saveAccount(p: SharedPreferences, service: DebridService, json: String) {
        val current = restorePair(p, service)
        val edit = p.edit()
        if (current != null && current.accountId == accountId(json)) {
            // A display refresh can rewrite a proven pair for the same identity.
            edit.putPair(service, current.sealed, json)
        } else {
            edit.putString(ACCOUNT_PREFIX + service.wire, json).remove(PAIR_PREFIX + service.wire)
        }
        edit.apply()
    }

    /** [checking]: the key waits for the service to say whose it is (see [unprovenKey]). */
    internal data class SavedAccount(val hasKey: Boolean, val canRestore: Boolean, val checking: Boolean, val json: String?)

    internal fun savedAccount(c: Context, service: DebridService): SavedAccount = synchronized(lock) {
        val p = prefs(c)
        SavedAccount(
            hasKey = p.contains(KEY_PREFIX + service.wire),
            canRestore = restorePair(p, service) != null,
            checking = unprovenKey(p, service) != null,
            json = p.getString(ACCOUNT_PREFIX + service.wire, null),
        )
    }

    fun account(c: Context, service: DebridService): String? = synchronized(lock) {
        prefs(c).getString(ACCOUNT_PREFIX + service.wire, null)
    }

    fun hasKey(c: Context, service: DebridService): Boolean = synchronized(lock) {
        prefs(c).contains(KEY_PREFIX + service.wire)
    }

    fun setBad(c: Context, service: DebridService) = synchronized(lock) { markBad(prefs(c), service) }

    private fun markBad(p: SharedPreferences, service: DebridService) {
        p.edit().putBoolean(BAD_PREFIX + service.wire, true).remove(PAIR_PREFIX + service.wire).apply()
    }

    fun isBad(c: Context, service: DebridService): Boolean = synchronized(lock) {
        prefs(c).getBoolean(BAD_PREFIX + service.wire, false)
    }

    /** Every key that opens and isn't marked bad, by service. For the log redactor. Read only. */
    fun usableKeys(c: Context): Map<DebridService, String> {
        val out = linkedMapOf<DebridService, String>()
        for (s in DebridService.values()) {
            if (isBad(c, s)) continue
            get(c, s)?.let { out[s] = it }
        }
        return out
    }
}
