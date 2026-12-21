package com.maglev.engine.ui.screens.settings.updates

import android.app.NotificationManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.webbrowser.WebBrowser
import com.maglev.engine.ui.data.ManagedCheck
import com.maglev.engine.ui.data.RecheckResult
import com.maglev.engine.ui.data.UpdateActions
import com.maglev.engine.ui.data.UpdateFailure
import com.maglev.engine.ui.data.UpdateInfo
import com.maglev.engine.ui.data.UpdateState
import com.maglev.engine.ui.data.UpdatesStore
import com.maglev.engine.ui.data.dropsFind
import com.maglev.engine.ui.data.updateInfoOf
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.screens.settings.SettingsCard
import com.maglev.engine.ui.screens.settings.SettingsPage
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/** The settings-search ids of the two rows a held download points at (the RN screen's `focus` param). */
private const val FOCUS_WIFI_ONLY = "network-wifi-only"
private const val FOCUS_VPN_ONLY = "network-vpn-only"
private const val NETWORK_ROUTE = "/settings/network"

/**
 * Settings › Updates, the Compose port of app/settings/updates.tsx: the app version and its
 * update row or check row, the three "When an update is found" modes, the automatic check, the
 * feature-highlight switch, and the two self-updating lists.
 *
 * The screen reads the one updater through [UpdatesStore] and never calls it itself: a control
 * that would change the update asks [UpdateActions], which the host implements by handing the
 * request to the machine that owns it (the React Native updater until it is retired). Until the
 * host wires those actions, a network button is drawn disabled rather than doing nothing when
 * tapped; the saved preferences (mode, toggles) still write the one payload.
 *
 * [appVersion] is Constants.expoConfig.version (the package manager's versionName), read here
 * for the version row and the newer-Android line.
 */
@Composable
internal fun UpdatesScreen(navigation: ComposeNavigation, store: UpdatesStore) {
    val context = LocalContext.current
    val app = context.applicationContext
    val appVersion = remember(app) { installedVersion(app) }
    val phoneApi = Build.VERSION.SDK_INT
    val debugBuild = remember(app) { (app.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0 }

    val update by store.state.collectAsState()
    val managedCheck by store.managedCheck.collectAsState()
    val note by store.checkNote.collectAsState()
    val prefs by store.prefs.collectAsState()
    val listPrefs by store.listPrefs.collectAsState()
    val lists by store.lists.collectAsState()
    val newestFilterAt by store.newestFilterAt.collectAsState()
    val blockedBy by store.blockedBy.collectAsState()
    val wifiOnly by store.wifiOnly.collectAsState()
    val installStalled by store.installStalled.collectAsState()
    val failure by store.failure.collectAsState()
    val rechecking by store.rechecking.collectAsState()
    val firstUpdate by store.firstUpdate.collectAsState()
    val recheckResult by store.recheckResult.collectAsState()
    val managedBy by store.managedBy.collectAsState()
    val foreignBuild by store.foreign.collectAsState()

    val actions by store.actions.collectAsState()
    var cardOpen by rememberSaveable { mutableStateOf(false) }
    var unsignedAsk by rememberSaveable { mutableStateOf(false) }

    val info = shownInfo(update)
    val newerManaged = (managedCheck as? ManagedCheck.Newer)?.info
    val hasUpdate = hasUpdate(update, managedCheck)
    val version = updateVersion(update, managedCheck)
    // The sheet stays open on failures that dropped the find so the user sees why it failed and can act:
    // this is the state's own info, not the one useHasUpdate drops for the check row.
    val cardInfo = if (update.kind != "done") updateInfoOf(update) else null
    LaunchedEffect(cardOpen, cardInfo) {
        if (cardOpen && cardInfo == null) cardOpen = false
    }
    val checking = update.kind == "checking" || managedCheck == ManagedCheck.Checking
    // A failure that dropped its find leaves nothing to offer: closing the card dismisses it.
    val droppedCode =
        when (update) {
            is UpdateState.DownloadFailed -> update.code.takeIf { dropsFind(it) }
            is UpdateState.InstallFailed -> update.code.takeIf { dropsFind(it) }
            else -> null
        }
    // Signed with another key: no check, no modes, only the way to the release build. A debug build just says so.
    val foreign = managedBy == null && (update is UpdateState.ForeignBuild || foreignBuild)

    SettingsPage(title = UpdatesCopy.title, onBack = { navigation.back() }) {
        SectionHeader(UpdatesCopy.sectionApp)
        SettingsCard {
            ListRow(
                title = UpdatesCopy.appVersionRow,
                value = if (hasUpdate) null else appVersion,
                accessory =
                    if (hasUpdate) {
                        ({ VersionEnd(appVersion) })
                    } else {
                        null
                    },
            )
            if (!foreign) {
                if (hasUpdate) {
                    ListRow(
                        title = version?.let { UpdatesCopy.available(it) } ?: "",
                        subtitle = managedBy?.let { UpdatesCopy.managedBy(it) },
                        icon = "download",
                        onPress = {
                            val target = newerManaged
                            if (target != null) {
                                WebBrowser.open(app, null, target.pageUrl)
                            } else {
                                cardOpen = true
                            }
                        },
                    )
                } else {
                    ListRow(
                        title = UpdatesCopy.checkTitle,
                        subtitle = androidLine(note, phoneApi, info?.version, appVersion),
                        icon = "retry",
                        value = checkValue(update, managedCheck, note, failure),
                        // No host action: the row would be a dead tap, so it says so by being disabled.
                        disabled = checking || actions == null,
                        onPress = { actions?.check() },
                    )
                }
            }
            if (!foreign && managedBy == null && !hasUpdate) {
                ListRow(
                    title = UpdatesCopy.unsignedTitle,
                    subtitle = UpdatesCopy.unsignedSubtitle,
                    disabled = checking || actions == null,
                    onPress = { unsignedAsk = true },
                )
            }
            if (managedBy != null) {
                ListRow(title = UpdatesCopy.updatesTitle, subtitle = UpdatesCopy.managedBy(managedBy ?: ""))
            } else if (foreign) {
                ListRow(
                    title = UpdatesCopy.updatesTitle,
                    subtitle = if (debugBuild) UpdatesCopy.foreignDevBuild else UpdatesCopy.foreignBody,
                )
                if (!debugBuild) {
                    Box(Modifier.padding(MaglevSpacing.lg)) {
                        Button(
                            label = UpdatesCopy.foreignButton,
                            variant = ButtonVariant.Secondary,
                            icon = "github",
                            onPress = { WebBrowser.open(app, null, UpdatesCopy.releasesPageUrl) },
                        )
                    }
                }
            } else {
                UpdateModesBlock(mode = prefs.updateMode, onMode = { store.setUpdateMode(it) })
                ListRow(
                    title = UpdatesCopy.autoCheck,
                    subtitle = UpdatesCopy.autoCheckHint,
                    accessory = {
                        Toggle(
                            value = prefs.updateAutoCheck,
                            onValueChange = { store.setAutoCheck(it) },
                            accessibilityLabel = UpdatesCopy.autoCheck,
                        )
                    },
                )
            }
            ListRow(
                title = UpdatesCopy.highlightTitle,
                subtitle = UpdatesCopy.highlightSubtitle,
                accessory = {
                    Toggle(
                        value = prefs.showHighlights,
                        onValueChange = { store.setShowHighlights(it) },
                        accessibilityLabel = UpdatesCopy.highlightTitle,
                    )
                },
            )
        }

        SectionHeader(UpdatesCopy.sectionLists)
        Caption(UpdatesCopy.listsCaption)
        SettingsCard {
            ListRow(
                title = UpdatesCopy.listsAutoUpdate,
                subtitle = UpdatesCopy.listsAutoUpdateSubtitle,
                accessory = {
                    Toggle(
                        value = listPrefs.listsAutoCheck,
                        onValueChange = { store.setListsAutoCheck(it) },
                        accessibilityLabel = UpdatesCopy.listsAutoUpdate,
                    )
                },
            )
            ListsCheckRow(
                title = UpdatesCopy.adListTitle,
                line = lines(adLine(newestFilterAt), adResult(lists.ad)),
                busy = listsCheckBusy(lists, "ad"),
                enabled = actions != null,
                onCheck = { actions?.checkLists("ad") },
            )
            ListsCheckRow(
                title = UpdatesCopy.sourcesTitle,
                line = lines(sourcesLine(listPrefs), sourcesResult(lists.sources)),
                busy = listsCheckBusy(lists, "sources"),
                enabled = actions != null,
                onCheck = { actions?.checkLists("sources") },
            )
        }

        Sheet(
            visible = cardOpen && cardInfo != null,
            onClose = {
                if (droppedCode != null) actions?.dismissFailure()
                store.clearRecheckResult()
                cardOpen = false
            },
            title = cardInfo?.let { UpdatesCopy.cardTitle(it.version) } ?: "",
        ) {
            if (cardInfo != null) {
                UpdateCard(
                    state = update,
                    info = cardInfo,
                    blockedBy = blockedBy,
                    wifiOnly = wifiOnly,
                    installStalled = installStalled,
                    failure = failure,
                    rechecking = rechecking,
                    firstUpdate = firstUpdate,
                    recheckResult = recheckResult,
                    actions = actions,
                    onClose = { cardOpen = false },
                    onNetwork = { focus ->
                        cardOpen = false
                        navigation.open(NETWORK_ROUTE, focus)
                    },
                )
            }
        }

        if (unsignedAsk) {
            UnsignedDialog(
                onDismiss = { unsignedAsk = false },
                onConfirm = {
                    unsignedAsk = false
                    actions?.checkUnsigned()
                },
            )
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The App card
// ---------------------------------------------------------------------------------------------

/** The version row's end when an update waits: the installed version, then the badge. */
@Composable
private fun VersionEnd(appVersion: String) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(appVersion, MaglevTheme.type.body, MaglevTheme.colors.textMuted, fontSize = MaglevTypeSize.base)
        VersionBadge()
    }
}

@Composable
private fun VersionBadge() {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Box(
        Modifier
            .background(colors.accent, RoundedCornerShape(MaglevRadius.sm))
            .padding(horizontal = MaglevSpacing.sm, vertical = MaglevSpacing.xs)
            .semantics { contentDescription = UpdatesCopy.versionBadge },
    ) {
        KitText(UpdatesCopy.versionBadge, type.bodyStrong, colors.onAccent, Modifier.a11yHidden(), MaglevTypeSize.sm)
    }
}

/** "When an update is found": the three modes, one radio group, each card a radio. */
@Composable
private fun UpdateModesBlock(mode: String, onMode: (String) -> Unit) {
    Column(
        Modifier
            .padding(MaglevSpacing.lg)
            .selectableGroup()
            .semantics { contentDescription = UpdatesCopy.updatesTitle },
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        GroupLabel(UpdatesCopy.whenFound)
        UpdatesCopy.modes.forEach { option ->
            UpdateModeCard(option = option, selected = mode == option.value, onPress = { onMode(option.value) })
        }
    }
}

@Composable
private fun UpdateModeCard(option: UpdateModeOption, selected: Boolean, onPress: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    PressableScale(
        onPress = { if (!selected) onPress() },
        haptic = MaglevHaptic.Select,
        selected = selected,
        role = Role.RadioButton,
        shape = shape,
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = "${option.title}. ${option.description}" },
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 64.dp)
                .clip(shape)
                .background(if (selected) colors.selBg else colors.bg)
                .border(1.dp, if (selected) colors.selBorder else colors.border, shape)
                .padding(horizontal = MaglevSpacing.md, vertical = MaglevSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(32.dp)
                    .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm))
                    .a11yHidden(),
                contentAlignment = Alignment.Center,
            ) {
                PixelIcon(option.icon, size = 20.dp, color = colors.textMuted)
            }
            Column(Modifier.weight(1f).a11yHidden()) {
                KitText(option.title, type.monoBold, colors.text, fontSize = MaglevTypeSize.md)
                KitText(
                    option.description,
                    type.body.copy(lineHeight = 17.sp),
                    colors.textMuted,
                    Modifier.padding(top = MaglevSpacing.xs),
                    MaglevTypeSize.sm,
                )
            }
            RadioDot(selected)
        }
    }
}

/** The 18 dp square pixel radio: a 2 dp outline and an 8 dp accent dot when chosen. */
@Composable
private fun RadioDot(selected: Boolean) {
    val colors = MaglevTheme.colors
    Box(
        Modifier
            .size(18.dp)
            .border(2.dp, if (selected) colors.accent else colors.borderStrong),
        contentAlignment = Alignment.Center,
    ) {
        if (selected) Box(Modifier.size(8.dp).background(colors.accent))
    }
}

// ---------------------------------------------------------------------------------------------
// The Lists card
// ---------------------------------------------------------------------------------------------

/** A list row whose accessory is its own Check now button, fixed at three touch targets wide. */
@Composable
private fun ListsCheckRow(title: String, line: String, busy: Boolean, enabled: Boolean, onCheck: () -> Unit) {
    ListRow(
        title = title,
        subtitle = line,
        accessory = {
            Box(Modifier.width(MaglevTouch.min * 3)) {
                Button(
                    // Dots only while it checks: the row's own line already says Checking.
                    label = if (busy) "" else UpdatesCopy.checkNow,
                    variant = ButtonVariant.Secondary,
                    fullWidth = true,
                    loading = busy,
                    disabled = !enabled,
                    onPress = onCheck,
                    accessibilityLabel = "${UpdatesCopy.checkNow}: $title",
                )
            }
        },
    )
}

// ---------------------------------------------------------------------------------------------
// The update card (the sheet)
// ---------------------------------------------------------------------------------------------

@Composable
private fun UpdateCard(
    state: UpdateState,
    info: UpdateInfo,
    blockedBy: String?,
    wifiOnly: Boolean,
    installStalled: Boolean,
    failure: UpdateFailure?,
    rechecking: Boolean,
    firstUpdate: Boolean,
    recheckResult: RecheckResult,
    actions: UpdateActions?,
    onClose: () -> Unit,
    onNetwork: (String?) -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val context = LocalContext.current
    // The "tap the notice" line is true only where the install notice shows and can be tapped:
    // Android 10+ with notifications allowed. Read on each mount, like the RN effect.
    val noticeTappable =
        remember(context) {
            Build.VERSION.SDK_INT >= 29 &&
                (context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)?.areNotificationsEnabled() == true
        }
    val text = plainNotes(info.notes)
    val waiting = waitingOnRule(state, blockedBy, wifiOnly)
    val status = statusLine(state, blockedBy, wifiOnly, installStalled, failure)
    val canInstall = CardButtons.canInstall(state)
    val canDownload = CardButtons.canDownload(state, waiting)
    val canRecheck = CardButtons.canRecheck(state)
    val canSkip = CardButtons.canSkip(state, info.signed, waiting)
    val failed = state is UpdateState.DownloadFailed || state is UpdateState.InstallFailed
    val code =
        when (state) {
            is UpdateState.DownloadFailed -> state.code
            is UpdateState.InstallFailed -> state.code
            else -> ""
        }
    val refusal = refusalLine(state)

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
        GroupLabel(UpdatesCopy.whatsNew)
        Column(Modifier.heightIn(max = 200.dp).verticalScroll(rememberScrollState())) {
            KitText(text.ifEmpty { UpdatesCopy.noNotes }, type.body, colors.textMuted, fontSize = MaglevTypeSize.base)
        }
        if (status != null) {
            KitText(status.text, type.body, if (status.failed) colors.danger else colors.text, fontSize = MaglevTypeSize.base)
        }
        if (refusal != null && (code == "UPDATE_INVALID" || code == "CANT_INSTALL_HERE")) Caption(refusal)
        if ((canInstall || state is UpdateState.Installing) && noticeTappable) Caption(UpdatesCopy.noticeRestartWarning)
        if (canInstall && firstUpdate) Caption(UpdatesCopy.firstUpdateHint)
        if (!info.signed) Caption(UpdatesCopy.cardUnsigned)
        if (canRecheck && !rechecking && (recheckResult == RecheckResult.Same || recheckResult == RecheckResult.Failed)) {
            Caption(if (recheckResult == RecheckResult.Same) UpdatesCopy.stillNewest else UpdatesCopy.checkAgainFailed)
        }
        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            if (state is UpdateState.NeedsPermission) {
                Button(
                    label = UpdatesCopy.allowInstalls,
                    onPress = { actions?.openInstallPermission() },
                    disabled = actions == null,
                )
            }
            if (canInstall) {
                Button(
                    label = if (state is UpdateState.InstallFailed) UpdatesCopy.retry else UpdatesCopy.install,
                    onPress = { actions?.install() },
                    disabled = actions == null,
                )
            }
            if (canDownload) {
                Button(
                    label = downloadLabel(info),
                    onPress = { actions?.download() },
                    disabled = actions == null,
                )
            }
            if (blockedBy != null) {
                Button(
                    label = UpdatesCopy.openNetwork,
                    variant = ButtonVariant.Secondary,
                    onPress = { onNetwork(if (blockedBy == "vpnOnly") FOCUS_VPN_ONLY else FOCUS_WIFI_ONLY) },
                )
            }
            if (state is UpdateState.DownloadFailed && !dropsFind(state.code)) {
                Button(
                    label = UpdatesCopy.retry,
                    onPress = { actions?.download() },
                    disabled = actions == null,
                )
            }
            Button(
                label = UpdatesCopy.later,
                variant = ButtonVariant.Ghost,
                onPress = {
                    if (failed) actions?.dismissFailure()
                    onClose()
                },
            )
            if (failed && dropsFind(code)) {
                Button(
                    label = UpdatesCopy.checkAgain,
                    variant = ButtonVariant.Ghost,
                    onPress = {
                        actions?.dismissFailure()
                        onClose()
                        actions?.check()
                    },
                    disabled = actions == null,
                )
            }
            if (canRecheck) {
                Button(
                    label = UpdatesCopy.checkAgain,
                    variant = ButtonVariant.Ghost,
                    loading = rechecking,
                    disabled = rechecking || actions == null,
                    onPress = { actions?.recheck() },
                )
            }
            if (canSkip) {
                Button(
                    label = UpdatesCopy.skip,
                    variant = ButtonVariant.Ghost,
                    onPress = {
                        actions?.skip()
                        onClose()
                    },
                    disabled = actions == null,
                )
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The unsigned check's dialog
// ---------------------------------------------------------------------------------------------

@Composable
private fun UnsignedDialog(onDismiss: () -> Unit, onConfirm: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.xl)
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(dismissOnBackPress = true, dismissOnClickOutside = true),
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(colors.surface)
                .border(1.dp, colors.border, shape)
                .padding(MaglevSpacing.xl),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
        ) {
            KitText(
                UpdatesCopy.unsignedDialogTitle,
                type.bodyStrong,
                colors.text,
                Modifier.semantics { heading() },
                MaglevTypeSize.xl,
            )
            KitText(UpdatesCopy.unsignedDialogBody, type.body, colors.textMuted, fontSize = MaglevTypeSize.base)
            // ButtonPair: side by side (Cancel left, the main action right, read first) until a half
            // is narrower than its label, then a full-width stack with the main action on top.
            BoxWithConstraints {
                val stack = maxWidth / 2 < 132.dp * LocalDensity.current.fontScale
                if (stack) {
                    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                        Button(label = UpdatesCopy.unsignedConfirm, onPress = onConfirm, modifier = Modifier.fillMaxWidth())
                        Button(label = UpdatesCopy.unsignedCancel, variant = ButtonVariant.Secondary, onPress = onDismiss, modifier = Modifier.fillMaxWidth())
                    }
                } else {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                        Button(
                            label = UpdatesCopy.unsignedCancel,
                            variant = ButtonVariant.Secondary,
                            onPress = onDismiss,
                            modifier = Modifier.weight(1f).semantics { traversalIndex = 1f },
                        )
                        Button(
                            label = UpdatesCopy.unsignedConfirm,
                            onPress = onConfirm,
                            modifier = Modifier.weight(1f).semantics { traversalIndex = 0f },
                        )
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Small shared pieces (the RN screen's Caption and s.label)
// ---------------------------------------------------------------------------------------------

@Composable
private fun GroupLabel(text: String) {
    KitText(text, MaglevTheme.type.bodyStrong, MaglevTheme.colors.text, fontSize = MaglevTypeSize.base)
}

/** Small muted explanation under a control (SettingsParts.tsx Caption). */
@Composable
private fun Caption(text: String, modifier: Modifier = Modifier) {
    KitText(text, MaglevTheme.type.body.copy(lineHeight = 17.sp), MaglevTheme.colors.textMuted, modifier, MaglevTypeSize.sm)
}

/** Constants.expoConfig.version: the version the Kotlin platform reads from the package manager. */
private fun installedVersion(context: Context): String =
    try {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "—"
    } catch (e: Exception) {
        "—"
    }
