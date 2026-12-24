package com.maglev.engine.ui.screens.tips

import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/** Tabs are switched to, not pushed. Everything else opens on top of this screen. */
private val TAB_ROUTES = setOf("/", "/browse", "/search", "/feeds")

/**
 * Settings › Tips: one tip at a time, by topic. Swipe or use the arrows; the topic name opens the
 * picker. The Compose port of app/settings/tips.tsx, with the copy and states of TipsCopy.kt.
 */
@Composable
internal fun TipsScreen(
    params: Map<String, String>,
    navigation: ComposeNavigation,
    store: TipsPositionStore,
) {
    val colors = MaglevTheme.colors
    val topics = remember { deckTopics() }

    // The first composition decides the start; later changes to the route param are ignored.
    val start = remember {
        val saved = store.read()
        val asked = params["topic"]?.let { value -> topics.firstOrNull { it.id.wire == value }?.id }
        val id = asked
            ?: saved?.takeIf { position -> topics.any { it.id == position.topic } }?.topic
            ?: topics.first().id
        val tips = topics.first { it.id == id }.tips.size
        val index = if (asked == null && saved?.topic == id) minOf(saved.index, tips - 1) else 0
        id to index
    }

    var topicId by rememberSaveable { mutableStateOf(start.first) }
    var index by rememberSaveable { mutableIntStateOf(start.second) }
    var picker by rememberSaveable { mutableStateOf(false) }
    var stepsTipId by rememberSaveable { mutableStateOf<String?>(null) }

    val topic = topics.firstOrNull { it.id == topicId } ?: topics.first()
    val count = topic.tips.size
    val atEnd = index >= count
    val next = nextTopic(topics, topic.id)
    val tip = if (atEnd) null else topic.tips[index]

    LaunchedEffect(topic.id, index, count) {
        store.save(TipsPosition(topic.id, minOf(index, count - 1)))
    }

    val move: (Int) -> Unit = { delta -> index = (index + delta).coerceIn(0, count) }
    val pickTopic: (TipTopicId) -> Unit = { id ->
        topicId = id
        index = 0
        picker = false
    }
    fun open(action: TipAction) {
        val route = action.route ?: return
        if (route in TAB_ROUTES) navigation.open(route) else navigation.open(route, action.focus)
    }
    val onAction: () -> Unit = {
        val current = tip
        if (current != null) {
            if (current.action.steps.isNotEmpty()) stepsTipId = current.id else open(current.action)
        }
    }

    Column(Modifier.fillMaxSize().background(colors.bg).safeDrawingPadding()) {
        TipsHeader(topic, onBack = navigation::back, onOpenPicker = { picker = true })
        Box(
            Modifier
                .weight(1f)
                .padding(top = MaglevSpacing.xxl, start = MaglevSpacing.lg, end = MaglevSpacing.lg),
        ) {
            TipsDeck(index = index, last = count, onMove = move) {
                if (tip != null) {
                    TipCard(tip, topic, onAction)
                } else {
                    EndCard(topic, next, onNext = { pickTopic(next.id) }, onPick = { picker = true })
                }
            }
        }
        TipsBar(index, count, onPrev = { move(-1) }, onNext = { move(1) })
    }

    if (picker) TopicPicker(topics, topic.id, onPick = pickTopic, onClose = { picker = false })

    val stepsTip = stepsTipId?.let { id -> TIPS.firstOrNull { it.id == id } }
    if (stepsTip != null) {
        StepsSheet(
            tip = stepsTip,
            onClose = { stepsTipId = null },
            onOpen = {
                stepsTipId = null
                open(stepsTip.action)
            },
        )
    }
}

// ---------------------------------------------------------------------------------------------
// Chrome
// ---------------------------------------------------------------------------------------------

/** 64 dp header: Back, the topic name with a chevron (opens the picker), the topic's tip count. */
@Composable
private fun TipsHeader(topic: DeckTopic, onBack: () -> Unit, onOpenPicker: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Column {
        Row(
            Modifier
                .fillMaxWidth()
                .height(64.dp)
                .padding(start = MaglevSpacing.xs, end = MaglevSpacing.lg),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
        ) {
            Pressable(
                onClick = onBack,
                modifier = Modifier
                    .size(MaglevTouch.min + 4.dp)
                    .clip(RoundedCornerShape(MaglevRadius.md))
                    .semantics { contentDescription = "Go back" },
            ) {
                PixelIcon("back", Modifier.align(Alignment.Center), size = 24.dp, color = colors.text)
            }
            Pressable(
                onClick = onOpenPicker,
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
                    .clip(RoundedCornerShape(MaglevRadius.md))
                    .semantics(mergeDescendants = true) {
                        contentDescription = TipsCopy.topicLabel(topic.id.label, topic.tips.size)
                    },
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = MaglevSpacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    PixelIcon(topic.id.icon, size = 20.dp, color = colors.accentText)
                    MaglevText(
                        topic.id.label,
                        type.bodyStrong,
                        // design-exception: the topic title is set at 20, between the 17 and 22 steps.
                        20.sp,
                        colors.text,
                        Modifier.weight(1f, fill = false),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    PixelIcon("chevron-down", size = 20.dp, color = colors.textMuted)
                }
            }
            MaglevText(TipsCopy.tipCount(topic.tips.size), type.mono, MaglevTypeSize.md, colors.textMuted)
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
    }
}

/** Previous and next buttons (the way to move without swiping), the position, and one tick per card. */
@Composable
private fun TipsBar(index: Int, count: Int, onPrev: () -> Unit, onNext: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val atEnd = index >= count
    Row(
        Modifier.fillMaxWidth().height(88.dp).padding(horizontal = MaglevSpacing.lg),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MaglevIconButton("back", TipsCopy.prev, onClick = onPrev, enabled = index > 0)
        Column(
            Modifier.weight(1f),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            MaglevText(
                if (atEnd) TipsCopy.done else TipsCopy.position(index + 1, count),
                type.mono,
                MaglevTypeSize.md,
                colors.text,
                Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
            Ticks(index, count, atEnd)
        }
        MaglevIconButton("forward", TipsCopy.next, onClick = onNext, enabled = !atEnd)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Ticks(index: Int, count: Int, atEnd: Boolean) {
    val colors = MaglevTheme.colors
    FlowRow(
        Modifier.widthIn(max = 200.dp).clearAndSetSemantics {},
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
    ) {
        repeat(count) { i ->
            Box(
                Modifier
                    .size(8.dp)
                    .background(
                        when {
                            atEnd || i < index -> colors.textMuted
                            i == index -> colors.accent
                            else -> colors.borderStrong
                        },
                    ),
            )
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------------

/** The picture area is shorter on small phones so the text and the button always fit. */
@Composable
private fun pictureHeight(): Dp {
    val screen = LocalConfiguration.current.screenHeightDp
    return (screen * 0.26f).roundToInt().coerceIn(140, 240).dp
}

@Composable
private fun Picture(height: Dp, content: @Composable BoxScope.() -> Unit) {
    val colors = MaglevTheme.colors
    Column {
        Box(
            Modifier.fillMaxWidth().height(height).background(colors.bg),
            contentAlignment = Alignment.Center,
            content = content,
        )
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
    }
}

/** One tip: picture, topic, title, body, where it lives, one action. */
@Composable
private fun TipCard(tip: Tip, topic: DeckTopic, onAction: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Column(Modifier.fillMaxSize().clip(shape).background(colors.surface).border(1.dp, colors.border, shape)) {
        Picture(pictureHeight()) {
            Box(
                Modifier
                    .size(96.dp)
                    .clip(RoundedCornerShape(MaglevRadius.xl))
                    .background(colors.surface)
                    .border(1.dp, colors.borderStrong, RoundedCornerShape(MaglevRadius.xl)),
                contentAlignment = Alignment.Center,
            ) {
                PixelIcon(tip.icon, size = 48.dp, color = colors.accentText)
            }
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(start = MaglevSpacing.xl, end = MaglevSpacing.xl, top = MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            MaglevText(topic.id.label, type.mono, MaglevTypeSize.sm, colors.textMuted)
            MaglevText(
                tip.title,
                type.heading,
                MaglevTypeSize.xxl,
                colors.text,
                Modifier.semantics { heading() },
                lineHeight = 28.sp,
            )
            MaglevText(tip.body, type.body, MaglevTypeSize.lg, colors.textMuted, lineHeight = 22.sp)
            MaglevText(
                TipsCopy.whereLabel + ": " + tip.where,
                type.mono,
                MaglevTypeSize.sm,
                colors.textMuted,
                Modifier.padding(top = MaglevSpacing.sm),
                lineHeight = 18.sp,
            )
        }
        Column(Modifier.padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            MaglevButton(
                label = tip.action.label,
                onClick = onAction,
                modifier = Modifier.fillMaxWidth(),
                variant = if (tip.action.steps.isNotEmpty()) MaglevButtonVariant.SECONDARY else MaglevButtonVariant.PRIMARY,
                size = MaglevButtonSize.LARGE,
            )
        }
    }
}

/** After the last tip of a topic: the next topic is the main button. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EndCard(topic: DeckTopic, next: DeckTopic, onNext: () -> Unit, onPick: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.lg)
    Column(Modifier.fillMaxSize().clip(shape).background(colors.surface).border(1.dp, colors.border, shape)) {
        Picture(pictureHeight()) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg),
            ) {
                FlowRow(
                    Modifier.widthIn(max = 260.dp).clearAndSetSemantics {},
                    horizontalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally),
                    // design-exception: pixel ticks sit on a 5 dp grid, like the bar ticks.
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    repeat(topic.tips.size) { Box(Modifier.size(14.dp).background(colors.accent)) }
                }
                MaglevText(TipsCopy.tipCount(topic.tips.size), type.mono, MaglevTypeSize.md, colors.textMuted)
            }
        }
        Column(
            Modifier.weight(1f).padding(start = MaglevSpacing.xl, end = MaglevSpacing.xl, top = MaglevSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            MaglevText(
                TipsCopy.endTitle(topic.id.label),
                type.heading,
                MaglevTypeSize.xxl,
                colors.text,
                Modifier.semantics { heading() },
                lineHeight = 28.sp,
            )
            MaglevText(
                TipsCopy.endBody(next.tips.size, next.id.label),
                type.body,
                MaglevTypeSize.lg,
                colors.textMuted,
                lineHeight = 22.sp,
            )
        }
        Column(Modifier.padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            MaglevButton(
                label = TipsCopy.endNext(next.id.label),
                onClick = onNext,
                modifier = Modifier.fillMaxWidth(),
                size = MaglevButtonSize.LARGE,
            )
            MaglevButton(
                label = TipsCopy.pickTopic,
                onClick = onPick,
                modifier = Modifier.fillMaxWidth(),
                variant = MaglevButtonVariant.SECONDARY,
                size = MaglevButtonSize.LARGE,
            )
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Sheets
// ---------------------------------------------------------------------------------------------

/** Every topic with its icon and tip count; the current one is marked. */
@Composable
private fun TopicPicker(
    topics: List<DeckTopic>,
    current: TipTopicId,
    onPick: (TipTopicId) -> Unit,
    onClose: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    MaglevSheet(
        title = TipsCopy.topicsTitle,
        subtitle = TipsCopy.tipCount(topics.sumOf { it.tips.size }),
        onClose = onClose,
    ) {
        topics.forEach { topic ->
            val on = topic.id == current
            val shape = RoundedCornerShape(MaglevRadius.md)
            Pressable(
                onClick = { onPick(topic.id) },
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .clip(shape)
                    .background(if (on) colors.selBg else Color.Transparent)
                    .border(1.dp, if (on) colors.accent else Color.Transparent, shape)
                    .semantics {
                        selected = on
                        contentDescription = topic.id.label + ", " + TipsCopy.tipCount(topic.tips.size)
                    }
                    .padding(horizontal = MaglevSpacing.md),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md),
                ) {
                    PixelIcon(topic.id.icon, size = 24.dp, color = if (on) colors.accentText else colors.textMuted)
                    MaglevText(topic.id.label, type.bodyStrong, MaglevTypeSize.xl, colors.text, Modifier.weight(1f))
                    MaglevText(topic.tips.size.toString(), type.mono, MaglevTypeSize.md, colors.textMuted)
                }
            }
        }
    }
}

/** The numbered steps for a card that explains something outside Maglev. */
@Composable
private fun StepsSheet(tip: Tip, onClose: () -> Unit, onOpen: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    MaglevSheet(
        title = tip.title,
        onClose = onClose,
        actions = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                if (tip.action.route != null) {
                    // ButtonPair: the main action first in code sits on the right; Cancel goes on the left.
                    MaglevButton(
                        label = "Got it",
                        onClick = onClose,
                        modifier = Modifier.weight(1f),
                        variant = MaglevButtonVariant.GHOST,
                        size = MaglevButtonSize.LARGE,
                    )
                    MaglevButton(
                        label = tip.action.routeLabel ?: tip.action.label,
                        onClick = onOpen,
                        modifier = Modifier.weight(1f),
                        size = MaglevButtonSize.LARGE,
                    )
                } else {
                    MaglevButton(
                        label = "Got it",
                        onClick = onClose,
                        modifier = Modifier.fillMaxWidth(),
                        size = MaglevButtonSize.LARGE,
                    )
                }
            }
        },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
            tip.action.steps.forEachIndexed { i, text ->
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                    Box(
                        Modifier
                            .size(28.dp)
                            .clip(RoundedCornerShape(MaglevRadius.sm))
                            .border(1.dp, colors.borderStrong, RoundedCornerShape(MaglevRadius.sm)),
                        contentAlignment = Alignment.Center,
                    ) {
                        MaglevText("${i + 1}", type.monoBold, MaglevTypeSize.md, colors.accentText)
                    }
                    MaglevText(
                        text,
                        type.body,
                        MaglevTypeSize.lg,
                        colors.text,
                        Modifier.weight(1f).padding(top = MaglevSpacing.xs),
                        lineHeight = 22.sp,
                    )
                }
            }
        }
    }
}

/**
 * The pilot's bottom sheet: a dialog pinned to the bottom, dismissed by back, the backdrop or
 * its own buttons. Dragging down and returning focus are the shared kit's job (U0.4).
 */
@Composable
private fun MaglevSheet(
    title: String,
    onClose: () -> Unit,
    subtitle: String? = null,
    actions: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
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
                    .navigationBarsPadding(),
            ) {
                Column(
                    Modifier.padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.lg),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                ) {
                    Box(
                        Modifier
                            .align(Alignment.CenterHorizontally)
                            .width(40.dp)
                            .height(4.dp)
                            .clip(RoundedCornerShape(MaglevRadius.pill))
                            .background(colors.border),
                    )
                    MaglevText(title, type.heading, MaglevTypeSize.xxl, colors.text)
                    if (subtitle != null) {
                        MaglevText(subtitle, type.mono, MaglevTypeSize.md, colors.textMuted)
                    }
                }
                Column(
                    Modifier
                        .weight(1f, fill = false)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = MaglevSpacing.xl),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
                    content = content,
                )
                if (actions != null) {
                    Box(Modifier.padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.lg)) { actions() }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The pilot's shared pieces (the real versions land in the shared kit, U0.4)
// ---------------------------------------------------------------------------------------------

@Composable
private fun MaglevText(
    text: String,
    style: TextStyle,
    size: TextUnit,
    color: Color,
    modifier: Modifier = Modifier,
    lineHeight: TextUnit? = null,
    maxLines: Int = Int.MAX_VALUE,
    overflow: TextOverflow = TextOverflow.Clip,
    textAlign: TextAlign? = null,
) {
    BasicText(
        text = text,
        modifier = modifier,
        style = style.copy(
            fontSize = size,
            color = color,
            lineHeight = lineHeight ?: TextUnit.Unspecified,
        ).let { if (textAlign != null) it.copy(textAlign = textAlign) else it },
        maxLines = maxLines,
        overflow = overflow,
    )
}

/** A pressable with the app's press feel: a 0.97 scale, no ripple. */
@Composable
private fun Pressable(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable BoxScope.() -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed && enabled) 0.97f else 1f,
        animationSpec = tween(if (pressed) 120 else 160),
        label = "press",
    )
    Box(
        modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
            }
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            ),
        content = content,
    )
}

@Composable
private fun MaglevIconButton(
    icon: String,
    label: String,
    onClick: () -> Unit,
    enabled: Boolean = true,
) {
    val colors = MaglevTheme.colors
    Pressable(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier
            .size(MaglevTouch.min + 4.dp)
            .alpha(if (enabled) 1f else 0.35f)
            .clip(RoundedCornerShape(MaglevRadius.lg))
            .background(colors.surface)
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.lg))
            .semantics { contentDescription = label },
    ) {
        PixelIcon(icon, Modifier.align(Alignment.Center), size = 24.dp, color = colors.text)
    }
}

private enum class MaglevButtonVariant { PRIMARY, SECONDARY, GHOST }

private enum class MaglevButtonSize { MEDIUM, LARGE }

@Composable
private fun MaglevButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: MaglevButtonVariant = MaglevButtonVariant.PRIMARY,
    size: MaglevButtonSize = MaglevButtonSize.MEDIUM,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    val background = when (variant) {
        MaglevButtonVariant.PRIMARY -> colors.accent
        MaglevButtonVariant.SECONDARY -> colors.surface
        MaglevButtonVariant.GHOST -> Color.Transparent
    }
    val foreground = when (variant) {
        MaglevButtonVariant.PRIMARY -> colors.onAccent
        MaglevButtonVariant.SECONDARY -> colors.text
        MaglevButtonVariant.GHOST -> colors.accentText
    }
    val border = when (variant) {
        MaglevButtonVariant.PRIMARY -> colors.accent
        MaglevButtonVariant.SECONDARY -> colors.border
        MaglevButtonVariant.GHOST -> Color.Transparent
    }
    Pressable(
        onClick = onClick,
        modifier = modifier
            .heightIn(min = if (size == MaglevButtonSize.LARGE) 52.dp else MaglevTouch.min)
            .clip(shape)
            .background(background)
            .border(1.dp, border, shape)
            .padding(horizontal = MaglevSpacing.xl, vertical = MaglevSpacing.xs),
    ) {
        MaglevText(
            label,
            type.bodyStrong,
            MaglevTypeSize.lg,
            foreground,
            Modifier.align(Alignment.Center),
            textAlign = TextAlign.Center,
        )
    }
}

/**
 * Holds the current page and lets a horizontal drag move to the next or previous one. The page
 * follows the finger, a fling or a drag past 30% commits, anything less springs back, and a page
 * with nothing beyond it only gives a little. The bar's arrows do the same, so nothing is
 * swipe-only. With the system's animations off the page does not follow and the switch is instant.
 */
@Composable
private fun TipsDeck(index: Int, last: Int, onMove: (Int) -> Unit, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val reduceMotion = remember(context) {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }
    var deckWidth by remember { mutableIntStateOf(0) }
    var dragOffset by remember { mutableFloatStateOf(0f) }
    val settle = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    val canPrev = index > 0
    val canNext = index < last
    Box(
        Modifier
            .fillMaxSize()
            .onSizeChanged { deckWidth = it.width }
            .offset { IntOffset((dragOffset + settle.value).roundToInt(), 0) }
            .pointerInput(index, last, deckWidth, reduceMotion) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    val tracker = VelocityTracker()
                    tracker.addPosition(down.uptimeMillis, down.position)
                    var dx = 0f
                    // Wait for horizontal slop: a vertical scroll in the card wins the gesture, as the
                    // RN pan's failOffsetY did. A tap never reaches here.
                    val slop = awaitHorizontalTouchSlopOrCancellation(down.id) { change, overSlop ->
                        change.consume()
                        tracker.addPosition(change.uptimeMillis, change.position)
                        dx = overSlop
                    }
                    if (slop == null) return@awaitEachGesture
                    horizontalDrag(slop.id) { change ->
                        tracker.addPosition(change.uptimeMillis, change.position)
                        dx += change.positionChange().x
                        change.consume()
                        if (!reduceMotion) {
                            val blocked = (dx > 0f && !canPrev) || (dx < 0f && !canNext)
                            dragOffset = if (blocked) dx * 0.25f else dx
                        }
                    }
                    val velocity = tracker.calculateVelocity().x
                    val direction = swipeDirection(dx, velocity, deckWidth.toFloat(), canPrev, canNext)
                    val start = dragOffset
                    dragOffset = 0f
                    scope.launch {
                        settle.snapTo(start)
                        if (direction == 0) {
                            settle.animateTo(0f, tween(if (reduceMotion) 0 else 220))
                        } else {
                            if (!reduceMotion) {
                                settle.animateTo(if (direction == 1) -deckWidth.toFloat() else deckWidth.toFloat(), tween(150))
                            }
                            onMove(direction)
                            settle.snapTo(0f)
                        }
                    }
                }
            },
    ) {
        content()
    }
}
