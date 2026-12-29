package com.maglev.engine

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

// Match formatLocale() while English is the only approved catalog. In particular, a non-English phone must
// not select a non-English plural category for the English resource fallback.
internal fun textLocale(): Locale = Locale.US

private class ResourceTexts(private val resources: Resources) : Texts {
    override fun string(id: Int, args: Array<out Any>): String =
        if (args.isEmpty()) resources.getString(id) else resources.getString(id, *args)

    override fun plural(id: Int, count: Int, args: Array<out Any>): String =
        resources.getQuantityString(id, count, *args)
}

/** Android creates the provider before the first service, receiver or activity, including after process death.
 * https://developer.android.com/topic/libraries/app-startup */
class EngineTextsInitializer : Initializer<Unit> {
    override fun create(context: Context) {
        val config = Configuration().apply { setLocale(textLocale()) }
        engineTexts = ResourceTexts(context.createConfigurationContext(config).resources)
    }

    override fun dependencies(): List<Class<out Initializer<*>>> = emptyList()
}
