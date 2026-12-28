package com.maglev.engine.browser.passwords

import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.UserNotAuthenticatedException
import com.maglev.engine.KeystoreKey
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.KeyStoreException
import java.security.PrivateKey
import java.security.spec.MGF1ParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.OAEPParameterSpec
import javax.crypto.spec.PSource

/**
 * Two kinds of key in Android's Keystore. The list key opens the document at any time. A password key needs the person's
 * unlock for its private half and is erased by Android when the screen lock is turned off; its public half seals without
 * asking. What Android promises, with sources: specs/password-store/README.md. Blocking.
 */
internal class KeystoreCrypto(private val context: Context) : PasswordCrypto {
    override fun hasScreenLock(): Boolean = context.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true

    // The list key

    override fun sealList(key: ByteArray, sealed: Boolean): ByteArray = listKey {
        val cipher = Cipher.getInstance(LIST_CIPHER)
        cipher.init(Cipher.ENCRYPT_MODE, KeystoreKey.obtain(LIST, sealed) { makeListKey() })
        cipher.iv + cipher.doFinal(key)
    }

    override fun openList(data: ByteArray): ByteArray = listKey {
        if (data.size <= IV) throw AEADBadTagException()
        val cipher = Cipher.getInstance(LIST_CIPHER)
        cipher.init(Cipher.DECRYPT_MODE, KeystoreKey.obtain(LIST, true) { makeListKey() }, GCMParameterSpec(TAG_BITS, data, 0, IV))
        cipher.doFinal(data, IV, data.size - IV)
    }

    /** A key that is gone or doesn't fit can't come back, so that is "can't be read". Anything else may work in a moment. */
    private fun listKey(block: () -> ByteArray): ByteArray = try {
        block()
    } catch (e: Exception) {
        val gone = e.has<AEADBadTagException>() || listKeyGone()
        fail(if (gone) PwCode.STORE_UNREADABLE else PwCode.BUSY)
    }

    private fun listKeyGone(): Boolean = try {
        !keyStore().containsAlias(LIST) && try {
            answers.listKeyGone { makeListKey(it) }
        } finally {
            keyStore().deleteEntry(LIST + KeyAnswers.CHECK)
        }
    } catch (_: Exception) {
        false
    }

    private fun makeListKey(name: String = LIST): SecretKey = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).run {
        init(
            KeyGenParameterSpec.Builder(name, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        generateKey()
    }

    // The password keys

    override fun newKey(): String {
        if (!hasScreenLock()) fail(PwCode.NO_SCREEN_LOCK)
        val id = KeyAnswers.name(PREFIX + Hex.of(Aead.random(8)), Build.VERSION.SDK_INT)
        try {
            val spec = KeyGenParameterSpec.Builder(id, KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(2048)
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
                .setUserAuthenticationRequired(true)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                spec.setUserAuthenticationParameters(OPEN_SECONDS, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
            } else {
                @Suppress("DEPRECATION")
                spec.setUserAuthenticationValidityDurationSeconds(OPEN_SECONDS)
            }
            val maker = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, STORE)
            maker.initialize(spec.build())
            maker.generateKeyPair()
        } catch (_: Exception) {
            fail(if (hasScreenLock()) PwCode.BUSY else PwCode.NO_SCREEN_LOCK)
        }
        return id
    }

    override fun keyState(id: String): KeyState = answers.state(id)
    override fun mayBeDead(id: String): Boolean = answers.mayBeDead(id)

    override fun wrap(id: String, key: ByteArray): ByteArray = try {
        val half = keyStore().getCertificate(id).publicKey
        // Android 6 held the public half to the rules of the private one. A copy outside the Keystore is free of them.
        val free = KeyFactory.getInstance(half.algorithm).generatePublic(X509EncodedKeySpec(half.encoded))
        val cipher = Cipher.getInstance(KEY_CIPHER)
        cipher.init(Cipher.ENCRYPT_MODE, free, OAEP)
        cipher.doFinal(key)
    } catch (_: Exception) {
        fail(PwCode.BUSY)
    }

    override fun unwrap(id: String, data: ByteArray): ByteArray = try {
        val key = keyStore().getKey(id, null) as? PrivateKey ?: throw KeyStoreException("no key")
        opener(key).doFinal(data)
    } catch (e: Exception) {
        when {
            e.has<UserNotAuthenticatedException>() -> throw NeedsUnlock()
            keyState(id).erased -> fail(PwCode.KEY_LOST)
            else -> fail(PwCode.BUSY)
        }
    }

    override fun dropKeys(keep: Set<String>) {
        try {
            val store = keyStore()
            for (alias in store.aliases().toList()) if (alias.startsWith(PREFIX) && alias !in keep) {
                // Android 8.1 can't delete a key that it can't read any more. The others must go all the same.
                try { store.deleteEntry(alias) } catch (_: KeyStoreException) { }
            }
        } catch (_: Exception) {
            // A key nothing uses is left behind. The next change of keys tries again.
        }
    }

    override fun dropListKey() {
        try {
            keyStore().deleteEntry(LIST)
        } catch (_: Exception) {
            // It opens nothing any more: the file is gone.
        }
    }

    private val answers = KeyAnswers(Build.VERSION.SDK_INT, LIST, { hasScreenLock() }, object : KeyQuestions {
        override fun open(alias: String): Boolean {
            val key = keyStore().getKey(alias, null) ?: return false
            if (key is PrivateKey) opener(key)
            return true
        }

        override fun names(): Set<String> = keyStore().aliases().toList().toSet()
    })

    private fun opener(key: PrivateKey): Cipher = Cipher.getInstance(KEY_CIPHER).apply { init(Cipher.DECRYPT_MODE, key, OAEP) }

    private fun keyStore(): KeyStore = KeyStore.getInstance(STORE).apply { load(null) }

    companion object {
        private const val STORE = "AndroidKeyStore"
        private const val LIST = "maglev_passwords_list"
        private const val PREFIX = "maglev_passwords_key_"
        private const val LIST_CIPHER = "AES/GCM/NoPadding"
        private const val KEY_CIPHER = "RSA/ECB/OAEPPadding"
        private const val IV = 12
        private const val TAG_BITS = 128

        /** A little longer than Maglev's own five minutes, so that Maglev's clock is the one that ends them. */
        private const val OPEN_SECONDS = 360

        /** The second digest is SHA-1 because the Keystore of older phones knows no other there. */
        private val OAEP = OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT)
    }
}
