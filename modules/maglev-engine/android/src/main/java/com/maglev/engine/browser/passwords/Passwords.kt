package com.maglev.engine.browser.passwords

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.PersistableBundle
import android.os.SystemClock
import com.maglev.engine.EngineHost
import com.maglev.engine.browser.passwords.file.ExportLogin
import com.maglev.engine.browser.passwords.file.PickedPasswordFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.util.Date

/** Saved passwords on this phone: one [PasswordDesk] for the whole app, made when it is first needed. */
internal object Passwords {
    /** Set by the module: sends an event to JavaScript. */
    @Volatile var emitter: ((String, Map<String, Any?>) -> Unit)? = null
    @Volatile var activity: () -> Activity? = { null }

    /** Whether this phone's WebView can run Maglev's script apart from the page's own. The page script's side sets it. */
    @Volatile var pagesWork: () -> Boolean = { true }

    private val unlock = PhoneUnlock { activity() }
    @Volatile private var made: PasswordDesk? = null

    fun desk(context: Context): PasswordDesk = made ?: synchronized(this) { made ?: make(context.applicationContext).also { made = it } }

    private fun make(app: Context): PasswordDesk {
        val crypto = KeystoreCrypto(app)
        val vault = PasswordVault(
            // Android puts nothing of this folder in a backup. The keys stay on this phone, so a copy would be useless.
            file = DiskStoreFile(File(app.noBackupFilesDir, "passwords")),
            crypto = crypto,
            changed = { revision -> emitter?.invoke("onPasswordsChanged", mapOf("revision" to revision)) },
        )
        return PasswordDesk(
            vault = vault,
            files = Files(app),
            unlock = unlock,
            settings = Switches(app),
            inCharge = { PasswordCharge.now(app, activity()).inCharge },
            hasScreenLock = { crypto.hasScreenLock() },
            // Goes on while the phone sleeps, so five minutes in a pocket count.
            clock = { SystemClock.elapsedRealtime() },
            scope = EngineHost.ioScope,
            io = Dispatchers.IO,
            offerChanged = { offer -> emitter?.invoke("onPasswordOffer", mapOf("offer" to offer)) },
        )
    }

    fun answered(requestCode: Int, resultCode: Int) = unlock.answered(requestCode, resultCode)

    /** Maglev came on screen or left it. */
    fun front(on: Boolean) {
        made?.front(on)
    }

    fun activityDestroyed(finishing: Boolean) {
        unlock.activityGone()
        if (finishing) made?.closed()
    }

    /**
     * With the mark that keeps it out of the preview and the clipboard history (Android 13 and later look at it).
     *
     * The unlock had the focus, and Android tells an app without it nothing about a new clip. Maglev's browser would then
     * go on with the clip it knows and paste the one before, so this waits until the focus is back. Two seconds at most:
     * whoever leaves Maglev right after the unlock still gets the copy.
     */
    suspend fun copy(context: Context, password: Secret) = withContext(Dispatchers.Main) {
        withTimeoutOrNull(2_000) { while (activity()?.hasWindowFocus() == false) delay(20) }
        val clip = ClipData.newPlainText("", password.text())
        clip.description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }

    private class Files(private val app: Context) : PasswordFiles {
        override fun read(uri: String) = PickedPasswordFile.read(app, uri)
        override fun delete(uri: String) = PickedPasswordFile.delete(app, uri)
        override fun export(folderUri: String, logins: List<ExportLogin>) = PickedPasswordFile.export(app, folderUri, logins, Date())
    }

    private class Switches(app: Context) : PasswordSettings {
        private val prefs = app.getSharedPreferences("maglev_password_switches", Context.MODE_PRIVATE)
        override var asking: Boolean
            get() = prefs.getBoolean("asking", true)
            set(value) { prefs.edit().putBoolean("asking", value).apply() }
        override var lineShown: Boolean
            get() = prefs.getBoolean("lineShown", false)
            set(value) { prefs.edit().putBoolean("lineShown", value).apply() }
    }
}
