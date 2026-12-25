package com.maglev.engine.browser.passwords.page

import com.maglev.engine.browser.passwords.Secret
import org.json.JSONObject

/** What [PasswordScript] says. None of these has a text form that shows what is in it. */
internal sealed class PageSays {
    object Hello : PageSays()
    class Box(val number: Int, val password: Boolean, val name: Boolean) : PageSays()
    object Blur : PageSays()
    class Named(val username: String) : PageSays()
    /** [filled]: the page has had text in a password box that nobody typed, first of all a saved password. */
    class Sent(val fresh: Boolean, val username: String, val password: Secret, val filled: Boolean) : PageSays()
    object LetIn : PageSays()
    object Refused : PageSays()
    class Filled(val fill: Int, val ok: Boolean) : PageSays()

    override fun toString() = "PageSays"

    companion object {
        /** The longest name and password, with every character escaped, and room for the rest. */
        private const val MAX_CHARS = 32_000
        private const val MAX_NAME = 1000
        private const val MAX_PASSWORD = 4000

        /** Null for anything else. The reason is never told or logged: the parser quotes what it read. */
        fun parse(data: String?): PageSays? {
            if (data == null || data.length > MAX_CHARS) return null
            val m = try { JSONObject(data) } catch (_: Exception) { return null }
            return when (m.optString("t")) {
                "hi" -> Hello
                "box" -> Box(m.optInt("n"), m.optBoolean("p"), m.optBoolean("u"))
                "blur" -> Blur
                "named" -> m.optString("u").takeIf { it.isNotEmpty() && it.length <= MAX_NAME }?.let(::Named)
                "sent" -> {
                    val name = m.optString("u")
                    val password = m.optString("p")
                    val kind = m.optString("k")
                    if (password.isEmpty() || password.length > MAX_PASSWORD || name.length > MAX_NAME || (kind != "new" && kind != "login")) null
                    else Sent(kind == "new", name, Secret(password), filled = m.optBoolean("f", true))
                }
                "in" -> LetIn
                "no" -> Refused
                "filled" -> Filled(m.optInt("k"), m.optBoolean("ok"))
                else -> null
            }
        }
    }
}
