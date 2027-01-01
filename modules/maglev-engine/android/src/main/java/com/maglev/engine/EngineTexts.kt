package com.maglev.engine

import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import androidx.annotation.PluralsRes
import androidx.annotation.StringRes
import androidx.startup.Initializer
import java.util.Locale

/** Shared by headless workers, the share card and notification models. No Activity or JS runtime is required. */
internal interface Texts {
    fun string(@StringRes id: Int, args: Array<out Any>): String
    fun plural(@PluralsRes id: Int, count: Int, args: Array<out Any>): String
}

@Volatile
internal lateinit var engineTexts: Texts

internal fun text(@StringRes id: Int, vararg args: Any): String = engineTexts.string(id, args)

internal fun quantity(@PluralsRes id: Int, count: Int, vararg args: Any): String =
    engineTexts.plural(id, count, args)

@Volatile
private var textTag = "en"

/** The locale for the numbers in Android's text. Matches formatLocale(). */
internal fun textLocale(): Locale = localeOf(textTag)

private fun localeOf(tag: String): Locale = if (tag == "en") Locale.US else Locale.forLanguageTag(tag)

private fun resourcesFor(context: Context, tag: String): Resources =
    context.createConfigurationContext(Configuration().apply { setLocale(localeOf(tag)) }).resources

/** Binds the text to the language in use now. Work that is already running reads the new one from its next line on. */
internal fun refreshTexts(context: Context) {
    val tag = AppLanguage.tag(context)
    val english = resourcesFor(context, "en")
    engineTexts = if (tag == "en") ResourceTexts(english) else TranslatedTexts(resourcesFor(context, tag), english)
    textTag = tag
}

private class ResourceTexts(private val resources: Resources) : Texts {
    override fun string(id: Int, args: Array<out Any>): String =
        if (args.isEmpty()) resources.getString(id) else resources.getString(id, *args)

    override fun plural(id: Int, count: Int, args: Array<out Any>): String =
        resources.getQuantityString(id, count, *args)
}

/**
 * Android falls back to English for each missing text, but picks the plural form by the target's grammar: one download
 * would read "1 downloads" in Japanese. Text that is the English one goes through English grammar instead.
 */
private class TranslatedTexts(private val target: Resources, private val english: Resources) : Texts {
    private val translated = ResourceTexts(target)
    private val fallback = ResourceTexts(english)

    override fun string(id: Int, args: Array<out Any>): String = translated.string(id, args)

    override fun plural(id: Int, count: Int, args: Array<out Any>): String {
        val missing = target.getQuantityText(id, MANY).toString() == english.getQuantityText(id, MANY).toString()
        return (if (missing) fallback else translated).plural(id, count, args)
    }

    private companion object {
        /** Reads the "other" form in every language Maglev has. */
        const val MANY = 100
    }
}

/** Android creates the provider before the first service, receiver or activity, including after process death.
 * https://developer.android.com/topic/libraries/app-startup */
class EngineTextsInitializer : Initializer<Unit> {
    override fun create(context: Context) {
        refreshTexts(context)
        // The phone's language, or the one it keeps for Maglev, can change while a download runs without screens.
        context.applicationContext.registerComponentCallbacks(object : ComponentCallbacks {
            override fun onConfigurationChanged(newConfig: Configuration) = refreshTexts(context)

            @Deprecated("Android no longer calls this")
            override fun onLowMemory() = Unit
        })
    }

    override fun dependencies(): List<Class<out Initializer<*>>> = emptyList()
}
