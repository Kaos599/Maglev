package com.maglev.engine.browser

/** What a pull request build may write to the log about a page's console message. Pure Kotlin, for the JVM tests. */
internal object ConsoleText {
    // Up to the next space: brackets and quotes are allowed in an address, so an address must not end at one, or the
    // query behind it stays in the message.
    private val ADDRESS = Regex("""(?:https?|wss?)://\S+""", RegexOption.IGNORE_CASE) // i18n-ok: pattern for redacting network addresses in debug logs
    private val SIGN_IN = Regex("""^([a-z]+://)[^/@]*@""", RegexOption.IGNORE_CASE)

    fun isPolicy(message: String): Boolean =
        message.contains("Content Security Policy", ignoreCase = true) || // i18n-ok: matches WebView's console message
            message.contains("Content-Security-Policy", ignoreCase = true)

    /**
     * [message] with every address cut at its query or fragment, and without a name and password in it: they can carry ids
     * and tokens. What follows a query without a space goes too.
     */
    fun withoutQueries(message: String): String = ADDRESS.replace(message) { found ->
        SIGN_IN.replace(found.value.substringBefore('#').substringBefore('?')) { it.groupValues[1] }
    }
}
