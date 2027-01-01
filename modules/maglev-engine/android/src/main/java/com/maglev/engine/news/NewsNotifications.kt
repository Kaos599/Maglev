package com.maglev.engine.news

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast
import androidx.core.app.NotificationCompat
import com.maglev.engine.R
import com.maglev.engine.text
import kotlin.concurrent.thread

internal object NewsNotifications {
    const val CHANNEL = "maglev_news"
    private const val ID = 0x4e455753
    private const val TOKEN = "news.token"
    private fun manager(c: Context) = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    fun ensureChannel(c: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = manager(c)
        val channelName = text(R.string.maglev_news_channel)
        if (nm.getNotificationChannel(CHANNEL)?.name != channelName) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, channelName, NotificationManager.IMPORTANCE_LOW).apply {
                setShowBadge(false)
                setSound(null, null)
                enableVibration(false)
                enableLights(false)
            })
        }
    }

    /** Never create or modify transfer channels from the reminders switch. */
    fun blocked(c: Context): Boolean {
        if (Build.VERSION.SDK_INT < 26) return false
        ensureChannel(c)
        return (manager(c).getNotificationChannel(CHANNEL)?.importance ?: 0) == NotificationManager.IMPORTANCE_NONE
    }

    fun settings(c: Context) {
        check(Build.VERSION.SDK_INT >= 26)
        blocked(c)
        c.startActivity(Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName)
            .putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    fun permitted(c: Context): Boolean =
        (Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            manager(c).areNotificationsEnabled() && !blocked(c)

    fun active(c: Context): String? {
        val n = manager(c).activeNotifications.firstOrNull { it.id == ID && it.tag == CHANNEL } ?: return null
        return n.notification.extras.getString(TOKEN) ?: ""
    }

    fun cancel(c: Context) = manager(c).cancel(CHANNEL, ID)

    private fun intent(c: Context, token: String, action: String): PendingIntent {
        val dismiss = action == "later" || action == "clear"
        val target = if (dismiss) NewsReceiver::class.java else NewsOpenActivity::class.java
        val i = Intent(c, target).setAction(action).setData(Uri.parse("maglev-news://card/$token/$action"))
        return if (dismiss) PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE)
        else PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE)
    }

    fun token(i: Intent): String? {
        val data = i.data ?: return null
        val token = data.pathSegments.firstOrNull() ?: return null
        return token.takeIf { data.toString() == "maglev-news://card/$it/${i.action}" }
    }

    fun post(c: Context, token: String, kind: String, handOff: (() -> Unit) -> Boolean): Boolean {
        val (title, body) = when (kind) {
            "community" -> text(R.string.maglev_news_community_title) to text(R.string.maglev_news_community_body)
            "browser" -> text(R.string.maglev_news_browser_title) to text(R.string.maglev_news_browser_body)
            "video" -> text(R.string.maglev_news_video_title) to text(R.string.maglev_news_video_body)
            "watches" -> text(R.string.maglev_news_watches_title) to text(R.string.maglev_news_watches_body)
            "support" -> text(R.string.maglev_news_support_title) to text(R.string.maglev_news_support_body)
            "notes" -> text(R.string.maglev_news_notes_title) to text(R.string.maglev_news_notes_body)
            else -> return false
        }
        val b = NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_tile_maglev)
            .setContentTitle(title).setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_LOW).setDefaults(0)
            .setBadgeIconType(NotificationCompat.BADGE_ICON_NONE)
            .setContentIntent(intent(c, token, "open"))
            .setDeleteIntent(intent(c, token, "clear"))
        b.extras.putString(TOKEN, token)
        if (kind == "support") {
            b.addAction(0, text(R.string.maglev_news_star), intent(c, token, "star"))
            b.addAction(0, text(R.string.maglev_news_sponsor), intent(c, token, "sponsor"))
        }
        b.addAction(0, text(R.string.maglev_news_later), intent(c, token, "later"))
        val notification = b.build()
        if (active(c) != null || !permitted(c)) return false
        val nm = manager(c)
        return handOff { nm.notify(CHANNEL, ID, notification) }
    }
}

/** Only non-navigation actions use a receiver. Android forbids notification trampolines. */
class NewsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val token = NewsNotifications.token(intent) ?: return
        val action = intent.action ?: return
        if (action != "later" && action != "clear") return
        val pending = goAsync()
        thread(name = "ReminderAnswer") { // i18n-ok: debug thread name
            try { News.respond(context.applicationContext, token, action) } finally { pending.finish() }
        }
    }
}

/** An immutable explicit activity intent carries only the card token and verb. Never follow a supplied URL. */
class NewsOpenActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val token = NewsNotifications.token(intent)
        val action = intent.action
        if (state != null || token == null || action == null || action !in listOf("open", "star", "sponsor")) {
            finish()
            return
        }
        thread(name = "ReminderOpen") { // i18n-ok: debug thread name
            val kind = News.respond(applicationContext, token, action)
            runOnUiThread {
                if (!isFinishing && !isDestroyed && kind != null) open(kind, action)
                finish()
            }
        }
    }

    private fun open(kind: String, action: String) {
        val target = when (kind) {
            "community" -> "https://www.reddit.com/r/MaglevDownloader/"
            "support" -> if (action == "sponsor") "https://github.com/sponsors/Kaos599" else "https://github.com/Kaos599/Maglev"
            "browser" -> "maglev://browse"
            "video" -> "maglev://add-torrent"
            "watches" -> "maglev://search"
            "notes" -> "maglev://settings/whats-new"
            else -> return
        }
        fun view(url: String) {
            val i = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            if (url.startsWith("maglev://")) i.setPackage(packageName)
            startActivity(i)
        }
        try {
            view(target)
        } catch (_: Exception) {
            runCatching { view("maglev://settings/about") }
            Toast.makeText(this, text(R.string.maglev_news_open_failed), Toast.LENGTH_LONG).show()
        }
    }
}
