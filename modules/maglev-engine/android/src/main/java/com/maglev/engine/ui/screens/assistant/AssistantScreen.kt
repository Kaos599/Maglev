@file:OptIn(ExperimentalLayoutApi::class)

package com.maglev.engine.ui.screens.assistant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imeNestedScroll
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.data.AssistantPrefsStore
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.FieldSize
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressFeedback
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlin.math.roundToInt

/**
 * The Assistant tab (US01): the port of app/(tabs)/assistant.tsx and its chat view.
 *
 * The first-use notice is real: it reads and writes the same saved prefs the React Native
 * screen does. The chat beside it draws [AssistantHost], the host-owned chat state; the screen
 * never talks to the model, the engine or search, and keeps no copy of the chat.
 *
 * Every state the RN screen has is drawn: the notice, the gate (with no chat and with one), the
 * empty chat with its suggestions, the list (user and assistant messages, notes, errors, steps,
 * results, proposal cards, questions, links), the working row, the composer with Send/Stop, and
 * the clear, capabilities and jargon sheets.
 */
@Composable
internal fun AssistantScreen(
    host: AssistantHost,
    prefsStore: AssistantPrefsStore,
    navigation: ComposeNavigation,
) {
    val colors = MaglevTheme.colors
    val prefs by prefsStore.prefs.collectAsState()
    val chat by host.state.collectAsState()

    var term by remember { mutableStateOf<String?>(null) }
    var confirmClear by remember { mutableStateOf(false) }
    var capsOpen by remember { mutableStateOf(false) }
    var autoOpened by remember { mutableStateOf(false) }

    val openSettings: () -> Unit = { navigation.open("/settings/assistant") }
    val openTarget: (ScreenTarget) -> Unit = { target -> navigation.openTarget(target) }

    // Open once on first sight. autoOpened stops it reopening before the close saves capabilitiesSeenAt.
    LaunchedEffect(chat.gate, prefs.capabilitiesSeenAt, prefs.warningAcceptedAt) {
        if (prefs.warningAcceptedAt != null && !autoOpened && shouldAutoOpenCapabilities(chat.gate, prefs.capabilitiesSeenAt)) {
            autoOpened = true
            capsOpen = true
        }
    }
    val closeCaps: () -> Unit = {
        capsOpen = false
        if (prefs.capabilitiesSeenAt == null) prefsStore.markCapabilitiesSeen(System.currentTimeMillis())
    }

    rememberChatAnnouncements(chat.items)

    if (prefs.warningAcceptedAt == null) {
        NoticeScreen(
            onAccept = { prefsStore.acceptWarning(System.currentTimeMillis()) },
            onLater = { navigation.open("/") },
        )
    } else {
        Column(
            Modifier
                .fillMaxSize()
                .background(colors.bg)
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
        ) {
            AssistantHeader(
                actions = {
                    PressableScale(
                        onPress = { capsOpen = true },
                        feedback = PressFeedback.Sink,
                        modifier =
                            Modifier
                                .size(MaglevTouch.min)
                                .semantics { contentDescription = AssistantCopy.CAPABILITIES_ACTION },
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            PixelIcon("about", size = 20.dp, color = colors.textMuted)
                        }
                    }
                    if (chat.items.isNotEmpty()) {
                        PressableScale(
                            onPress = { confirmClear = true },
                            haptic = CLEAR_HAPTIC,
                            modifier =
                                Modifier
                                    .heightIn(min = MaglevTouch.min)
                                    .widthIn(min = 56.dp)
                                    .padding(horizontal = MaglevSpacing.sm)
                                    .semantics { contentDescription = AssistantCopy.CLEAR_CHAT },
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                KitText(AssistantCopy.CLEAR, MaglevTheme.type.bodyStrong, colors.textMuted, fontSize = MaglevTypeSize.base)
                            }
                        }
                    }
                },
            )
            Column(Modifier.weight(1f).imePadding()) {
                Box(Modifier.weight(1f)) {
                    ChatBody(
                        chat = chat,
                        onOpenSettings = openSettings,
                        onTerm = { term = it },
                        onChooseFiles = { source -> navigation.push(Href.Named("/add-torrent", mapOf("source" to source))) },
                        onOpenTarget = openTarget,
                        host = host,
                        onCapabilities = { capsOpen = true },
                    )
                }
                if (chat.gate == ChatGate.READY) {
                    ComposerBar(
                        busy = chat.busy,
                        onSend = host::send,
                        onStop = host::stop,
                        modelText = modelChipText(chat.modelName, chat.providerName),
                        onOpenModel = openSettings,
                        contextText = tokensLine(chat.tokensUsed),
                    )
                } else if (chat.items.isNotEmpty()) {
                    GateRow(line = AssistantCopy.gateLine(chat.gate), onOpenSettings = openSettings)
                }
            }
        }
    }

    ClearChatSheet(
        visible = confirmClear,
        onClose = { confirmClear = false },
        onClear = {
            confirmClear = false
            host.clear()
        },
    )
    CapabilitiesSheet(
        visible = capsOpen,
        onClose = closeCaps,
        modelName = chat.modelName,
        providerName = chat.providerName,
    )
    JargonSheet(termKey = term, onClose = { term = null })
}

// ---------------------------------------------------------------- header

/** The RN Screen header: a 56 dp row with the title and the screen's actions on the right. */
@Composable
private fun AssistantHeader(actions: @Composable RowScope.() -> Unit = {}) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .padding(horizontal = MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        KitText(
            AssistantCopy.TITLE,
            type.heading,
            colors.text,
            Modifier
                .weight(1f)
                .padding(start = MaglevSpacing.sm)
                .semantics { heading() },
            MaglevTypeSize.xl,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Row(verticalAlignment = Alignment.CenterVertically, content = actions)
    }
}

// ---------------------------------------------------------------- the first-use notice

/** The usage notice, shown until accepted. "Not now" goes back to Transfers. */
@Composable
private fun NoticeScreen(onAccept: () -> Unit, onLater: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column(
        Modifier
            .fillMaxSize()
            .background(colors.bg)
            .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)),
    ) {
        AssistantHeader()
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
        ) {
            KitText(
                AssistantCopy.NOTICE_LEAD,
                type.heading,
                colors.text,
                Modifier.semantics { heading() },
                MaglevTypeSize.xl,
            )
            AssistantCopy.NOTICE.forEach { point ->
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                    PixelIcon(point.icon, size = 20.dp, color = colors.accentText)
                    Column(
                        Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                    ) {
                        KitText(point.title, type.bodyStrong, colors.text, fontSize = MaglevTypeSize.lg)
                        KitText(point.body, type.body.copy(lineHeight = 19.sp), colors.textMuted, fontSize = MaglevTypeSize.md)
                    }
                }
            }
            KitText(AssistantCopy.NOTICE_LEGAL, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
            Column(
                Modifier.padding(top = MaglevSpacing.sm),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                Button(AssistantCopy.NOTICE_ACCEPT, onPress = onAccept, modifier = Modifier.fillMaxWidth())
                Button(
                    AssistantCopy.NOTICE_LATER,
                    onPress = onLater,
                    modifier = Modifier.fillMaxWidth(),
                    variant = ButtonVariant.Ghost,
                )
            }
            Box(Modifier.height(MaglevSpacing.xxxl))
        }
    }
}

// ---------------------------------------------------------------- the chat body

@Composable
private fun ChatBody(
    chat: AssistantChatState,
    host: AssistantHost,
    onOpenSettings: () -> Unit,
    onTerm: (String) -> Unit,
    onChooseFiles: (String) -> Unit,
    onOpenTarget: (ScreenTarget) -> Unit,
    onCapabilities: () -> Unit,
) {
    val ready = chat.gate == ChatGate.READY
    when {
        !ready && chat.items.isEmpty() ->
            EmptyBlock(
                icon = "assistant",
                title = AssistantCopy.gateLine(chat.gate),
                primary = EmptyBlockAction(AssistantCopy.OPEN_SETTINGS, onPress = onOpenSettings),
            )
        chat.items.isEmpty() ->
            EmptyChat(providerName = chat.providerName, onPick = host::send, onCapabilities = onCapabilities)
        else ->
            ChatList(
                items = chat.items,
                working = if (chat.busy) workingLabel(chat.phase) else null,
                host = host,
                onTerm = onTerm,
                onOpenSettings = onOpenSettings,
                onRetry = host::retry,
                onChooseFiles = onChooseFiles,
                onOpenTarget = onOpenTarget,
            )
    }
}

/** No messages yet: one-tap prompts, what leaves the phone, and the way to the capabilities sheet. */
@Composable
private fun EmptyChat(providerName: String, onPick: (String) -> Unit, onCapabilities: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    // The RN scroll's content grows to the screen and centres (flexGrow: 1, justifyContent: center).
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val viewport = maxHeight
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .heightIn(min = viewport)
                .padding(MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg, Alignment.CenterVertically),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                SUGGESTIONS.forEach { suggestion -> Chip(label = suggestion, onPress = { onPick(suggestion) }) }
            }
            KitText(
                AssistantCopy.privacyProvider(providerName),
                type.body.copy(lineHeight = 18.sp),
                colors.textMuted,
                fontSize = MaglevTypeSize.md,
            )
            KitText(
                AssistantCopy.PRIVACY_SAVED,
                type.body.copy(lineHeight = 18.sp),
                colors.textMuted,
                fontSize = MaglevTypeSize.md,
            )
            Button(AssistantCopy.WHAT_CAN_IT_DO, onPress = onCapabilities, variant = ButtonVariant.Ghost)
        }
    }
}

/**
 * The chat list, newest at the bottom. It is a reversed LazyColumn, like the RN inverted list,
 * so it stays pinned to the newest message while text streams in; the working row sits at the
 * newest end, under the last message.
 */
@Composable
private fun ChatList(
    items: List<ChatItem>,
    working: String?,
    host: AssistantHost,
    onTerm: (String) -> Unit,
    onOpenSettings: () -> Unit,
    onRetry: () -> Unit,
    onChooseFiles: (String) -> Unit,
    onOpenTarget: (ScreenTarget) -> Unit,
) {
    val newestFirst = remember(items) { items.asReversed() }
    LazyColumn(
        // Dragging the list dismisses the keyboard, as keyboardDismissMode="on-drag" did.
        modifier = Modifier.fillMaxSize().imeNestedScroll(),
        reverseLayout = true,
        contentPadding = PaddingValues(MaglevSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
    ) {
        if (working != null) {
            item(key = "working") { WorkingRow(working) }
        }
        items(newestFirst, key = { it.id }) { item ->
            ChatItemView(
                item = item,
                onTerm = onTerm,
                onOpenSettings = onOpenSettings,
                onRetry = onRetry,
                onChooseFiles = onChooseFiles,
                onOpenTarget = onOpenTarget,
                host = host,
            )
        }
    }
}

// ---------------------------------------------------------------- composer

/** Prompt input: a field that grows to a few lines, Send that becomes Stop, the model chip and the token line. */
@Composable
private fun ComposerBar(
    busy: Boolean,
    onSend: (String) -> Unit,
    onStop: () -> Unit,
    modelText: String,
    onOpenModel: () -> Unit,
    contextText: String,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var text by rememberSaveable { mutableStateOf("") }
    val fontScale = LocalDensity.current.fontScale
    val maxLines = (5 * maxOf(1f, minOf(fontScale, 2f))).roundToInt()
    val trimmed = text.trim()
    val canSend = !busy && trimmed.isNotEmpty()
    val submit = {
        if (canSend) {
            onSend(trimmed)
            text = ""
        }
    }
    Column(Modifier.fillMaxWidth().background(colors.bg)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        Row(
            Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.lg),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PressableScale(
                onPress = onOpenModel,
                modifier =
                    Modifier
                        .weight(1f, fill = false)
                        .heightIn(min = MaglevTouch.min)
                        .semantics { contentDescription = AssistantCopy.modelLabel(modelText) },
            ) {
                Row(
                    Modifier.a11yHidden(),
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    PixelIcon("assistant", size = 16.dp, color = colors.textMuted)
                    KitText(
                        modelText,
                        type.mono,
                        colors.textMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        fontSize = MaglevTypeSize.sm,
                    )
                }
            }
            KitText(
                contextText,
                type.mono,
                colors.textMuted,
                Modifier.semantics { contentDescription = contextText },
                MaglevTypeSize.sm,
            )
        }
        Row(
            Modifier.fillMaxWidth().padding(start = MaglevSpacing.lg, end = MaglevSpacing.lg, bottom = MaglevSpacing.sm),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.Bottom,
        ) {
            TextField(
                value = text,
                onValueChange = { if (it.length <= COMPOSER_MAX) text = it },
                modifier = Modifier.weight(1f),
                placeholder = AssistantCopy.COMPOSER_PLACEHOLDER,
                multiline = true,
                minLines = 1,
                maxLines = maxLines,
                size = FieldSize.Lg,
                accessibilityLabel = AssistantCopy.COMPOSER_LABEL,
            )
            PressableScale(
                onPress = { if (busy) onStop() else submit() },
                enabled = busy || canSend,
                modifier =
                    Modifier
                        .heightIn(min = MaglevTouch.min)
                        .widthIn(min = 56.dp)
                        .alpha(if (!busy && !canSend) 0.4f else 1f)
                        .semantics { contentDescription = if (busy) AssistantCopy.STOP else AssistantCopy.SEND },
            ) { pressed ->
                Box(
                    Modifier
                        .fillMaxSize()
                        .clip(RoundedCornerShape(MaglevRadius.md))
                        .background(if (pressed) colors.surfaceRaised else Color.Transparent)
                        .padding(horizontal = MaglevSpacing.xs),
                    contentAlignment = Alignment.Center,
                ) {
                    KitText(
                        if (busy) AssistantCopy.STOP else AssistantCopy.SEND,
                        type.bodyStrong,
                        if (busy) colors.danger else colors.accentText,
                        Modifier.a11yHidden(),
                        fontSize = MaglevTypeSize.md,
                    )
                }
            }
        }
    }
}

/** The composer's own cap, from Composer.tsx (4000 characters). */
private const val COMPOSER_MAX = 4000

/** The gate line and Open settings share one row at the bottom when the chat has items. */
@Composable
private fun GateRow(line: String, onOpenSettings: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column {
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
        Row(
            Modifier.fillMaxWidth().padding(MaglevSpacing.lg),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            KitText(
                line,
                type.body.copy(lineHeight = 20.sp),
                colors.text,
                Modifier.weight(1f),
                MaglevTypeSize.base,
            )
            Button(AssistantCopy.OPEN_SETTINGS, onPress = onOpenSettings, variant = ButtonVariant.Secondary)
        }
    }
}

// ---------------------------------------------------------------- clear chat

@Composable
private fun ClearChatSheet(visible: Boolean, onClose: () -> Unit, onClear: () -> Unit) {
    Sheet(
        visible = visible,
        onClose = onClose,
        title = AssistantCopy.CLEAR_TITLE,
        subtitle = AssistantCopy.CLEAR_SUBTITLE,
        actions = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(
                    AssistantCopy.CANCEL,
                    onPress = onClose,
                    modifier = Modifier.weight(1f),
                    variant = ButtonVariant.Secondary,
                )
                Button(
                    AssistantCopy.CLEAR,
                    onPress = onClear,
                    modifier = Modifier.weight(1f).semantics { traversalIndex = -1f },
                    variant = ButtonVariant.Danger,
                )
            }
        },
    ) {}
}

// ---------------------------------------------------------------- announcements

/**
 * Speaks chat changes once, instead of a live region that would re-read every streamed token:
 * a finished assistant message, a new error, note or question, and a card that settles. Items
 * already on screen when the view mounts are not read again. The decision is pure
 * ([announcements]); this only hands its line to Android.
 */
@Composable
private fun rememberChatAnnouncements(items: List<ChatItem>) {
    val view = LocalView.current
    var seen by remember { mutableStateOf<Map<String, String>?>(null) }
    LaunchedEffect(items) {
        val next = announcements(items, seen)
        seen = next.signatures
        next.line?.let { view.announceForAccessibility(it) }
    }
}

// ---------------------------------------------------------------- navigation

/**
 * Opens a ScreenTarget the way routeForTarget + router.push did: a tab root is selected (its
 * filter or query is local state there), anything else is pushed with its params.
 */
private fun ComposeNavigation.openTarget(target: ScreenTarget) {
    val route = routeForTarget(target)
    when (route.pathname) {
        "/", "/search" -> open(route.pathname)
        else ->
            push(
                if (route.params.isEmpty()) Href.Path(route.pathname) else Href.Named(route.pathname, route.params),
            )
    }
}
