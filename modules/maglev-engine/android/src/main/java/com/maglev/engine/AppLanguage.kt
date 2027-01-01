package com.maglev.engine

import android.app.LocaleManager
import android.content.Context
import android.content.res.Resources
import android.os.Build
import android.os.LocaleList
import java.util.Locale

/**
 * The app's language for everything that runs without screens. Android 13 and later keeps a language for each app and
 * shows it in the phone's settings, so there it is read from Android. Older phones use the choice the app saved here.
 */
internal object AppLanguage {
    const val SYSTEM = "system"
    val TAGS = listOf("en", "es", "ko", "zh-Hans", "zh-Hant", "ja")
    private const val PREFS = "maglev_app_language"
    private const val KEY_AGREED = "agreed"
    /** The choice from before Android 13. Kept apart: after the update Android's value is empty, and next to an older agreement that would read as a pick of the phone's language. */
    private const val KEY_CHOSEN = "chosen"
    private val ANDROID_KEEPS_IT = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU

    /** The language Maglev has for a phone's tag, English when it has none. The same rules as pickCatalogLocale in TypeScript. */
    fun pick(tag: String?): String {
        val parts = tag.orEmpty().trim().replace('_', '-').lowercase(Locale.ROOT).split("-u-")[0].split('-')
        if (parts[0] != "zh") return TAGS.firstOrNull { it == parts[0] } ?: "en"
        return when (parts.getOrNull(1)) {
            null, "hans", "cn", "sg" -> "zh-Hans"
            "hant", "tw", "hk", "mo" -> "zh-Hant"
            else -> "en"
        }
    }

    /**
     * An Experimental language needs an explicit choice. Following the phone only uses approved ones. A choice this
     * build no longer has counts as following the phone.
     */
    fun resolve(choice: String?, phone: String?, approved: List<String>, available: List<String>): String =
        choice?.takeIf { it in available } ?: pick(phone).takeIf { it in approved } ?: "en"

    private fun available(c: Context) = c.resources.getStringArray(R.array.maglev_available_languages).asList()

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun agreed(c: Context): String? = prefs(c).getString(if (ANDROID_KEEPS_IT) KEY_AGREED else KEY_CHOSEN, null)

    /** Android's choice, or the older one until the app and Android have agreed for the first time. */
    fun choice(android: String?, agreed: String?, chosen: String?): String? =
        android?.takeIf { it != SYSTEM || agreed != null } ?: agreed ?: chosen

    /** Android's own choice for Maglev, or null before Android 13 or when Android can't say. */
    fun android(c: Context): String? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null
        // Every process start comes through here, so a phone whose service fails gets the saved choice and not a crash.
        val locales = runCatching { c.getSystemService(LocaleManager::class.java).applicationLocales }.getOrNull() ?: return null
        return if (locales.isEmpty) SYSTEM else pick(locales[0].toLanguageTag())
    }

    /** The phone's language without the app's own choice. */
    fun phone(c: Context): String {
        val system = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            runCatching { c.getSystemService(LocaleManager::class.java).systemLocales }.getOrNull()
        } else null
        val locales = system ?: Resources.getSystem().configuration.locales
        return if (locales.isEmpty) "en" else locales[0].toLanguageTag()
    }

    fun tag(c: Context): String = resolve(
        choice(android(c), agreed(c), prefs(c).getString(KEY_CHOSEN, null)), phone(c), c.resources.getStringArray(R.array.maglev_approved_languages).asList(), available(c),
    )

    /** Android first, the agreement last: a stop in between leaves Android's newer value, which the next start keeps. */
    fun set(c: Context, choice: String) {
        val value = if (choice in available(c)) choice else SYSTEM
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && android(c) != value) {
            c.getSystemService(LocaleManager::class.java).applicationLocales =
                if (value == SYSTEM) LocaleList.getEmptyLocaleList() else LocaleList.forLanguageTags(value)
        }
        prefs(c).edit().putString(if (ANDROID_KEEPS_IT) KEY_AGREED else KEY_CHOSEN, value).commit()
        refreshTexts(c)
    }
}
