package com.maglev.engine.ui.screens.settings.about

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hint
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.maglev.engine.EngineHost
import com.maglev.engine.NativeCore
import com.maglev.engine.SplashNotes
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.webbrowser.WebBrowser
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.IconTone
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.screens.settings.SettingsSection
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import kotlin.math.roundToInt

/**
 * Settings › About, the Compose port of app/settings/about.tsx: the brand block, the support
 * card with the update row when one waits, Help (release notes, bug report, debug log, crash log),
 * Community, Legal (privacy, licences) and the version footer that opens Updates.
 *
 * All English text is in [AboutCopy], read from the React Native sources; the crash log is the
 * same kv entry the React Native crash log writes. External links go through [WebBrowser], the
 * platform intent path. [update] is the waiting update, if any: the update machine is a React
 * Native store today (US55 ports Settings · Updates), so the host passes nothing yet and the row
 * stays hidden, exactly as it does when there is no update.
 */
@Composable
internal fun AboutScreen(
    navigation: ComposeNavigation,
    context: Context,
    update: AboutUpdate? = null,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val app = context.applicationContext
    val scope = rememberCoroutineScope()

    val appVersion = remember(app) { installedVersion(app) }
    val homepage = remember(app) { stringOrNull(app, "maglev_homepage") }
    val privacyUrl = remember(app) { stringOrNull(app, "maglev_privacy_url") }

    // The engine answers its own name and version; the footer starts with the dash React Native shows.
    var engine by remember { mutableStateOf(AboutCopy.engineDash) }
    LaunchedEffect(Unit) {
        engine = withContext(Dispatchers.IO) {
            try {
                val json = JSONObject(NativeCore.nativeVersion())
                engineLabel(json.optString("engine"), json.optString("version"))
            } catch (_: Throwable) {
                AboutCopy.engineUnknown
            }
        }
    }

    // One crash log: the kv entry the React Native screen reads, plus the start-up notes waiting for a UI.
    val crashLog = remember(app) {
        AboutCrashLog(
            kv = AppCrashLogKv(app),
            takeStartupNotes = { SplashNotes.take(app) },
            appVersion = { appVersion },
        )
    }
    var crashEntries by remember { mutableStateOf(emptyList<CrashEntry>()) }
    LaunchedEffect(crashLog) {
        crashEntries = withContext(Dispatchers.IO) { crashLog.entries() }
    }
    val crash = crashCounts(crashEntries.map { it.source })

    var notice by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(notice) {
        if (notice != null) {
            delay(4000)
            notice = null
        }
    }

    fun openUrl(url: String): Boolean = WebBrowser.open(app, null, url)

    /** A page row: a failed open says so, like the React Native notice. */
    val openPage: (String) -> Unit = { url ->
        if (!openUrl(url)) notice = AboutCopy.openFailed
    }

    fun copy(text: String): Boolean {
        val manager = app.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
        manager.setPrimaryClip(ClipData.newPlainText("Maglev", text))
        return true
    }

    fun copyCrashReport() {
        val env = CrashEnv(
            appVersion = appVersion,
            // Platform.Version is the API level on Android, not the release name.
            androidVersion = "android ${Build.VERSION.SDK_INT}",
            // The React Native crash log joins Brand and Model without the deviceLabel rule.
            deviceModel = listOf(Build.BRAND, Build.MODEL).filter { !it.isNullOrEmpty() }.joinToString(" "),
        )
        copy(formatCrashReport(crashEntries, env))
    }

    var supportOpen by remember { mutableStateOf(false) }
    var upiOpen by remember { mutableStateOf(false) }
    var logWarning by remember { mutableStateOf(false) }
    var sharing by remember { mutableStateOf(false) }
    fun shareLog() {
        if (sharing) return
        sharing = true
        scope.launch {
            val result = withContext(Dispatchers.IO) {
                val made = EngineHost.exportDebugLog()
                val uri = made["uri"] as? String
                if (made["ok"] == true && uri != null) EngineHost.shareDebugLog(uri) else made
            }
            sharing = false
            logWarning = false
            if (result["ok"] != true) notice = AboutCopy.debugLogFailed
        }
    }

    SettingsPage(title = AboutCopy.pageTitle, onBack = { navigation.back() }) {
        AboutBrand()
        notice?.let { message ->
            Banner(
                title = message,
                tone = BannerTone.Danger,
                compact = true,
                onDismiss = { notice = null },
            )
        }
        SettingsCard {
            ListRow(
                title = AboutCopy.supportTitle,
                subtitle = AboutCopy.supportSubtitle,
                icon = "heart",
                iconTone = IconTone.Accent,
                onPress = {
                    upiOpen = false
                    supportOpen = true
                },
                accessibilityHint = AboutCopy.supportHint,
            )
            updateVersion(update != null, update?.version)?.let { version ->
                ListRow(
                    title = AboutCopy.updateAvailable(version),
                    icon = "download",
                    onPress = { navigation.open("/settings/updates") },
                )
            }
        }
        SettingsSection(AboutCopy.help) {
            SettingsCard {
                ListRow(
                    title = AboutCopy.releaseNotes,
                    value = appVersion,
                    icon = "clock",
                    onPress = { navigation.open("/settings/whats-new") },
                )
                ListRow(
                    title = AboutCopy.reportTitle,
                    subtitle = AboutCopy.reportSubtitle,
                    icon = "github",
                    onPress = {
                        openPage(
                            issueUrl(
                                version = appVersion,
                                android = Build.VERSION.RELEASE.orEmpty(),
                                device = deviceLabel(Build.MANUFACTURER, Build.MODEL),
                            ),
                        )
                    },
                )
                ListRow(
                    title = AboutCopy.debugLogTitle,
                    subtitle = AboutCopy.debugLogSubtitle,
                    icon = "copy",
                    onPress = { logWarning = true },
                )
                if (crash.total > 0) {
                    ListRow(
                        title = crashCopyTitle(crash),
                        subtitle = AboutCopy.crashSubtitle,
                        icon = "copy",
                        onPress = { copyCrashReport() },
                    )
                    ListRow(
                        title = crashClearTitle(crash),
                        icon = "trash",
                        onPress = {
                            scope.launch {
                                withContext(Dispatchers.IO) { crashLog.clear() }
                                crashEntries = emptyList()
                            }
                        },
                    )
                }
            }
        }
        SettingsSection(AboutCopy.community) {
            SettingsCard {
                if (homepage != null) {
                    ListRow(
                        title = AboutCopy.websiteTitle,
                        icon = "network",
                        accessory = { ExternalAccessory() },
                        onPress = { openPage(homepage) },
                        accessibilityHint = AboutCopy.websiteHint,
                    )
                }
                ListRow(
                    title = AboutCopy.redditTitle,
                    subtitle = AboutCopy.redditSubtitle,
                    icon = "peers",
                    accessory = { ExternalAccessory() },
                    onPress = { openPage(AboutCopy.redditUrl) },
                    accessibilityHint = AboutCopy.redditHint,
                )
                ListRow(
                    title = AboutCopy.builtByTitle,
                    subtitle = AboutCopy.builtBySubtitle,
                    icon = "code",
                    onPress = { openPage(AboutCopy.repoUrl) },
                    accessibilityHint = AboutCopy.builtByHint,
                )
            }
        }
        SettingsSection(AboutCopy.legal) {
            SettingsCard {
                if (privacyUrl != null) {
                    ListRow(
                        title = AboutCopy.privacyTitle,
                        icon = "shield",
                        accessory = { ExternalAccessory() },
                        onPress = { openPage(privacyUrl) },
                        accessibilityHint = AboutCopy.privacyHint,
                    )
                }
                ListRow(
                    title = AboutCopy.licenceTitle,
                    value = AboutCopy.licenceValue,
                    icon = "file",
                    onPress = { navigation.open("/settings/licenses") },
                    accessibilityHint = AboutCopy.licenceHint,
                )
            }
        }
        // The whole footer is one button; the text is its label, read once.
        PressableScale(
            onPress = { navigation.open("/settings/updates") },
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = MaglevTouch.min)
                .padding(vertical = MaglevSpacing.md)
                .semantics { contentDescription = AboutCopy.versionA11y(appVersion) },
        ) {
            KitText(
                text = AboutCopy.versionLine(appVersion, engine),
                style = type.mono,
                color = colors.textMuted,
                modifier = Modifier.a11yHidden(),
                fontSize = MaglevTypeSize.md,
                textAlign = TextAlign.Center,
            )
        }
    }

    if (supportOpen) {
        SupportSheet(
            upiOpen = upiOpen,
            onUpi = { upiOpen = true },
            onBack = { upiOpen = false },
            onClose = {
                if (upiOpen) upiOpen = false else supportOpen = false
            },
            openLink = { url ->
                if (!openUrl(url)) {
                    notice = if (copy(url)) AboutCopy.supportLinkCopied else AboutCopy.supportLinkFailed(url)
                }
            },
            copy = { text -> copy(text) },
            onNotice = { message -> notice = message },
        )
    }

    if (logWarning) {
        Dialog(onDismissRequest = { logWarning = false }) {
            Column(
                Modifier
                    // The React Native dialog is 360 dp at most on a tablet.
                    .widthIn(max = 360.dp)
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(MaglevRadius.xl))
                    .background(colors.surface)
                    .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.xl))
                    .padding(MaglevSpacing.xl),
            ) {
                KitText(
                    text = AboutCopy.debugLogDialogTitle,
                    style = type.bodyStrong,
                    color = colors.text,
                    modifier = Modifier.semantics { heading() },
                    fontSize = MaglevTypeSize.xl,
                )
                KitText(
                    text = AboutCopy.debugLogDialogBody,
                    style = type.body,
                    color = colors.textMuted,
                    modifier = Modifier.padding(top = MaglevSpacing.sm),
                    fontSize = MaglevTypeSize.base,
                )
                Row(
                    Modifier.fillMaxWidth().padding(top = MaglevSpacing.lg),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    // ButtonPair: Cancel on the left, the main action on the right.
                    Button(
                        label = AboutCopy.debugLogCancel,
                        onPress = { logWarning = false },
                        modifier = Modifier.weight(1f),
                        variant = ButtonVariant.Secondary,
                        fullWidth = true,
                    )
                    Button(
                        label = AboutCopy.debugLogShare,
                        onPress = { shareLog() },
                        modifier = Modifier.weight(1f),
                        loading = sharing,
                        fullWidth = true,
                    )
                }
            }
        }
    }
}

/** The waiting update the card can name. US55 wires it from the update state. */
internal data class AboutUpdate(val version: String)

@Composable
private fun AboutBrand() {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier.fillMaxWidth().padding(vertical = MaglevSpacing.xxl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
    ) {
        // The animated pixel mark is not ported: its paths live in the React Native brand layer
        // and there is no Compose source for them yet. The wordmark keeps the block readable.
        KitText(
            text = AboutCopy.brandLabel.uppercase(),
            style = type.brand,
            color = if (colors.bg.luminance() < 0.5f) colors.accent else colors.text,
            modifier = Modifier.semantics { contentDescription = AboutCopy.brandLabel },
            fontSize = MaglevTypeSize.display,
        )
        KitText(
            text = AboutCopy.tagline,
            style = type.body,
            color = colors.textMuted,
            modifier = Modifier.padding(horizontal = MaglevSpacing.lg),
            fontSize = MaglevTypeSize.base,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun ExternalAccessory() {
    PixelIcon("external", size = 16.dp, color = MaglevTheme.colors.textFaint)
}

/**
 * The ways to support Maglev, as the bottom sheet the support row opens. The pick list has
 * Sponsors, Ko-fi and UPI; the UPI view shows the ID with a Copy button. The React Native sheet
 * also draws the UPI QR code, which is an SVG asset with no Compose image yet.
 */
@Composable
private fun SupportSheet(
    upiOpen: Boolean,
    onUpi: () -> Unit,
    onBack: () -> Unit,
    onClose: () -> Unit,
    openLink: (String) -> Unit,
    copy: (String) -> Boolean,
    onNotice: (String) -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val screen = LocalConfiguration.current.screenHeightDp
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(
            Modifier
                .fillMaxSize()
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onClose,
                ),
            contentAlignment = Alignment.BottomCenter,
        ) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(max = (screen * 0.85f).roundToInt().dp)
                    .clip(RoundedCornerShape(topStart = MaglevRadius.xl, topEnd = MaglevRadius.xl))
                    .background(colors.surface)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = {},
                    )
                    .navigationBarsPadding()
                    .padding(MaglevSpacing.xl)
                    // A tall sheet (large font, small phone) scrolls instead of clipping its last row.
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                Box(
                    Modifier
                        .align(Alignment.CenterHorizontally)
                        .size(width = 40.dp, height = 4.dp)
                        .clip(RoundedCornerShape(MaglevRadius.pill))
                        .background(colors.border),
                )
                KitText(
                    text = if (upiOpen) AboutCopy.upiTitle else AboutCopy.supportSheetTitle,
                    style = type.heading,
                    color = colors.text,
                    modifier = Modifier.semantics { heading() },
                    fontSize = MaglevTypeSize.xxl,
                )
                if (!upiOpen) {
                    KitText(
                        text = AboutCopy.supportIntro,
                        style = type.body,
                        color = colors.textMuted,
                        fontSize = MaglevTypeSize.sm,
                    )
                    SettingsCard {
                        ListRow(
                            title = AboutCopy.sponsorsTitle,
                            subtitle = AboutCopy.sponsorsSubtitle,
                            icon = "heart",
                            iconTone = IconTone.Accent,
                            accessory = { ExternalAccessory() },
                            onPress = { openLink(AboutCopy.sponsorsUrl) },
                            accessibilityHint = AboutCopy.sponsorsHint,
                        )
                        ListRow(
                            title = AboutCopy.kofiTitle,
                            subtitle = AboutCopy.kofiSubtitle,
                            icon = "coffee",
                            accessory = { ExternalAccessory() },
                            onPress = { openLink(AboutCopy.kofiUrl) },
                            accessibilityHint = AboutCopy.kofiHint,
                        )
                        ListRow(
                            title = AboutCopy.upiTitle,
                            subtitle = AboutCopy.upiSubtitle,
                            icon = "upi",
                            onPress = onUpi,
                            accessibilityHint = AboutCopy.upiHint,
                        )
                    }
                } else {
                    PressableScale(
                        onPress = onBack,
                        modifier = Modifier
                            .size(MaglevTouch.min)
                            .semantics {
                                contentDescription = AboutCopy.upiBack
                                hint = AboutCopy.upiBackHint
                            },
                    ) {
                        PixelIcon("back", size = 20.dp, color = colors.textMuted)
                    }
                    KitText(
                        text = AboutCopy.upiId,
                        style = type.mono,
                        color = colors.text,
                        modifier = Modifier.fillMaxWidth(),
                        fontSize = MaglevTypeSize.md,
                        textAlign = TextAlign.Center,
                    )
                    Button(
                        label = AboutCopy.upiCopy,
                        onPress = {
                            onNotice(if (copy(AboutCopy.upiId)) AboutCopy.upiCopied else AboutCopy.upiCopyFailed())
                        },
                        fullWidth = true,
                    )
                    KitText(
                        text = AboutCopy.upiNote,
                        style = type.body,
                        color = colors.textMuted,
                        modifier = Modifier.fillMaxWidth(),
                        fontSize = MaglevTypeSize.sm,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
    }
}

/** The app's kv store, as the crash log reads it. */
private class AppCrashLogKv(private val context: Context) : CrashLogKv {
    override fun read(): String? = try {
        KvStore.get(context, CRASH_KEY)
    } catch (_: Exception) {
        null
    }

    override fun write(value: String) {
        try {
            KvStore.set(context, CRASH_KEY, value)
        } catch (_: Exception) {
            // Losing a log write is not worth failing the screen over.
        }
    }
}

/** The same key utils/crashLog.ts uses. */
private const val CRASH_KEY = "maglev.crashLog.v1"

private fun installedVersion(context: Context): String = try {
    context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: AboutCopy.engineDash
} catch (_: Throwable) {
    AboutCopy.engineDash
}

/** A configured string resource, or null when this build does not define it (expo-constants' extra). */
private fun stringOrNull(context: Context, name: String): String? {
    val id = context.resources.getIdentifier(name, "string", context.packageName)
    return if (id == 0) null else context.resources.getString(id)
}
