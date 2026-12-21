package com.maglev.engine.ui.screens.choosevideos

/**
 * What Choose Videos needs from the host: the video-site reads and the queue calls the bridge
 * already performs, plus two facts only the Android side knows (the music host table and whether
 * private profiles exist). The screen depends on this interface, never on the engine, so the JVM
 * suite compiles it against a stub and the host wires the one real implementation.
 *
 * Every call returns the same answer the React Native bridge returns, typed: an engine failure is
 * a code (never an engine message), and a success carries the Kotlin map's own fields.
 */
internal interface ChooseVideosHost {
    /** True for a music site's link: its list is songs and opens on Audio (VideoHosts.isMusic). */
    fun isMusic(url: String): Boolean

    /** videoSitesResolvePlaylist: one page from [start] (1-based), [readId] so it can be cancelled. */
    suspend fun resolvePlaylist(url: String, start: Int, readId: String, signIn: String?): PlaylistRead

    /** videoSitesCancel: stops the read [readId] is waiting on, if it is still running. */
    fun cancelRead(readId: String)

    /** signInStatus, narrowed to the fields the block reads. */
    suspend fun signInStatus(site: String): SignInAnswer

    /** signInAddSite: the site joins the list ("Also use it next time"). */
    suspend fun addSite(site: String)

    /** videoQueueStart. */
    suspend fun startQueue(request: Map<String, Any?>): EngineAnswer

    /** videoWorkList: every queue that still has something to show. */
    suspend fun workList(): EngineAnswer

    /** linkQueueGet: one batch with its entries. */
    suspend fun linkQueueGet(id: String): EngineAnswer

    /** videoQueueRetryWithAccount. */
    suspend fun retryWithAccount(id: String): EngineAnswer

    /** videoQueueStopAccount. */
    suspend fun stopAccount(id: String): EngineAnswer

    /** videoQueueStop. */
    suspend fun stopQueue(id: String): EngineAnswer

    /** videoWorkDismiss. */
    suspend fun dismiss(id: String): EngineAnswer

    /** videoQueueRetryFailed: one entry, or null for every failed one. */
    suspend fun retryFailed(id: String, entryId: String?): EngineAnswer

    /** browserPrivateIsolation().profiles: this phone can keep a private profile, so signing in lasts. */
    fun privateProfiles(): Boolean
}
