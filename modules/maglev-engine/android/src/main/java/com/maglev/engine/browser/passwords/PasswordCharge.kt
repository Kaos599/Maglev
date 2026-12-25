package com.maglev.engine.browser.passwords

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.view.autofill.AutofillManager
import com.maglev.engine.browser.MaglevBrowserView

/** The app that fills in and saves sign-ins: the phone's password app or Maglev. Only one of them ever asks. */
internal enum class InCharge(val id: String) {
    PHONE("phone"),
    MAGLEV("maglev");

    companion object {
        /** Null for no choice yet, and for anything that is not one of the two. */
        fun of(id: String?): InCharge? = entries.firstOrNull { it.id == id }
    }
}

/** What Android says about the phone's password app. */
internal enum class PhoneApp {
    /** This phone can't have one: Android 7, or a phone made without autofill. */
    UNSUPPORTED,
    NONE,
    SET,

    /** Android gave no answer. */
    UNKNOWN,
}

/** The rule, free of Android so that a unit test can drive it. */
internal object ChargeRules {
    /**
     * The person's choice, else the phone's password app when there is one. No answer counts as "there is one": a page
     * then gets normal autofill and Maglev stays quiet, so the two can't both ask.
     */
    fun inCharge(chosen: InCharge?, phone: PhoneApp): InCharge = when {
        phone == PhoneApp.UNSUPPORTED -> InCharge.MAGLEV
        chosen != null -> chosen
        phone == PhoneApp.NONE -> InCharge.MAGLEV
        else -> InCharge.PHONE
    }

    fun phoneAppSet(phone: PhoneApp) = phone == PhoneApp.SET || phone == PhoneApp.UNKNOWN
}

/**
 * One browser view's page and who was in charge when it started to load. A new choice counts from the next page, because
 * the page on screen has already told Android what it holds (model: specs/password-owner). Changes on the main thread.
 */
internal class PagePasswords {
    @Volatile var inCharge: InCharge? = null
        private set

    /** Android gets nothing of this page: Maglev is in charge, or no page has started yet. */
    val silent: Boolean get() = inCharge != InCharge.PHONE

    fun started(now: InCharge) {
        inCharge = now
    }

    /** The choice changed. True when the page on screen belongs to the other one, so what it has open must close. */
    fun chosen(next: InCharge): Boolean = inCharge != null && inCharge != next
}

/**
 * The setting "who is in charge of passwords", and the phone's password app as Android describes it. Only a choice the
 * person made is stored. The rest is asked for every time, because the phone's app can change while Maglev runs.
 */
internal object PasswordCharge {
    private const val PREFS = "maglev_password_charge"
    private const val KEY = "passwordManager"

    class Now(val inCharge: InCharge, val chosen: InCharge?, val phone: PhoneApp, private val service: ComponentName?) {
        /** The three fields of PasswordsStatus that say who is in charge and why (handbook/engine-boundary.md). */
        fun fields(context: Context): Map<String, Any?> = mapOf(
            "inCharge" to inCharge.id,
            "chosen" to chosen?.id,
            "phoneApp" to mapOf("set" to ChargeRules.phoneAppSet(phone), "name" to nameOf(context, service)),
        )
    }

    fun now(context: Context, activity: Activity?): Now {
        val chosen = InCharge.of(prefs(context).getString(KEY, null))
        val (phone, service) = phoneApp(context, activity)
        return Now(ChargeRules.inCharge(chosen, phone), chosen, phone, service)
    }

    /** The person's own choice. Pages on screen close what is open and follow from their next load. Any thread. */
    fun choose(context: Context, who: InCharge) {
        prefs(context).edit().putString(KEY, who.id).apply()
        MaglevBrowserView.passwordChargeChanged()
    }

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /**
     * Android 9 and later say which app it is (getAutofillServiceComponentName, API 28). Android 8 says only on or off,
     * and only to a manager that belongs to an activity: for any other context isEnabled is false, which would read as
     * "no app", so without an activity there is no answer. Android 7 has no autofill.
     * https://developer.android.com/reference/android/view/autofill/AutofillManager#getAutofillServiceComponentName()
     * https://android.googlesource.com/platform/frameworks/base/+/refs/heads/oreo-release/core/java/android/view/autofill/AutofillManager.java
     */
    private fun phoneApp(context: Context, activity: Activity?): Pair<PhoneApp, ComponentName?> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return PhoneApp.UNSUPPORTED to null
        return try {
            val manager = (activity ?: context).getSystemService(AutofillManager::class.java)
            when {
                manager == null || !manager.isAutofillSupported -> PhoneApp.UNSUPPORTED to null
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.P -> {
                    val service = manager.autofillServiceComponentName
                    (if (service == null) PhoneApp.NONE else PhoneApp.SET) to service
                }
                activity == null -> PhoneApp.UNKNOWN to null
                else -> (if (manager.isEnabled) PhoneApp.SET else PhoneApp.NONE) to null
            }
        } catch (_: Throwable) {
            // Newer versions throw when the system doesn't answer in time.
            PhoneApp.UNKNOWN to null
        }
    }

    /**
     * What the person knows the app as. The service's own label comes first: Google's service lives in Google Play
     * services, and that name says nothing about passwords. Needs the <queries> entry in the manifest from Android 11.
     */
    private fun nameOf(context: Context, service: ComponentName?): String? {
        if (service == null) return null
        return try {
            val packages = context.packageManager
            packages.getServiceInfo(service, 0).loadLabel(packages).toString().trim().ifEmpty { null }
        } catch (_: Throwable) {
            null
        }
    }

    /** Closes the phone app's open suggestions and forgets what it was going to offer to save. Main thread. */
    fun cancelPhone(context: Context) = tell(context) { it.cancel() }

    /** A sign-in in one of Maglev's own boxes ended: worked means the phone's app may offer to save it. Main thread. */
    fun finishPhone(activity: Activity, worked: Boolean) = tell(activity) { if (worked) it.commit() else it.cancel() }

    private fun tell(context: Context, what: (AutofillManager) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        try {
            context.getSystemService(AutofillManager::class.java)?.let(what)
        } catch (_: Throwable) {
            // Nothing is open then.
        }
    }
}
