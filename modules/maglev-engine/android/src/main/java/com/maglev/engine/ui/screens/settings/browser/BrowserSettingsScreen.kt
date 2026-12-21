package com.maglev.engine.ui.screens.settings.browser

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.documentfile.provider.DocumentFile
import com.maglev.engine.browser.ParsedBookmarkFile
import com.maglev.engine.browser.bookmarksFileName
import com.maglev.engine.browser.parseBookmarkFile
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.BrowserSettingsStore
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.screens.settings.FocusAnchor
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.screens.settings.rowKey
import com.maglev.engine.ui.screens.settings.sectionKey
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.util.ZipEntryText
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.InputStream

/** bookmarkTransfer.ts IMPORT_MAX_BYTES. */
private const val IMPORT_MAX_BYTES = 10L * 1024 * 1024

/** The RN notice's default time; Undo gets the same five seconds as the bookmark notices. */
private const val NOTICE_MS = 5000L

/** The types bookmarkTransfer.ts lets the picker offer. */
private val IMPORT_TYPES =
    arrayOf("text/html", "application/zip", "application/x-zip-compressed", "application/octet-stream", "*/*")

/**
 * One line at the top of the page: the React Native app shows notices in a floating host, which
 * is not ported, so this screen keeps its own. [error] gives the danger tone; a null
 * [autoDismissMs] keeps it until the work it announced ends.
 */
private data class BrowserNotice(
    val message: String,
    val actionLabel: String? = null,
    val action: (() -> Unit)? = null,
    val autoDismissMs: Long? = NOTICE_MS,
    val error: Boolean = false,
)

/**
 * Settings › Browser (app/settings/browser.tsx): grouped rows that each open their own page,
 * plus the two bookmark file rows. The summaries come from [browserSections] over the saved
 * browser prefs; the file rows use the system pickers and the one bookmark payload through
 * [BrowserSettingsStore].
 */
@Composable
internal fun BrowserSettingsScreen(navigation: ComposeNavigation, store: BrowserSettingsStore) {
    val data by store.data.collectAsState()
    val context = LocalContext.current
    var notice by remember { mutableStateOf<BrowserNotice?>(null) }
    var pendingImport by remember { mutableStateOf<Uri?>(null) }
    var pendingExport by remember { mutableStateOf<Uri?>(null) }

    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> pendingImport = uri }
    val exportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri -> pendingExport = uri }
    val startImport: () -> Unit = {
        try {
            importLauncher.launch(IMPORT_TYPES)
        } catch (_: Exception) {
            // No picker app answered: the RN transfer shows the same unreadable-file line.
            notice = BrowserNotice(BrowserSettingsCopy.unreadableFile, error = true)
        }
    }
    val startExport: () -> Unit = {
        try {
            exportLauncher.launch(null)
        } catch (_: Exception) {
            notice = BrowserNotice(BrowserSettingsCopy.pickerFailed, error = true)
        }
    }

    // A new notice replaces the old one and restarts its time.
    LaunchedEffect(notice) {
        val ms = notice?.autoDismissMs ?: return@LaunchedEffect
        delay(ms)
        notice = null
    }

    LaunchedEffect(pendingImport) {
        val uri = pendingImport ?: return@LaunchedEffect
        notice = BrowserNotice(BrowserSettingsCopy.importing, autoDismissMs = null)
        val result =
            try {
                withContext(Dispatchers.IO) { importBookmarkFile(context, store, uri) }
            } catch (_: Exception) {
                // Anything the file did not: the importing line never stays forever.
                BookmarkImport.Failed(BrowserSettingsCopy.unreadableFile)
            }
        when (result) {
            is BookmarkImport.Failed ->
                notice = BrowserNotice(result.message, actionLabel = BrowserSettingsCopy.pickAnother, action = startImport, error = true)
            is BookmarkImport.Done -> {
                val ids = result.addedIds
                notice =
                    BrowserNotice(
                        result.message,
                        actionLabel = if (ids.isEmpty()) null else BrowserSettingsCopy.undo,
                        action =
                            if (ids.isEmpty()) {
                                null
                            } else {
                                {
                                    notice =
                                        if (store.undoImport(ids) == 0) {
                                            BrowserNotice(BrowserSettingsCopy.undoGone, error = true)
                                        } else {
                                            null
                                        }
                                }
                            },
                    )
            }
        }
        // Cleared last: changing the key before the work would cancel this effect at its first suspension.
        pendingImport = null
    }

    LaunchedEffect(pendingExport) {
        val tree = pendingExport ?: return@LaunchedEffect
        val count = store.data.value.bookmarks.size
        val failure =
            try {
                withContext(Dispatchers.IO) { exportBookmarks(context, tree, store.bookmarksHtml()) }
            } catch (_: Exception) {
                BrowserSettingsCopy.folderFailed
            }
        notice =
            if (failure == null) {
                BrowserNotice(BrowserSettingsCopy.savedMessage(count))
            } else {
                BrowserNotice(failure, actionLabel = BrowserSettingsCopy.pickFolder, action = startExport, error = true)
            }
        pendingExport = null
    }

    SettingsPage(
        title = BrowserSettingsCopy.title,
        onBack = { navigation.back() },
        notice = {
            notice?.let { n ->
                Banner(
                    title = n.message,
                    tone = if (n.error) BannerTone.Danger else BannerTone.Neutral,
                    actionLabel = n.actionLabel,
                    onAction = n.action,
                    // The RN notice host shows its close only when there is no action to take instead.
                    onDismiss = if (n.actionLabel == null) ({ notice = null }) else null,
                )
            }
        },
    ) {
        for (section in browserSections(data.prefs, hasBookmarks = data.bookmarks.isNotEmpty())) {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                FocusAnchor(sectionKey(section.title)) { SectionHeader(section.title) }
                SettingsCard {
                    for (row in section.rows) {
                        FocusAnchor(rowKey(row.title)) {
                            ListRow(
                                icon = row.icon,
                                title = row.title,
                                subtitle = row.subtitle,
                                disabled = !row.enabled,
                                onPress = {
                                    when (val action = row.action) {
                                        is BrowserRowAction.Open -> navigation.push(Href.Path(action.route))
                                        BrowserRowAction.ImportBookmarks -> startImport()
                                        BrowserRowAction.ExportBookmarks -> startExport()
                                    }
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

/** What one import did: the notice line, and the ids Undo would remove. */
private sealed interface BookmarkImport {
    data class Done(val message: String, val addedIds: List<String>) : BookmarkImport

    data class Failed(val message: String) : BookmarkImport
}

/** Reads the picked file, parses it and appends its links to the one bookmark payload. Runs off the main thread. */
private fun importBookmarkFile(context: Context, store: BrowserSettingsStore, uri: Uri): BookmarkImport {
    val read =
        when (val r = readBookmarkHtml(context, uri)) {
            is BookmarkRead.Message -> return BookmarkImport.Failed(r.message)
            is BookmarkRead.Html -> r.html
        }
    return when (val parsed = parseBookmarkFile(read)) {
        ParsedBookmarkFile.NotBookmarks -> BookmarkImport.Failed(BrowserSettingsCopy.notBookmarksFile)
        is ParsedBookmarkFile.Links -> {
            if (parsed.links.isEmpty()) {
                BookmarkImport.Failed(BrowserSettingsCopy.emptyFile)
            } else {
                val outcome = store.importBookmarks(parsed.links)
                BookmarkImport.Done(
                    importMessage(outcome.merge.added, outcome.merge.duplicates, outcome.merge.overCap, truncated = parsed.truncated),
                    outcome.addedIds,
                )
            }
        }
    }
}

private sealed interface BookmarkRead {
    data class Html(val html: String) : BookmarkRead

    data class Message(val message: String) : BookmarkRead
}

private class TooBig : Exception()

private fun readCapped(input: InputStream, limit: Long): String {
    val out = ByteArrayOutputStream()
    val buf = ByteArray(16 * 1024)
    var total = 0L
    while (true) {
        val n = input.read(buf)
        if (n < 0) break
        total += n
        if (total > limit) throw TooBig()
        out.write(buf, 0, n)
    }
    return out.toString("UTF-8")
}

/** The picked file's HTML, or the plain-English reason it can't be used. Port of readAsset in bookmarkTransfer.ts. */
private fun readBookmarkHtml(context: Context, uri: Uri): BookmarkRead {
    val resolver = context.contentResolver
    var name = ""
    var size = -1L
    try {
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                name = if (c.isNull(0)) "" else c.getString(0)
                size = if (c.isNull(1)) -1L else c.getLong(1)
            }
        }
    } catch (_: Exception) {
        // No name or size: read and let the text decide.
    }
    val mime = try { resolver.getType(uri) ?: "" } catch (_: Exception) { "" }
    val looksZip = name.endsWith(".zip", ignoreCase = true) || mime.contains("zip", ignoreCase = true)
    if (!looksZip) {
        if (size > IMPORT_MAX_BYTES) return BookmarkRead.Message(BrowserSettingsCopy.tooBigFile)
        if (size == 0L) return BookmarkRead.Message(BrowserSettingsCopy.emptyFile)
        val text =
            try {
                resolver.openInputStream(uri)?.use { readCapped(it, IMPORT_MAX_BYTES) }
            } catch (_: TooBig) {
                return BookmarkRead.Message(BrowserSettingsCopy.tooBigFile)
            } catch (_: Exception) {
                null
            } ?: return BookmarkRead.Message(BrowserSettingsCopy.unreadableFile)
        if (text.length > IMPORT_MAX_BYTES) return BookmarkRead.Message(BrowserSettingsCopy.tooBigFile)
        if (text.isEmpty()) return BookmarkRead.Message(BrowserSettingsCopy.emptyFile)
        // A ZIP renamed or sent without a name still starts with "PK".
        if (!text.startsWith("PK")) return BookmarkRead.Html(text)
    }
    val zip = ZipEntryText.read(context, uri.toString(), "Bookmarks", IMPORT_MAX_BYTES)
    if (zip["ok"] == true) return BookmarkRead.Html(zip["text"] as? String ?: return BookmarkRead.Message(BrowserSettingsCopy.unreadableFile))
    return when (zip["code"]) {
        "ZIP_ENTRY_NOT_FOUND" -> BookmarkRead.Message(BrowserSettingsCopy.zipNoEntry)
        "ZIP_ENTRY_TOO_BIG" -> BookmarkRead.Message(BrowserSettingsCopy.tooBigFile)
        "ZIP_UNREADABLE" -> BookmarkRead.Message(BrowserSettingsCopy.zipUnreadable)
        else -> BookmarkRead.Message(BrowserSettingsCopy.unreadableFile)
    }
}

/** True for the Download folder itself, where Android refuses to let apps create files. Port of isDownloadRoot. */
private fun isDownloadRoot(uri: Uri): Boolean {
    var tree = uri.toString().split("/document/")[0].trimEnd('/')
    tree = try { Uri.decode(tree) } catch (_: Exception) { tree }
    return Regex("/tree/primary:Download$").containsMatchIn(tree)
}

/**
 * Writes the whole list into the picked folder. Null when it was saved; otherwise the plain-English
 * reason, with the Download root named as such. Port of exportBookmarksToFile's save half.
 */
private fun exportBookmarks(context: Context, tree: Uri, html: String): String? =
    try {
        val dir = DocumentFile.fromTreeUri(context, tree) ?: return BrowserSettingsCopy.folderFailed
        val file = dir.createFile("text/html", bookmarksFileName(System.currentTimeMillis()))
            ?: return BrowserSettingsCopy.folderFailed
        val out = context.contentResolver.openOutputStream(file.uri)
            ?: return BrowserSettingsCopy.folderFailed
        out.use { it.write(html.toByteArray(Charsets.UTF_8)) }
        null
    } catch (_: Exception) {
        if (isDownloadRoot(tree)) BrowserSettingsCopy.downloadRoot else BrowserSettingsCopy.folderFailed
    }
