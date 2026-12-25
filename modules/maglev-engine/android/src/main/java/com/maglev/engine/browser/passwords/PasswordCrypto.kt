package com.maglev.engine.browser.passwords

import java.security.GeneralSecurityException
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * LOST: Android erased the key for good, and nothing else gives this answer. SEEMS_LOST: nothing opens the key now and it
 * looks erased, but a failure that passes could look like it, so this is shown and never written down. UNKNOWN: the Keystore
 * gave no clear answer, so nothing may be decided from it.
 */
internal enum class KeyState {
    ALIVE, LOST, SEEMS_LOST, UNKNOWN;

    val erased get() = this == LOST || this == SEEMS_LOST
}

/**
 * The phone's part of the encryption. Everything else in this package that touches a password runs without Android.
 *
 * Failures are [PasswordException] with [PwCode.BUSY] (it may work in a moment), [PwCode.STORE_UNREADABLE] (the list key
 * is gone or doesn't fit), [PwCode.KEY_LOST] or [PwCode.NO_SCREEN_LOCK]. [unwrap] throws [NeedsUnlock] before the unlock.
 */
internal interface PasswordCrypto {
    fun hasScreenLock(): Boolean

    /** Seals the key of the list document. [sealed]: a document exists, so a missing list key may not be replaced. */
    fun sealList(key: ByteArray, sealed: Boolean): ByteArray
    fun openList(data: ByteArray): ByteArray

    /** Makes a key pair whose private half needs the unlock, and returns its name. */
    fun newKey(): String
    fun keyState(id: String): KeyState

    /** ALIVE proves nothing for this key, so nothing new may be sealed with it. */
    fun mayBeDead(id: String): Boolean

    /** With the public half: no unlock. */
    fun wrap(id: String, key: ByteArray): ByteArray

    /** With the private half: only a short while after the unlock. */
    fun unwrap(id: String, data: ByteArray): ByteArray

    /** Deletes every key pair that is not in [keep]. */
    fun dropKeys(keep: Set<String>)
    fun dropListKey()
}

/** AES-GCM and HMAC with keys that Maglev holds itself for the length of one call. */
internal object Aead {
    private const val IV = 12
    private const val TAG_BITS = 128
    private val random = SecureRandom()

    fun random(size: Int) = ByteArray(size).also { random.nextBytes(it) }

    fun newKey() = random(32)

    /** A fresh nonce, then the ciphertext. [bound] must be the same to open it again. */
    fun seal(key: ByteArray, plain: ByteArray, bound: String): ByteArray {
        val iv = random(IV)
        return iv + cipher(Cipher.ENCRYPT_MODE, key, iv, bound).doFinal(plain)
    }

    @Throws(GeneralSecurityException::class)
    fun open(key: ByteArray, data: ByteArray, bound: String): ByteArray {
        if (data.size <= IV) throw GeneralSecurityException("short")
        return cipher(Cipher.DECRYPT_MODE, key, data.copyOf(IV), bound).doFinal(data, IV, data.size - IV)
    }

    fun print(key: ByteArray, bound: String, secret: Secret): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        mac.update(bound.toByteArray(Charsets.UTF_8))
        mac.update(0.toByte())
        return Hex.of(secret.use { mac.doFinal(it) })
    }

    private fun cipher(mode: Int, key: ByteArray, iv: ByteArray, bound: String) = Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(TAG_BITS, iv))
        updateAAD(bound.toByteArray(Charsets.UTF_8))
    }
}
