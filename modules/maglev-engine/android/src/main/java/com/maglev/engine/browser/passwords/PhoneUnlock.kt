package com.maglev.engine.browser.passwords

import android.app.Activity
import android.app.KeyguardManager
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import androidx.annotation.RequiresApi
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Android's own "is it you" question. Android 11 and later: one prompt that takes a strong fingerprint or face, or the
 * screen lock. Android 10 and older: the phone's confirm screen, which takes a fingerprint too. Its answer comes back as
 * an activity result, and Maglev is paused meanwhile.
 */
internal class PhoneUnlock(private val activity: () -> Activity?) : Unlock {
    @Volatile private var waiting: CompletableDeferred<PwCode?>? = null

    /** [PasswordDesk] never asks twice at a time. */
    override suspend fun ask(why: UnlockFor) {
        val problem = withContext(Dispatchers.Main) {
            val a = activity()?.takeIf { !it.isFinishing && !it.isDestroyed }
            val answer = CompletableDeferred<PwCode?>()
            waiting = answer
            try {
                when {
                    a == null -> answer.complete(PwCode.UNLOCK_FAILED)
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> prompt(a, why.text, answer)
                    else -> confirm(a, why.text, answer)
                }
            } catch (_: RuntimeException) {
                answer.complete(PwCode.UNLOCK_FAILED)
            }
            try { answer.await() } finally { waiting = null }
        }
        if (problem != null) fail(problem)
    }

    /** True when it was the answer to this question. */
    fun answered(requestCode: Int, resultCode: Int): Boolean {
        if (requestCode != REQUEST) return false
        if (resultCode == Activity.RESULT_OK) waiting?.complete(null) else waiting?.completeExceptionally(UnlockClosed())
        return true
    }

    /** The activity is gone, and its answer with it. */
    fun activityGone() {
        waiting?.complete(PwCode.UNLOCK_CANCELLED)
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun prompt(a: Activity, why: String, answer: CompletableDeferred<PwCode?>) {
        val kinds = BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        // No cancel button: Android refuses one next to the screen lock, and Back does the same.
        val prompt = BiometricPrompt.Builder(a).setTitle(TITLE).setDescription(why).setAllowedAuthenticators(kinds).build()
        prompt.authenticate(CancellationSignal(), a.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                answer.complete(null)
            }

            // A finger that didn't match isn't an end: the prompt stays open for the next try.
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                if (errorCode == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED) answer.completeExceptionally(UnlockClosed())
                else answer.complete(when (errorCode) {
                    BiometricPrompt.BIOMETRIC_ERROR_CANCELED -> PwCode.UNLOCK_CANCELLED
                    BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT, BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT -> PwCode.UNLOCK_LOCKED
                    BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL -> PwCode.NO_SCREEN_LOCK
                    else -> PwCode.UNLOCK_FAILED
                })
            }
        })
    }

    @Suppress("DEPRECATION")
    private fun confirm(a: Activity, why: String, answer: CompletableDeferred<PwCode?>) {
        val intent = a.getSystemService(KeyguardManager::class.java)?.createConfirmDeviceCredentialIntent(TITLE, why)
        // Null means there is no screen lock.
        if (intent == null) answer.complete(PwCode.NO_SCREEN_LOCK) else a.startActivityForResult(intent, REQUEST)
    }

    companion object {
        private const val REQUEST = 7422
        private const val TITLE = "Confirm it's you"
    }
}
