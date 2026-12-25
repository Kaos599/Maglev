package com.maglev.engine.permissions

import android.Manifest
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.maglev.engine.EngineHost
import com.maglev.engine.storage.AllFilesAccess

object PermissionHelper {
    private const val PREFS = "maglev_permissions"
    private const val KEY_ASKED_NOTIF = "asked_notifications"
    private const val KEY_NO_ALL_FILES_PAGE = "no_all_files_page"

    fun markNotificationsAsked(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_ASKED_NOTIF, true).apply()
    }

    private fun notifications(context: Context): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
            if (granted) return "granted"
            val asked = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ASKED_NOTIF, false)
            return if (asked) "denied" else "undetermined"
        }
        return if (NotificationManagerCompat.from(context).areNotificationsEnabled()) "granted" else "denied"
    }

    private fun legacyStorage(context: Context): String {
        // Android 10 too: the app uses its legacy storage mode, where writing to Download still needs the permission.
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.Q) return "n/a"
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) ==
            PackageManager.PERMISSION_GRANTED
        return if (granted) "granted" else "denied"
    }

    /**
     * Android's access to all files, read afresh: "on", "off", or "unavailable" where nobody can give it (Android 10 and
     * older, a build without the permission, a phone that has no settings page for it). Only "off" holds the app back.
     */
    fun allFiles(context: Context): String {
        val state = AllFilesAccess.state(context)
        if (state != AllFilesAccess.OFF) return state
        val missingOn = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_NO_ALL_FILES_PAGE, null)
        return allFilesAnswer(state, missingOn, Build.FINGERPRINT)
    }

    /** [missingOn]: the Android build on which neither settings page existed. An update of Android may bring one. */
    internal fun allFilesAnswer(state: String, missingOn: String?, build: String): String =
        if (state == AllFilesAccess.OFF && missingOn == build) AllFilesAccess.UNAVAILABLE else state

    /** True while Android would refuse Maglev new files outside Download and the user can change that. */
    fun allFilesOff(context: Context): Boolean = allFiles(context) == AllFilesAccess.OFF

    /**
     * Opens Android's page with the switch for this app, or the list of apps that have one. Returns an error message or
     * null. A phone where Android says neither page exists can't give the access, so that is remembered.
     */
    fun openAllFilesSettings(context: Context): String? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "Not on this version of Android"
        val pages = listOf(
            Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).setData(Uri.parse("package:" + context.packageName)),
            Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION),
        )
        var error: String? = null
        val missing = mutableListOf<Boolean>()
        for (page in pages) {
            try {
                context.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return null
            } catch (e: Exception) {
                error = e.message
                missing.add(e is ActivityNotFoundException)
            }
        }
        if (neitherPageExists(missing)) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_NO_ALL_FILES_PAGE, Build.FINGERPRINT).apply()
        }
        return error ?: "Android has no page for this access"
    }

    /**
     * [missing]: for each page that did not open, whether Android said there is no such page. Any other failure may pass,
     * so it must not let the app go on without the access.
     */
    internal fun neitherPageExists(missing: List<Boolean>): Boolean = missing.isNotEmpty() && missing.all { it }

    /** "n/a" below API 36 (no Live Updates). Otherwise NotificationManager.canPostPromotedNotifications(). */
    private fun liveUpdates(context: Context): String {
        if (Build.VERSION.SDK_INT < 36) return "n/a"
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return "n/a"
        return try {
            if (nm.canPostPromotedNotifications()) "granted" else "denied"
        } catch (_: Throwable) {
            "n/a"
        }
    }

    fun status(context: Context): Map<String, Any?> {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        return linkedMapOf(
            "ok" to true,
            "notifications" to notifications(context),
            "batteryUnrestricted" to (pm?.isIgnoringBatteryOptimizations(context.packageName) == true),
            "legacyStorage" to legacyStorage(context),
            "allFiles" to allFiles(context),
            "liveUpdates" to liveUpdates(context),
            // What a failed video download needs to reach you: notifications on and the Problems channel not blocked.
            "videoAlerts" to (if (com.maglev.engine.videosites.VideoNotices.canPost(context)) "granted" else "denied"),
            "backgroundKills" to context.getSharedPreferences(EngineHost.PREFS, Context.MODE_PRIVATE)
                .getInt(EngineHost.KEY_KILLS, 0),
            "oemHint" to oemHint(),
        )
    }

    /** Vendors whose battery managers are known to kill background apps. See dontkillmyapp.com. */
    fun oemHint(): String? {
        val m = Build.MANUFACTURER.lowercase()
        return when {
            "xiaomi" in m || "redmi" in m || "poco" in m -> "xiaomi"
            "samsung" in m -> "samsung"
            "huawei" in m || "honor" in m -> "huawei"
            "oneplus" in m -> "oneplus"
            "oppo" in m || "realme" in m -> "oppo"
            "vivo" in m || "iqoo" in m -> "vivo"
            else -> null
        }
    }

    /** Opens the exemption dialog, falling back to the battery optimization list. Returns an error message or null. */
    fun openBatterySettings(context: Context): String? {
        val direct = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
            .setData(Uri.parse("package:" + context.packageName))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(direct)
            return null
        } catch (_: Exception) {
            // fall through
        }
        return try {
            context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            null
        } catch (e: Exception) {
            e.message ?: "Battery settings are not available"
        }
    }

    /** Opens the Live Updates page of this app's settings. Returns an error message or null. */
    fun openLiveUpdateSettings(context: Context): String? {
        val pkg = Uri.parse("package:" + context.packageName)
        if (Build.VERSION.SDK_INT >= 36) {
            try {
                context.startActivity(
                    // Literal of Settings.ACTION_MANAGE_APP_PROMOTED_NOTIFICATIONS (API 36), so compile
                    // never depends on the SDK stub carrying the constant; the catch falls back.
                    Intent("android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS").setData(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
                return null
            } catch (_: Exception) {
                // fall through to the app notification settings
            }
        }
        return com.maglev.engine.service.Notifications.openAppSettings(context)
    }
}
