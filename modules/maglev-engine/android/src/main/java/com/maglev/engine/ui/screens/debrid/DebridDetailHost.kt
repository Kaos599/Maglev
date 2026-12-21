package com.maglev.engine.ui.screens.debrid

/**
 * What the debrid detail screen asks the host to do: the engine calls and the platform
 * services behind `useDebridActions` and the screen's notices.
 *
 * The screen never calls the engine itself and keeps no second copy of a job: the host answers
 * the actions, and the next telemetry event (through ComposeData) is what the screen draws.
 * The real host wires this to MaglevEngineModule, the clipboard and the share/open intents;
 * this task ports the screen, so the wiring is not part of it.
 */
internal interface DebridDetailHost {
    /** The job's child page, `/download/[id]`. */
    fun openDownload(id: String)

    /** A plain web page (the service's site). */
    fun openUrl(url: String)

    /** One of a row's actions except Remove and Choose files (those are the screen's own steps). */
    suspend fun runAction(
        jobId: String,
        kind: DebridActionKind,
    ): DebridActionResult

    /** Sends the picked file keys; `null` means all of them. */
    suspend fun chooseFiles(
        jobId: String,
        keys: List<String>?,
    ): DebridActionResult

    /**
     * Removes the job: cancel while it is still going, forget when it is over, then drop its
     * downloads (the finished ones at least). [deleteFiles] asks for their files too.
     */
    suspend fun removeJob(
        jobId: String,
        phase: String,
        downloadIds: List<String>,
        deleteFiles: Boolean,
    ): DebridActionResult

    /** The job's magnet link, or null when the engine has none. */
    suspend fun magnet(jobId: String): String?

    /** Puts text on the clipboard; false when the platform refused. */
    fun copyToClipboard(text: String): Boolean

    /** The notice host (a snackbar/toast): plain words, never an engine message. */
    fun notify(message: String)

    /** A Maglev haptic verb: "select", "done", "warn". */
    fun haptic(kind: String)
}

/** What an action answered: ok, or the debrid code (or null) a notice reads. */
internal data class DebridActionResult(
    val ok: Boolean,
    val code: String? = null,
)
