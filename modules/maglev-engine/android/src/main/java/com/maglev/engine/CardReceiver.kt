package com.maglev.engine

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * A card is back in the phone. In the manifest, because a missing card alone keeps neither the service nor the process up.
 * Android still sends this one to receivers of apps that don't run
 * (https://developer.android.com/develop/background-work/background-tasks/broadcasts/broadcast-exceptions).
 */
class CardReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action == Intent.ACTION_MEDIA_MOUNTED) RestartEntry.cardBack(context, intent.data?.path)
    }
}
