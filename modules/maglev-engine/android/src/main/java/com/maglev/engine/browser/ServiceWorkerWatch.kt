package com.maglev.engine.browser

/**
 * Guards per-profile service worker client registration so each WebView profile is attached once,
 * and coordinates switching a WebView to a private profile before watching its service workers.
 * Pure Kotlin (no Android types) so JVM unit tests can exercise it directly. Main thread only.
 */
internal class ServiceWorkerWatch(
    private val defaultProfile: String = DEFAULT_PROFILE,
) {
    private val watched = HashSet<String>()

    /** Resolves a nullable profile name to the effective profile key. */
    fun profileKey(profileName: String?): String = profileName ?: defaultProfile

    /** Marks [name] as watched; returns false if already watched. */
    fun add(name: String): Boolean = watched.add(name)

    /** Removes [name] so a subsequent view can retry after a failed registration. */
    fun remove(name: String): Boolean = watched.remove(name)

    /** Returns true when [profileName] (or [defaultProfile] when null) is currently watched. */
    fun isWatched(profileName: String?): Boolean = profileKey(profileName) in watched

    companion object {
        const val DEFAULT_PROFILE = "Default"

        /**
         * Switches a WebView to [name] via [setProfile] and invokes [onSwitched] (to attach the
         * service worker client) only when the switch succeeds. If [setProfile] throws, [onError]
         * runs and [onSwitched] is skipped so fallback views stay on their existing profile.
         */
        inline fun switchProfile(
            name: String,
            setProfile: (String) -> Unit,
            onSwitched: () -> Unit,
            onError: (Throwable) -> Unit,
        ): Boolean {
            val switched = try {
                setProfile(name)
                true
            } catch (t: Throwable) {
                onError(t)
                false
            }
            if (switched) onSwitched()
            return switched
        }
    }
}
