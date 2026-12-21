package com.maglev.engine.platform

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.view.WindowCompat
import com.maglev.engine.host.JsPromise
import com.maglev.engine.platform.securestore.SecureStore
import java.security.MessageDigest
import java.security.SecureRandom
import android.util.Base64

/**
 * The functions that replace the Expo platform packages: clipboard, haptics, and the status and
 * navigation bar appearance.
 *
 * The module (MaglevEngineModule) declares one ReactMethod per function here; this class holds
 * the Android work so the module file stays a thin bridge.
 */
internal class PlatformPart(
    private val context: () -> Context?,
    private val activity: () -> Activity?,
) {
    // expo-clipboard: setStringAsync / getStringAsync / hasStringAsync.
    fun clipboardSet(text: String): Boolean {
        val c = context() ?: return false
        val manager = c.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
        manager.setPrimaryClip(ClipData.newPlainText("Maglev", text))
        return true
    }

    fun clipboardGet(promise: JsPromise) {
        val c = context()
        val manager = c?.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val clip = manager?.primaryClip
        val text = if (c != null && clip != null && clip.itemCount > 0) {
            clip.getItemAt(0).coerceToText(c)?.toString()
        } else {
            null
        }
        promise.resolve(text)
    }

    fun clipboardHas(promise: JsPromise) {
        val c = context()
        val manager = c?.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val clip = manager?.primaryClip
        val has = c != null && clip != null && clip.itemCount > 0 &&
            !clip.getItemAt(0).coerceToText(c).isNullOrEmpty()
        promise.resolve(has)
    }

    // expo-haptics: the vocabulary in constants/haptics.ts.
    fun haptics(verb: String) {
        vibrate(context(), verb)
    }

    // expo-status-bar / expo-navigation-bar: icon appearance follows the theme.
    fun setSystemBarsStyle(dark: Boolean) {
        val a = activity() ?: return
        a.runOnUiThread {
            val window = a.window
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.isAppearanceLightStatusBars = !dark
            controller.isAppearanceLightNavigationBars = !dark
        }
    }

    // expo-constants: the version and install permission from the package manager, the extras from string resources.
    fun appConfig(): Map<String, Any?> {
        val c = context() ?: return emptyMap<String, Any?>()
        val version = try {
            c.packageManager.getPackageInfo(c.packageName, 0).versionName ?: ""
        } catch (t: Throwable) {
            ""
        }
        val extra = linkedMapOf<String, Any?>()
        val res = c.resources
        // The updater's REQUEST_INSTALL_PACKAGES is what lets a downloaded APK reach the installer.
        // A build without it (a Play build must drop the updater) shows Open, not Install. The
        // package name is read, not assumed: the PR build installs as com.maglev.pr.
        val requested = try {
            c.packageManager.getPackageInfo(c.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions
        } catch (t: Throwable) {
            null
        }
        if (requested != null) {
            extra["canInstallApks"] = requested.contains(Manifest.permission.REQUEST_INSTALL_PACKAGES)
        }
        val homepage = res.getIdentifier("maglev_homepage", "string", c.packageName)
        if (homepage != 0) extra["homepage"] = res.getString(homepage)
        val privacy = res.getIdentifier("maglev_privacy_url", "string", c.packageName)
        if (privacy != 0) extra["privacyUrl"] = res.getString(privacy)
        // Only the PR build defines this (android/app/src/pr): it installs next to the real app.
        val listenPort = res.getIdentifier("maglev_default_listen_port", "integer", c.packageName)
        if (listenPort != 0) extra["defaultListenPort"] = res.getInteger(listenPort)
        val canInstall = res.getIdentifier("maglev_can_install_apks", "bool", c.packageName)
        if (canInstall != 0) extra["canInstallApks"] = res.getBoolean(canInstall)
        return mapOf("version" to version, "extra" to extra)
    }

    // expo-crypto: random bytes and a SHA-256 digest.
    fun cryptoRandomBytes(length: Int): List<Int> {
        val bytes = ByteArray(length.coerceIn(0, 1024 * 1024))
        SecureRandom().nextBytes(bytes)
        return bytes.map { it.toInt() and 0xFF }
    }

    fun cryptoSha256Base64(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(digest, Base64.NO_WRAP)
    }

    // expo-secure-store: Keystore-backed values.
    fun secureStoreGet(name: String, promise: JsPromise) {
        val c = context()
        promise.resolve(if (c == null) null else SecureStore.get(c, name))
    }

    fun secureStoreSet(name: String, value: String, promise: JsPromise) {
        val c = context()
        if (c != null) SecureStore.set(c, name, value)
        promise.resolve(true)
    }

    fun secureStoreDelete(name: String, promise: JsPromise) {
        val c = context()
        if (c != null) SecureStore.delete(c, name)
        promise.resolve(true)
    }
}

/** Maps a haptic verb to a short vibration. Silent when the device has no motor. */
private fun vibrate(context: Context?, verb: String) {
    val c = context ?: return
    val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (c.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        c.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    } ?: return
    if (!vibrator.hasVibrator()) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val effect = when (verb) {
            "select" -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)
            "commit" -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK)
            "done" -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK)
            "warn" -> VibrationEffect.createWaveform(longArrayOf(0, 18, 40, 18), -1)
            "fail" -> VibrationEffect.createWaveform(longArrayOf(0, 30, 50, 30), -1)
            else -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK)
        }
        vibrator.vibrate(effect)
    } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(if (verb == "warn" || verb == "fail") 40L else 12L)
    }
}
