package com.maglev.engine

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * BOOT_COMPLETED and MY_PACKAGE_REPLACED run [RestartEntry].
 * BOOT_COMPLETED comes after the first unlock, or right after the start on a phone with no lock screen. The receiver is
 * not directBootAware: a process Android starts before the unlock gets no provider that isn't, androidx.startup's
 * included. Android adds the missing ones at the unlock only to a process that started while the storage key was still
 * closed, and with no lock screen it is open by then. WorkManager would then never be initialised there, and the
 * feeds, filter lists and retries not scheduled.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        when (intent?.action) {
            Intent.ACTION_BOOT_COMPLETED -> RestartEntry.run(context, RestartEntryKind.BootCompleted)
            Intent.ACTION_MY_PACKAGE_REPLACED -> RestartEntry.run(context, RestartEntryKind.PackageReplaced)
            else -> Unit
        }
    }
}
