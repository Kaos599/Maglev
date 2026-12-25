package com.maglev.engine.news

import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import com.maglev.engine.browser.WebViewSupport
import java.io.File
import java.util.Calendar
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference

/** Only an uninterrupted poll can certify idle. This lock never covers reminder I/O or an engine call. */
internal class NewsActivity {
    private val activityLock = Any()
    private val handoffLock = Any()
    private val sample = ThreadLocal<Any>()
    private var epoch = Any()
    private var admitting = 0
    private var active = true
    private var notifying = false
    private var deferredAdmission: (() -> Unit)? = null

    val busy: Boolean get() = idleToken() == null

    fun idleToken(): Any? = synchronized(activityLock) { if (active) null else epoch }

    fun stillIdle(token: Any?): Boolean = token != null && idleToken() === token

    fun handOff(token: Any?, notify: () -> Unit): Boolean {
        var resume: (() -> Unit)? = null
        try {
            return synchronized(handoffLock) {
                synchronized(activityLock) {
                    if (!stillIdle(token)) return false
                    notifying = true
                }
                try {
                    notify()
                    true
                } finally {
                    synchronized(activityLock) {
                        notifying = false
                        resume = deferredAdmission
                        deferredAdmission = null
                    }
                }
            }
        } finally {
            resume?.invoke()
        }
    }

    fun update(active: Boolean) = synchronized(activityLock) {
        if (active) {
            epoch = Any()
            this.active = true
        } else if (admitting == 0 && sample.get() === epoch) {
            this.active = false
        }
    }

    fun <T> polling(block: () -> T): T {
        val previous = sample.get()
        sample.set(synchronized(activityLock) { epoch })
        return try {
            block()
        } finally {
            if (previous == null) sample.remove() else sample.set(previous)
        }
    }

    fun <T> admitting(block: () -> T): T = track({ synchronized(handoffLock) { enter() } }, block)

    /** Governance can keep applying holds while the Android notification call is in flight. */
    fun <T> tryAdmitting(afterNotification: (() -> Unit)?, block: () -> T): T? {
        synchronized(activityLock) {
            if (notifying) {
                if (afterNotification != null) deferredAdmission = afterNotification
                return null
            }
            enter()
        }
        return admitted(block)
    }

    /** A restrictive hold invalidates the idle observation without waiting for notification I/O. */
    fun <T> restricting(block: () -> T): T = track(::enter, block)

    private fun enter() = synchronized(activityLock) {
        admitting++
        update(true)
    }

    private fun <T> track(begin: () -> Unit, block: () -> T): T {
        begin()
        return admitted(block)
    }

    private fun <T> admitted(block: () -> T): T {
        return try {
            block()
        } finally {
            synchronized(activityLock) {
                admitting--
                update(true)
            }
        }
    }
}

/** Only successful receipt commits acknowledge the engine. No notification is retried. */
object News {
    private val work = NewsActivity()
    private val launches = Any()
    private val arriving = AtomicReference<NewsRelease?>()
    private var reconciled = false
    private var failed = false

    private fun clock(c: Context): NewsTime {
        val calendar = Calendar.getInstance()
        val boot = runCatching { Settings.Global.getInt(c.contentResolver, Settings.Global.BOOT_COUNT) }.getOrDefault(-1)
        val automatic = runCatching { Settings.Global.getInt(c.contentResolver, Settings.Global.AUTO_TIME) == 1 }.getOrDefault(false)
        return NewsTime(calendar.timeInMillis, SystemClock.elapsedRealtime(), boot, calendar.get(Calendar.HOUR_OF_DAY), automatic)
    }

    @Suppress("DEPRECATION")
    private fun installed(c: Context): Pair<String, Long>? = runCatching {
        val info = c.packageManager.getPackageInfo(c.packageName, 0)
        val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
        reminderVersion(requireNotNull(info.versionName)) to code
    }.getOrNull()

    private fun available(c: Context, kind: String) = when (kind) {
        "browser" -> WebViewSupport.available(c) && !WebViewSupport.unprobedLegacy()
        "video" -> File(c.applicationInfo.nativeLibraryDir, "libpython.so").canExecute()
        else -> true
    }

    private fun cancel(c: Context) {
        runCatching { NewsNotifications.cancel(c) }
    }

    private fun status(c: Context, switch: Boolean? = null): Map<String, Any> {
        val blocked = runCatching { NewsNotifications.blocked(c) }.getOrDefault(true)
        return try {
            val state = NewsStore.transact(c) { s, _ ->
                if (switch != null) s.setSwitch(switch)
                if (blocked || !s.enabled) s.clear()
                s
            }
            if (state.card == null) cancel(c)
            newsStatus(state, blocked)
        } catch (_: Exception) {
            failed = true
            cancel(c)
            newsStatus(null, blocked)
        }
    }

    @Synchronized fun newsState(c: Context): Map<String, Any> = status(c)

    @Synchronized fun setNewsEnabled(c: Context, enabled: Boolean): Map<String, Any> = status(c, enabled)

    fun openSettings(c: Context): String? = try {
        NewsNotifications.settings(c)
        null
    } catch (_: Exception) {
        "Reminder settings are unavailable."
    }

    @Synchronized fun noteNewsUse(c: Context, kind: String) {
        try {
            val version = if (kind == "notes") requireNotNull(installed(c)).first else ""
            val withdrawn = NewsStore.transact(c) { s, _ ->
                val before = s.token
                s.use(kind, version)
                before != s.token
            }
            if (withdrawn) cancel(c)
        } catch (_: Exception) {
            failed = true
            cancel(c)
        }
    }

    fun newsReady(c: Context, version: String, hasNotes: Boolean, knownHistory: Boolean, used: List<String>) {
        val app = installed(c) ?: return
        if (version != app.first || version.isBlank()) return
        // Overlapping launch and completion share one decision. Never wait for a later milestone.
        synchronized(launches) {
            arriving.set(NewsRelease(version, app.second, hasNotes, knownHistory, used.toList()))
            synchronized(this) {
                if (arriving.get() != null) process(c, null, true)
            }
        }
    }

    @Suppress("UNUSED_PARAMETER")
    fun <T> admitting(c: Context, block: () -> T): T = work.admitting(block)

    fun <T> tryAdmitting(afterNotification: (() -> Unit)?, block: () -> T): T? =
        work.tryAdmitting(afterNotification, block)

    fun <T> restricting(block: () -> T): T = work.restricting(block)

    @Suppress("UNUSED_PARAMETER")
    fun <T> polling(c: Context, block: () -> T): T = work.polling(block)

    @Suppress("UNUSED_PARAMETER")
    fun activity(c: Context, busy: Boolean) = work.update(busy)

    @Synchronized fun success(c: Context, key: String, live: Boolean, busy: Boolean): Boolean {
        if (key.isBlank()) return false
        if (busy) work.update(true)
        return process(c, key, live)
    }

    private fun process(c: Context, key: String?, live: Boolean): Boolean {
        val release = if (live) arriving.getAndSet(null) else null
        val version = release?.version ?: installed(c)?.first
        val id = UUID.randomUUID().toString()
        var retire = false
        val reserved = try {
            NewsStore.transact(c, key) { s, fresh ->
                val before = s.token
                val now = clock(c)
                if (s.card == "notes" && s.version != version) s.clear()
                // Android may lose a card on restart. Never post its replacement from a replay.
                if (!reconciled || (s.card != null && s.cooled(now))) {
                    val visible = runCatching { NewsNotifications.active(c) }
                    if (visible.isSuccess) {
                        if (visible.getOrNull() != s.token) {
                            retire = true
                            s.clear()
                        }
                    }
                }
                val candidate = release != null || (fresh && s.count in listOf(4L, 19L, 49L))
                val idle = work.idleToken()
                val allow = live && candidate && idle != null && !failed && version != null &&
                    (release != null || version == s.version) && s.enabled &&
                    runCatching { NewsNotifications.permitted(c) }.getOrDefault(false)
                val unavailable = if (allow && fresh && s.count == 19L) {
                    listOf("browser", "video").filterNot { runCatching { available(c, it) }.getOrDefault(false) }.toSet()
                } else emptySet()
                val kind = s.decide(fresh, allow, release, now, id, unavailable)
                if (before != null && before != s.token) retire = true
                kind?.let { Triple(it, s, idle) }
            }
        } catch (_: Exception) {
            failed = true
            cancel(c)
            return false
        }
        reconciled = true
        if (retire) cancel(c)
        if (reserved != null) {
            // The row, receipt and cooldown are durable. A failed final check consumes the opportunity.
            val (kind, state, idle) = reserved
            val sent = runCatching {
                NewsNotifications.post(c, id, kind) { notify ->
                    state.canHandOff(id, clock(c), available(c, kind) && !failed) && work.handOff(idle, notify)
                }
            }.getOrDefault(false)
            if (!sent) {
                runCatching { NewsStore.transact(c) { s, _ -> if (s.token == id) s.clear() } }
                cancel(c)
            }
        }
        return true
    }

    @Synchronized internal fun respond(c: Context, id: String, action: String): String? {
        return try {
            val result = NewsStore.transact(c) { s, _ ->
                val kind = s.card
                if (s.token != id || kind == null) return@transact null
                if (failed || !s.enabled || !NewsNotifications.permitted(c) || (kind == "notes" && s.version != installed(c)?.first)) {
                    s.clear()
                    return@transact ""
                }
                if (s.answer(id, action)) kind else null
            }
            if (result != null) cancel(c)
            result?.takeIf { it.isNotEmpty() }
        } catch (_: Exception) {
            failed = true
            cancel(c)
            null
        }
    }
}
