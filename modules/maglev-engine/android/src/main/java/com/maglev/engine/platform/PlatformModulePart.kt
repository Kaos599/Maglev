package com.maglev.engine.platform

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.view.WindowCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * The functions that replace the Expo platform packages: clipboard, haptics, and the status and
 * navigation bar appearance. They live here, out of MaglevEngineModule.definition(), which is at
 * the JVM's 64 KB method limit; definition() calls this once.
 *
 * AsyncFunction DSL: https://docs.expo.dev/modules/module-api/#asyncfunction
 */
internal fun ModuleDefinitionBuilder.platformFunctions(
    context: () -> Context?,
    activity: () -> Activity?,
) {
    // expo-clipboard: setStringAsync / getStringAsync / hasStringAsync.
    Function("clipboardSet") { text: String ->
        val c = context() ?: return@Function false
        val manager = c.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return@Function false
        manager.setPrimaryClip(ClipData.newPlainText("Maglev", text))
        true
    }
    AsyncFunction("clipboardGet") { promise: Promise ->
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
    AsyncFunction("clipboardHas") { promise: Promise ->
        val c = context()
        val manager = c?.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val clip = manager?.primaryClip
        val has = c != null && clip != null && clip.itemCount > 0 &&
            !clip.getItemAt(0).coerceToText(c).isNullOrEmpty()
        promise.resolve(has)
    }

    // expo-haptics: the vocabulary in constants/haptics.ts.
    Function("haptics") { verb: String ->
        vibrate(context(), verb)
    }

    // expo-status-bar / expo-navigation-bar: icon appearance follows the theme.
    Function("setSystemBarsStyle") { dark: Boolean ->
        val a = activity() ?: return@Function
        a.runOnUiThread {
            val window = a.window
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.isAppearanceLightStatusBars = !dark
            controller.isAppearanceLightNavigationBars = !dark
        }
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
