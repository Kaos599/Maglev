package com.maglev.engine.ui.screens.settings.backup

import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.BackupPrefsStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.screens.settings.FocusAnchor
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.screens.settings.rowKey
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.launch

/**
 * Settings › Backup and restore (US22): port of app/settings/backup.tsx.
 *
 * The screen is the same four states: the idle card (Export, Restore, Include stats), a busy
 * wait, a preview of a picked file with one switch per part it holds, and the done summary.
 * Its decisions are BackupLogic.kt (pure, tested); the saved preferences are
 * [BackupPrefsStore]; the file and restore work is [BackupHost], because the backup stack is
 * still TypeScript.
 */
@Composable
internal fun BackupScreen(
    navigation: ComposeNavigation,
    prefs: BackupPrefsStore,
    host: BackupHost,
) {
    val saved by prefs.prefs.collectAsState()
    var step by remember { mutableStateOf<BackupStep>(BackupStep.Idle) }
    var notice by remember { mutableStateOf<BackupNotice?>(null) }
    val scope = rememberCoroutineScope()

    val onExport: () -> Unit = {
        notice = null
        step = BackupStep.Busy
        scope.launch {
            when (val res = host.export(saved.includeStats)) {
                ExportOutcome.Cancelled -> step = BackupStep.Idle
                is ExportOutcome.Saved -> {
                    // The export wrote the last-backup time: read it again for the caption.
                    prefs.reload()
                    step = BackupStep.Idle
                    notice = BackupNotice(BannerTone.Success, BackupCopy.exportDone, BackupCopy.exportDoneName(res.fileName))
                }
                is ExportOutcome.Failed -> {
                    step = BackupStep.Idle
                    notice =
                        BackupNotice(
                            BannerTone.Danger,
                            BackupCopy.exportFailed,
                            if (res.folder) BackupCopy.exportFailedFolder else BackupCopy.exportFailedOther,
                        )
                }
            }
        }
    }

    val onPick: () -> Unit = {
        notice = null
        step = BackupStep.Busy
        scope.launch {
            when (val res = host.pick()) {
                ReadOutcome.Cancelled -> step = BackupStep.Idle
                ReadOutcome.Unreadable -> {
                    step = BackupStep.Idle
                    notice = BackupNotice(BannerTone.Danger, BackupCopy.readFailed)
                }
                is ReadOutcome.Invalid -> {
                    step = BackupStep.Idle
                    notice = BackupNotice(BannerTone.Danger, res.message)
                }
                is ReadOutcome.Parsed -> {
                    val backup = res.backup
                    step = BackupStep.Preview(backup, availableParts(backup), hasStats(backup), confirming = false)
                }
            }
        }
    }

    fun restore(st: BackupStep.Preview) {
        // Replacing the settings asks once, with a danger button; everything else restores at once.
        if (BackupPart.SETTINGS in st.parts && !st.confirming) {
            step = st.copy(confirming = true)
            return
        }
        scope.launch {
            step = BackupStep.Busy
            val result = host.restore(st.backup, restoreParts(st.backup, st.parts, st.stats).toSet())
            step = BackupStep.Done(result, started = null)
        }
    }

    fun startAll(st: BackupStep.Done) {
        scope.launch {
            val started = host.startAdded(st.result)
            step = st.copy(started = started)
        }
    }

    SettingsPage(title = BackupCopy.title, onBack = { navigation.back() }) {
        notice?.let { shown ->
            Banner(
                title = shown.text,
                body = shown.body,
                tone = shown.tone,
                onDismiss = { notice = null },
            )
        }
        when (val st = step) {
            BackupStep.Idle ->
                IdleBlock(
                    busy = false,
                    includeStats = saved.includeStats,
                    lastAt = saved.lastAt,
                    onIncludeStats = prefs::setIncludeStats,
                    onExport = onExport,
                    onPick = onPick,
                )
            BackupStep.Busy -> {
                IdleBlock(
                    busy = true,
                    includeStats = saved.includeStats,
                    lastAt = saved.lastAt,
                    onIncludeStats = prefs::setIncludeStats,
                    onExport = onExport,
                    onPick = onPick,
                )
                Caption(BackupCopy.restoring)
            }
            is BackupStep.Preview ->
                PreviewBlock(
                    st = st,
                    onTogglePart = { part, on ->
                        step =
                            st.copy(
                                confirming = false,
                                parts = if (on) st.parts + part else st.parts.filter { it != part },
                            )
                    },
                    onToggleStats = { on -> step = st.copy(stats = on) },
                    onRestore = { restore(st) },
                    onCancel = { step = BackupStep.Idle },
                )
            is BackupStep.Done ->
                DoneBlock(
                    st = st,
                    onStart = { startAll(st) },
                    onClose = { step = BackupStep.Idle },
                    onOpenDebrid = { navigation.push(Href.Path("/settings/debrid")) },
                )
        }
    }
}

/** The state machine of app/settings/backup.tsx, one branch per `Step` kind. */
private sealed interface BackupStep {
    data object Idle : BackupStep

    data object Busy : BackupStep

    data class Preview(
        val backup: BackupFile,
        val parts: List<BackupPart>,
        val stats: Boolean,
        val confirming: Boolean,
    ) : BackupStep

    data class Done(val result: RestoreSummary, val started: Int?) : BackupStep
}

/** A banner under the header: an export or read answer, or the parser's reason. */
private data class BackupNotice(val tone: BannerTone, val text: String, val body: String? = null)

// ---------------------------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------------------------

@Composable
private fun IdleBlock(
    busy: Boolean,
    includeStats: Boolean,
    lastAt: Long,
    onIncludeStats: (Boolean) -> Unit,
    onExport: () -> Unit,
    onPick: () -> Unit,
) {
    SettingsCard {
        FocusAnchor(rowKey(BackupCopy.Export.title)) {
            ListRow(
                icon = "upload",
                title = BackupCopy.Export.title,
                subtitle = BackupCopy.Export.subtitle,
                onPress = if (busy) null else onExport,
                disabled = busy,
            )
        }
        FocusAnchor(rowKey(BackupCopy.Restore.title)) {
            ListRow(
                icon = "download",
                title = BackupCopy.Restore.title,
                subtitle = BackupCopy.Restore.subtitle,
                onPress = if (busy) null else onPick,
                disabled = busy,
            )
        }
        FocusAnchor(rowKey(BackupCopy.IncludeStats.title)) {
            ListRow(
                title = BackupCopy.IncludeStats.title,
                accessory = {
                    Toggle(
                        value = includeStats,
                        onValueChange = onIncludeStats,
                        accessibilityLabel = BackupCopy.IncludeStats.title,
                    )
                },
                disabled = busy,
            )
        }
    }
    Caption(BackupCopy.IncludeStats.note)
    Caption(if (lastAt > 0) BackupCopy.last(relativeTime(lastAt, System.currentTimeMillis())) else BackupCopy.never)
    Caption(BackupCopy.secrets)
    Caption(BackupCopy.notIncluded)
}

@Composable
private fun PreviewBlock(
    st: BackupStep.Preview,
    onTogglePart: (BackupPart, Boolean) -> Unit,
    onToggleStats: (Boolean) -> Unit,
    onRestore: () -> Unit,
    onCancel: () -> Unit,
) {
    Lead(previewSentence(previewCounts(st.backup)))
    Caption(BackupCopy.partsHeader)
    SettingsCard {
        for (part in availableParts(st.backup)) {
            FocusAnchor(rowKey(part.label)) {
                ListRow(
                    title = part.label,
                    accessory = {
                        Toggle(
                            value = part in st.parts,
                            onValueChange = { on -> onTogglePart(part, on) },
                            accessibilityLabel = part.label,
                        )
                    },
                )
            }
        }
        if (hasStats(st.backup)) {
            FocusAnchor(rowKey(BackupCopy.IncludeStats.restore)) {
                ListRow(
                    title = BackupCopy.IncludeStats.restore,
                    accessory = {
                        Toggle(
                            value = st.stats,
                            onValueChange = onToggleStats,
                            accessibilityLabel = BackupCopy.IncludeStats.restore,
                        )
                    },
                )
            }
        }
    }
    if (BackupPart.TORRENTS in st.parts || BackupPart.DOWNLOADS in st.parts) Caption(BackupCopy.torrentsNote)
    if (st.confirming) {
        Banner(
            title = BackupCopy.SettingsConfirm.title,
            body = BackupCopy.SettingsConfirm.body,
            tone = BannerTone.Warning,
        )
    }
    Button(
        label = if (st.confirming) BackupCopy.SettingsConfirm.action else BackupCopy.restoreAction,
        onPress = onRestore,
        variant = if (st.confirming) ButtonVariant.Danger else ButtonVariant.Primary,
        disabled = st.parts.isEmpty() && !st.stats,
        fullWidth = true,
    )
    Button(
        label = BackupCopy.cancel,
        onPress = onCancel,
        variant = ButtonVariant.Ghost,
        fullWidth = true,
    )
}

@Composable
private fun DoneBlock(
    st: BackupStep.Done,
    onStart: () -> Unit,
    onClose: () -> Unit,
    onOpenDebrid: () -> Unit,
) {
    val result = st.result
    Banner(title = BackupCopy.doneTitle, tone = BannerTone.Success)
    for (line in doneLines(result)) Lead(line)
    if (result.debridSignIn.isNotEmpty()) {
        Button(
            label = BackupCopy.openDebrid,
            onPress = onOpenDebrid,
            variant = ButtonVariant.Secondary,
            fullWidth = true,
        )
    }
    Caption(BackupCopy.restartNote)
    if (result.addedAny && st.started == null) {
        Button(label = BackupCopy.startAll, onPress = onStart, fullWidth = true)
    }
    st.started?.let { Caption(BackupCopy.started(it)) }
    Button(
        label = BackupCopy.done,
        onPress = onClose,
        variant = ButtonVariant.Ghost,
        fullWidth = true,
    )
}

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

/** A line of the summary or the preview sentence: body text, inset like the RN `lead`. */
@Composable
private fun Lead(text: String) {
    KitText(
        text,
        MaglevTheme.type.body,
        MaglevTheme.colors.text,
        Modifier.padding(horizontal = MaglevSpacing.xs),
        MaglevTypeSize.base,
    )
}

/** SettingsParts' Caption: a small muted explanation under a control. */
@Composable
private fun Caption(text: String) {
    KitText(text, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.sm)
}
