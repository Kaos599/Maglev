package com.maglev.engine.ui.screens.engineerror

import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import com.maglev.engine.EngineHost
import com.maglev.engine.storage.savePickedDownloadFolder
import com.maglev.engine.ui.data.EngineStatusStore
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.theme.MaglevTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The shell shown when the downloader fails to start (`app/engine-error.tsx`): a warning block
 * with the engine's own reason and a recovery action.
 *
 * The first button restarts the engine, or picks a download folder first when the code says the
 * folder is the problem (see [engineFailureAction]). The second button is the other one of those
 * two: when the first picks a folder, it restarts; otherwise it copies the details.
 *
 * [retryEngine] is a parameter so the host can own the restart; the default runs it on IO and
 * feeds the answer to the one status store, exactly as the React bridge does.
 */
@Composable
internal fun EngineErrorScreen(
    engineStatus: EngineStatusStore,
    retryEngine: suspend () -> Unit = {
        withContext(Dispatchers.IO) { engineStatus.onInitResult(EngineHost.restartEngine()) }
    },
) {
    val colors = MaglevTheme.colors
    val status by engineStatus.status.collectAsState()
    val view = engineErrorView(status)
    val clipboard = LocalClipboardManager.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val details = engineErrorDetails(status, Build.VERSION.SDK_INT)
    // Picking a folder saves it as the download target, then starts the engine, as on the RN side.
    // A cancelled picker still restarts: the person gets the engine's real reason again.
    val folderPicker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { tree ->
            scope.launch {
                if (tree != null) {
                    // The picker can fail (a withdrawn grant, no provider); the restart below still reports the real reason.
                    withContext(Dispatchers.IO) { runCatching { savePickedDownloadFolder(context, tree, saveAsDefault = true) } }
                }
                retryEngine()
            }
        }
    val retry: () -> Unit = { scope.launch { retryEngine() } }

    Box(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .safeDrawingPadding()
            .testTag("engine-error"),
        contentAlignment = Alignment.Center,
    ) {
        EmptyBlock(
            icon = "warning",
            title = EngineErrorCopy.title,
            body = view.message,
            error = true,
            primary =
                EmptyBlockAction(
                    view.failure.label,
                    onPress = {
                        if (view.failure.action == EngineFailureAction.PickFolder) folderPicker.launch(null) else retry()
                    },
                ),
            secondary =
                EmptyBlockAction(
                    view.secondaryLabel,
                    onPress = {
                        if (view.failure.action == EngineFailureAction.PickFolder) {
                            retry()
                        } else {
                            // The clipboard can be missing; the screen has nothing else to offer then.
                            runCatching { clipboard.setText(AnnotatedString(details)) }
                        }
                    },
                ),
        )
    }
}
