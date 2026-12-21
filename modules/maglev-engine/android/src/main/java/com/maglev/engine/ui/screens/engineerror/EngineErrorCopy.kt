package com.maglev.engine.ui.screens.engineerror

/**
 * Every word of the engine-error shell, from the React Native sources:
 * `constants/copy.ts` (`empty.engineError`), `utils/addErrorNotice.ts` (the button labels) and
 * `app/engine-error.tsx` (the two fallback reasons and the details text).
 *
 * The engine's own message is not here: it comes from the engine status and is shown as it is.
 */
internal object EngineErrorCopy {
    /** `empty.engineError.title`, the screen's heading. */
    const val title = "The downloader didn't start"

    /** `START_ENGINE_LABEL`: restart the engine (the only action when the folder is not the reason). */
    const val startEngine = "Start the downloader"

    /** The folder is the reason: choose one first, then the engine starts again. */
    const val pickFolder = "Pick folder again"

    /** The second action when the first one already restarts: copy the details for a report. */
    const val copyDetails = "Copy details"

    /** A start that never finished: the screen stops waiting and says so. */
    const val tookTooLong = "The downloader took too long to start."

    /** An unavailable engine that gave no message: never invent a reason. */
    const val noReason = "The downloader didn't say why."

    /** The last clipboard line: `Platform: ${Platform.OS} ${Platform.Version}`. */
    fun platformLine(os: String, version: String): String = "Platform: $os $version"
}
