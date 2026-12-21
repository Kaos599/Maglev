package com.maglev.engine.ui.screens.engineerror

import com.maglev.engine.ui.data.EngineStatus

/** What the first button of the engine-error screen does. */
internal enum class EngineFailureAction {
    /** Restart the engine with the saved config. */
    StartEngine,

    /** Choose a download folder (saved as the target), then start the engine. */
    PickFolder,
}

/** The first button: what it does and what it says. */
internal data class EngineFailure(val action: EngineFailureAction, val label: String)

/**
 * The engine codes whose cause is the download folder itself, from `handbook/engine-boundary.md`
 * ("Engine start failure"): a folder Maglev may not write, a full disk, or a folder that is gone.
 * Those offer the folder picker; every other code offers a restart.
 */
internal val FOLDER_FAILURE_CODES: Set<String> = setOf("PERMISSION", "DISK_FULL", "STORAGE_UNAVAILABLE")

/**
 * The first action for an engine error code. Port of `engineFailureAction` in
 * `utils/addErrorNotice.ts`: a permission or storage failure goes to the folder picker,
 * everything else restarts. No code (a start that never finished, or a ready engine) restarts.
 */
internal fun engineFailureAction(code: String?): EngineFailure =
    if (code != null && code in FOLDER_FAILURE_CODES) {
        EngineFailure(EngineFailureAction.PickFolder, EngineErrorCopy.pickFolder)
    } else {
        EngineFailure(EngineFailureAction.StartEngine, EngineErrorCopy.startEngine)
    }

/**
 * The body line. Port of `app/engine-error.tsx`: a start still in flight reads as a timeout,
 * and an unavailable engine with no message says it did not say why - never a made-up reason.
 */
internal fun engineErrorMessage(status: EngineStatus): String =
    when (status) {
        is EngineStatus.Starting -> EngineErrorCopy.tookTooLong
        else -> status.message.ifEmpty { EngineErrorCopy.noReason }
    }

/** The clipboard text: the title, the reason, and the platform line. */
internal fun engineErrorDetails(status: EngineStatus, platformVersion: Int): String =
    listOf(
        EngineErrorCopy.title,
        engineErrorMessage(status),
        EngineErrorCopy.platformLine("android", platformVersion.toString()),
    ).joinToString("\n")

/** Everything the screen decides from the status alone. */
internal data class EngineErrorView(
    val message: String,
    val failure: EngineFailure,
    /** The second button: start the engine when the first one picks a folder, else copy details. */
    val secondaryLabel: String,
)

/** The screen's state for one engine status. */
internal fun engineErrorView(status: EngineStatus): EngineErrorView {
    val failure = engineFailureAction((status as? EngineStatus.Unavailable)?.code)
    return EngineErrorView(
        message = engineErrorMessage(status),
        failure = failure,
        secondaryLabel =
            if (failure.action == EngineFailureAction.PickFolder) EngineErrorCopy.startEngine else EngineErrorCopy.copyDetails,
    )
}
