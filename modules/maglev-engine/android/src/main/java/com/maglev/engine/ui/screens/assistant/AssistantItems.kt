@file:OptIn(ExperimentalLayoutApi::class)

package com.maglev.engine.ui.screens.assistant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.maglev.engine.ui.kit.Banner
import com.maglev.engine.ui.kit.BannerTone
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PixelIcon
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.rememberReduceMotion
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay

/**
 * One chat entry at a time: a message, the steps of a turn, result cards, a proposal card, a
 * question, or a link. Each is the port of its component under components/assistant.
 */

@Composable
internal fun ChatItemView(
    item: ChatItem,
    onTerm: (String) -> Unit,
    onOpenSettings: () -> Unit,
    onRetry: () -> Unit,
    onChooseFiles: (String) -> Unit,
    onOpenTarget: (ScreenTarget) -> Unit,
    host: AssistantHost,
) {
    when (item) {
        is ChatItem.User, is ChatItem.Assistant, is ChatItem.Note, is ChatItem.ErrorNote ->
            MessageItem(item, onTerm, onOpenSettings, onRetry)
        is ChatItem.Progress -> TraceItem(item.steps)
        is ChatItem.Results ->
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
                item.results.forEach { result ->
                    val source = host.sourceFor(result.handle)
                    ResultCard(
                        view = result,
                        canChoose = source != null,
                        onChooseFiles = { if (source != null) onChooseFiles(source) },
                        onAskAbout = { host.askAbout(result.handle) },
                        onChip = onTerm,
                    )
                }
            }
        is ChatItem.Card ->
            ProposalCard(
                view = item.view,
                state = item.state,
                onConfirm = { host.confirm(item.view.cardId) },
                onDismiss = { host.dismiss(item.view.cardId) },
            )
        is ChatItem.Question ->
            Questionnaire(
                question = item.question,
                options = item.options,
                answered = item.answered,
                onAnswer = { option -> host.answer(item.id, option) },
            )
        is ChatItem.Link ->
            Row(Modifier.fillMaxWidth()) {
                Button(
                    label = item.label,
                    onPress = { onOpenTarget(item.target) },
                    modifier = Modifier.fillMaxWidth(),
                    variant = ButtonVariant.Secondary,
                    icon = "chevron-right",
                    fullWidth = true,
                )
            }
    }
}

// ---------------------------------------------------------------- messages

/** One turn of text: the user's words in an accent bubble on the right, the assistant's on the left. */
@Composable
private fun MessageItem(
    item: ChatItem,
    onTerm: (String) -> Unit,
    onOpenSettings: () -> Unit,
    onRetry: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    when (item) {
        is ChatItem.User ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                Bubble(border = colors.accent, fill = Color.Transparent, align = Alignment.CenterEnd) {
                    SelectionContainer {
                        KitText(item.text, type.body.copy(lineHeight = 21.sp), colors.text, fontSize = MaglevTypeSize.lg)
                    }
                }
            }
        is ChatItem.Assistant ->
            // An empty streaming message is the steps' job; draw nothing until text arrives.
            if (item.text.isNotEmpty()) {
                Row(Modifier.fillMaxWidth()) {
                    Bubble(border = colors.border, fill = colors.surface, align = Alignment.CenterStart) { LightText(item.text, onTerm) }
                }
            }
        is ChatItem.Note ->
            KitText(
                item.text,
                type.body,
                colors.textMuted,
                Modifier.padding(horizontal = MaglevSpacing.xs),
                MaglevTypeSize.md,
            )
        is ChatItem.ErrorNote -> ErrorNote(item, onOpenSettings, onRetry)
        else -> Unit
    }
}

/** A bubble that hugs its words up to 92% of the width, like the RN maxWidth, on its side. */
@Composable
private fun Bubble(border: Color, fill: Color, align: Alignment, content: @Composable () -> Unit) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val max = maxWidth * 0.92f
        Box(
            Modifier
                .align(align)
                .widthIn(max = max)
                .clip(RoundedCornerShape(MaglevRadius.md))
                .background(fill, RoundedCornerShape(MaglevRadius.md))
                .border(1.dp, border, RoundedCornerShape(MaglevRadius.md))
                .padding(horizontal = MaglevSpacing.md, vertical = MaglevSpacing.sm + 2.dp),
        ) {
            content()
        }
    }
}

@Composable
private fun ErrorNote(item: ChatItem.ErrorNote, onOpenSettings: () -> Unit, onRetry: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.danger.copy(alpha = 0.1f), shape)
            .border(1.dp, colors.danger.copy(alpha = 0.4f), shape)
            .padding(MaglevSpacing.md),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.md)) {
            PixelIcon("warning", size = 20.dp, color = colors.danger)
            KitText(item.message, type.body.copy(lineHeight = 20.sp), colors.text, Modifier.weight(1f), MaglevTypeSize.base)
        }
        when (item.action) {
            ErrorAction.SETTINGS ->
                Box(Modifier.padding(top = MaglevSpacing.md)) {
                    Button(AssistantCopy.OPEN_SETTINGS, onPress = onOpenSettings, variant = ButtonVariant.Secondary)
                }
            ErrorAction.RETRY ->
                Box(Modifier.padding(top = MaglevSpacing.md)) {
                    Button(AssistantCopy.RETRY, onPress = onRetry, variant = ButtonVariant.Secondary)
                }
            null -> Unit
        }
    }
}

// ---------------------------------------------------------------- steps

/** "Steps" for one turn: a collapsed summary that opens into the steps; each step opens to its detail. */
@Composable
private fun TraceItem(steps: List<ProgressStep>) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    if (steps.isEmpty()) return
    // null until the user taps: then it opens by itself while a step runs, and their choice wins from then on.
    var choice by remember { mutableStateOf<Boolean?>(null) }
    val open = traceOpen(choice, steps)
    val running = stepsRunning(steps)
    val summary = stepsSummary(steps)
    Column(
        Modifier
            .fillMaxWidth()
            .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
            .padding(horizontal = MaglevSpacing.md),
    ) {
        Collapsible(
            open = open,
            onToggle = { choice = !open },
            accessibilityLabel = "${AssistantCopy.STEPS}. $summary",
            header = {
                KitText(AssistantCopy.STEPS, type.bodyStrong, colors.textMuted, fontSize = MaglevTypeSize.sm)
                if (running) {
                    ShimmerText(summary, type.body, colors.textMuted, Modifier.weight(1f))
                } else {
                    KitText(summary, type.body, colors.textMuted, Modifier.weight(1f), MaglevTypeSize.md)
                }
            },
        ) {
            Column(
                Modifier.padding(bottom = MaglevSpacing.sm),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
            ) {
                steps.forEach { TraceStep(it) }
            }
        }
    }
}

@Composable
private fun TraceStep(step: ProgressStep) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var open by remember { mutableStateOf(false) }
    val detail = stepDetail(step)
    val failed = step.state == StepState.FAILED
    val tint = if (failed) colors.warning else colors.textMuted
    val label = stepLabel(step)
    val row: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {
        PixelIcon(stepIcon(step), size = 16.dp, color = tint)
        if (step.state == StepState.RUNNING) {
            ShimmerText(label, type.body, tint, Modifier.weight(1f))
        } else {
            KitText(label, type.body, tint, Modifier.weight(1f), MaglevTypeSize.md)
        }
        if (step.state == StepState.DONE) PixelIcon("check", size = 16.dp, color = colors.accentText)
    }
    Column {
        if (detail.isEmpty()) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 32.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                content = row,
            )
        } else if (step.state == StepState.RUNNING) {
            // A running step shows its live line right under it, with nothing to tap open.
            Row(
                Modifier.fillMaxWidth().heightIn(min = 32.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                content = row,
            )
            DetailLine(detail)
        } else {
            Collapsible(
                open = open,
                onToggle = { open = !open },
                accessibilityLabel = label,
                header = row,
            ) {
                DetailLine(detail)
            }
        }
    }
}

@Composable
private fun DetailLine(text: String) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    KitText(
        text,
        type.body.copy(lineHeight = 18.sp),
        colors.textMuted,
        Modifier.padding(start = MaglevSpacing.xxl, bottom = MaglevSpacing.xs),
        MaglevTypeSize.md,
    )
}

// ---------------------------------------------------------------- results

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ResultCard(
    view: ResultCardView,
    canChoose: Boolean,
    onChooseFiles: () -> Unit,
    onAskAbout: () -> Unit,
    onChip: (String) -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val shape = RoundedCornerShape(MaglevRadius.md)
    val fitTint =
        when (view.fit) {
            ResultFit.FITS -> colors.accentText
            ResultFit.TIGHT -> colors.warning
            else -> colors.danger
        }
    val meta = resultMeta(view)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.surface, shape)
            .border(1.dp, colors.border, shape)
            .padding(MaglevSpacing.md),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            KitText(
                view.title,
                type.bodyStrong.copy(lineHeight = 20.sp),
                colors.text,
                Modifier.weight(1f),
                MaglevTypeSize.lg,
            )
            resultLabelText(view.label)?.let { label ->
                Box(
                    Modifier
                        .clip(RoundedCornerShape(MaglevRadius.sm))
                        .background(colors.firstBg, RoundedCornerShape(MaglevRadius.sm))
                        .border(1.dp, colors.firstBorder, RoundedCornerShape(MaglevRadius.sm))
                        .padding(horizontal = MaglevSpacing.sm, vertical = 2.dp),
                ) {
                    KitText(label, type.bodyStrong, colors.firstFg, fontSize = MaglevTypeSize.sm)
                }
            }
        }

        if (view.chips.isNotEmpty()) {
            FlowRow(verticalArrangement = Arrangement.Center) {
                view.chips.forEachIndexed { index, chip ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        // A term opens its glossary sheet; the 44 dp row is the target (RN used hitSlop).
                        PressableScale(
                            onPress = { onChip(chip.key) },
                            modifier =
                                Modifier
                                    .heightIn(min = MaglevTouch.min)
                                    .padding(horizontal = MaglevSpacing.xs)
                                    .semantics { contentDescription = AssistantCopy.chipLabel(chip.label) },
                        ) {
                            KitText(
                                chip.label,
                                type.mono,
                                colors.accentText,
                                Modifier.a11yHidden(),
                                fontSize = MaglevTypeSize.md,
                            )
                        }
                        if (index < view.chips.size - 1) {
                            KitText(" \u00b7 ", type.mono, colors.textMuted, fontSize = MaglevTypeSize.md)
                        }
                    }
                }
            }
        }

        if (meta.isNotEmpty()) KitText(meta, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)

        resultFitText(view.fit)?.let { fitText ->
            Row(
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier
                        .clip(RoundedCornerShape(MaglevRadius.pill))
                        .background(fitTint.copy(alpha = 0.1f), RoundedCornerShape(MaglevRadius.pill))
                        .border(1.dp, fitTint.copy(alpha = 0.6f), RoundedCornerShape(MaglevRadius.pill))
                        .padding(horizontal = MaglevSpacing.sm, vertical = 2.dp),
                ) {
                    KitText(fitText, type.bodyStrong, fitTint, fontSize = MaglevTypeSize.sm)
                }
                if (view.fitText.isNotEmpty()) {
                    KitText(view.fitText, type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                }
            }
        }

        if (view.reasons.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                view.reasons.forEach { reason ->
                    KitText(
                        reason,
                        type.body.copy(lineHeight = 18.sp),
                        colors.textMuted,
                        fontSize = MaglevTypeSize.md,
                    )
                }
            }
        }

        val warning = view.riskyWarning
        if (warning != null) WarnRow(warning, colors.warning)

        val safety = view.safety
        if (safety != null) {
            when (safety.level) {
                SafetyLevel.RED -> Banner(title = safety.text, tone = BannerTone.Danger, modifier = Modifier.padding(top = MaglevSpacing.xs))
                SafetyLevel.AMBER -> WarnRow(safety.text, colors.warning)
                SafetyLevel.GREEN ->
                    KitText(
                        safety.text,
                        type.body.copy(lineHeight = 18.sp),
                        colors.textMuted,
                        fontSize = MaglevTypeSize.md,
                    )
            }
        }

        view.details?.let { WhatsInside(it) }

        FlowRow(
            Modifier.padding(top = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            Button(
                label = AssistantCopy.CHOOSE_FILES,
                onPress = onChooseFiles,
                variant = ButtonVariant.Secondary,
                disabled = !canChoose || view.expired || safety?.level == SafetyLevel.RED,
            )
            Button(
                label = AssistantCopy.ASK_ABOUT_THIS,
                onPress = onAskAbout,
                variant = ButtonVariant.Ghost,
                disabled = view.expired,
            )
        }
    }
}

@Composable
private fun WarnRow(text: String, tint: Color) {
    val type = MaglevTheme.type
    Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        PixelIcon("warning", size = 16.dp, color = tint)
        KitText(text, type.body.copy(lineHeight = 18.sp), tint, Modifier.weight(1f), MaglevTypeSize.md)
    }
}

// ---------------------------------------------------------------- proposal card

@Composable
private fun ProposalCard(
    view: ProposalCardView,
    state: CardState,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var riskyOpen by remember { mutableStateOf(false) }

    when (state) {
        is CardState.Done -> {
            NoteRow(icon = "check", tint = colors.success, text = state.summary ?: AssistantCopy.DONE)
            return
        }
        is CardState.Dismissed -> {
            NoteRow(text = AssistantCopy.DISMISSED)
            return
        }
        is CardState.Expired -> {
            val shape = RoundedCornerShape(MaglevRadius.md)
            Column(
                Modifier
                    .fillMaxWidth()
                    .alpha(0.7f)
                    .clip(shape)
                    .background(colors.surface, shape)
                    .border(1.dp, colors.border, shape)
                    .padding(MaglevSpacing.md),
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs),
            ) {
                KitText(view.title, type.bodyStrong, colors.textMuted, fontSize = MaglevTypeSize.base)
                KitText(state.caption ?: CARD_EXPIRED_CAPTION, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
            }
            return
        }
        else -> Unit
    }

    val working = cardWorking(state)
    val confirmLabel = cardConfirmLabel(state, view)
    val problem = cardProblem(state)
    val shape = RoundedCornerShape(MaglevRadius.md)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.surface, shape)
            .border(1.dp, if (view.danger) colors.danger.copy(alpha = 0.5f) else colors.border, shape)
            .padding(MaglevSpacing.md),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PixelIcon(
                if (view.danger) "warning" else "shield",
                size = 16.dp,
                color = if (view.danger) colors.danger else colors.accentText,
            )
            KitText(
                AssistantCopy.NEEDS_YOUR_OK,
                type.bodyStrong,
                if (view.danger) colors.danger else colors.accentText,
                fontSize = MaglevTypeSize.sm,
            )
        }
        KitText(
            view.title,
            type.bodyStrong,
            colors.text,
            Modifier.semantics { heading() },
            MaglevTypeSize.xl,
        )

        val sourceName = view.sourceName
        if (sourceName != null) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                KitText(AssistantCopy.NAME_FROM_SOURCE, type.bodyStrong, colors.textMuted, fontSize = MaglevTypeSize.sm)
                KitText(sourceName, type.mono.copy(lineHeight = 18.sp), colors.text, fontSize = MaglevTypeSize.md)
            }
        }

        if (view.facts.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
                view.facts.forEach { fact ->
                    KitText(fact, type.mono.copy(lineHeight = 18.sp), colors.text, fontSize = MaglevTypeSize.md)
                }
            }
        }

        if (view.steps.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                view.steps.forEachIndexed { index, step ->
                    Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                        Box(
                            Modifier
                                .size(20.dp)
                                .clip(RoundedCornerShape(MaglevRadius.sm))
                                .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.sm)),
                            contentAlignment = Alignment.Center,
                        ) {
                            KitText("${index + 1}", type.mono, colors.textMuted, fontSize = MaglevTypeSize.sm)
                        }
                        if (state is CardState.Executing) {
                            ShimmerText(
                                step,
                                type.body.copy(lineHeight = 20.sp),
                                colors.text,
                                Modifier.weight(1f),
                            )
                        } else {
                            KitText(
                                step,
                                type.body.copy(lineHeight = 20.sp),
                                colors.text,
                                Modifier.weight(1f),
                                MaglevTypeSize.base,
                            )
                        }
                    }
                }
            }
        }

        val reason = view.reason
        if (reason != null) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                KitText(AssistantCopy.ASSISTANT_SAYS, type.bodyStrong, colors.textMuted, fontSize = MaglevTypeSize.sm)
                KitText(
                    reason,
                    type.body.copy(lineHeight = 20.sp),
                    colors.textMuted,
                    fontSize = MaglevTypeSize.base,
                )
            }
        }

        KitText(AssistantCopy.CARD_FOOTER, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)

        if (problem != null) {
            Row(
                Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            ) {
                PixelIcon("warning", size = 16.dp, color = colors.danger)
                KitText(
                    problem,
                    type.body.copy(lineHeight = 18.sp),
                    colors.danger,
                    Modifier.weight(1f),
                    MaglevTypeSize.md,
                )
            }
        }

        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            Button(
                label = confirmLabel,
                onPress = { if (view.risky) riskyOpen = true else onConfirm() },
                variant = if (view.danger) ButtonVariant.Danger else ButtonVariant.Primary,
                disabled = working,
            )
            Button(
                label = view.dismissLabel,
                onPress = onDismiss,
                variant = ButtonVariant.Secondary,
                disabled = working,
            )
        }
    }

    // The same copy as the risky-source confirmation in the Search tab.
    Sheet(
        visible = riskyOpen,
        onClose = { riskyOpen = false },
        title = AssistantCopy.RISKY_TITLE,
        actions = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(
                    label = AssistantCopy.CANCEL,
                    onPress = { riskyOpen = false },
                    modifier = Modifier.weight(1f),
                    variant = ButtonVariant.Secondary,
                )
                Button(
                    label = AssistantCopy.RISKY_ADD,
                    onPress = {
                        riskyOpen = false
                        onConfirm()
                    },
                    // ButtonPair puts the main action on the right; TalkBack meets it first.
                    modifier = Modifier.weight(1f).semantics { traversalIndex = -1f },
                )
            }
        },
    ) {}
}

@Composable
private fun NoteRow(text: String, icon: String? = null, tint: Color = MaglevTheme.colors.textMuted) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Row(
        Modifier.padding(horizontal = MaglevSpacing.xs),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) PixelIcon(icon, size = 16.dp, color = tint)
        KitText(text, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
    }
}

// ---------------------------------------------------------------- question

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Questionnaire(
    question: String,
    options: List<String>,
    answered: String?,
    onAnswer: (String) -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val locked = answered != null
    val shape = RoundedCornerShape(MaglevRadius.md)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.surface, shape)
            .border(1.dp, colors.border, shape)
            .padding(MaglevSpacing.md),
        verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        KitText(
            question,
            type.bodyStrong.copy(lineHeight = 21.sp),
            colors.text,
            Modifier.semantics { heading(); contentDescription = questionLabel(question, answered) },
            MaglevTypeSize.lg,
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        ) {
            options.forEach { option ->
                val chosen = locked && option == answered
                val pill = RoundedCornerShape(MaglevRadius.pill)
                PressableScale(
                    onPress = { onAnswer(option) },
                    enabled = !locked,
                    modifier =
                        Modifier
                            .heightIn(min = MaglevTouch.min)
                            .alpha(if (locked && !chosen) 0.4f else 1f)
                            .clip(pill)
                            .semantics {
                                contentDescription = option
                                selected = chosen
                            },
                    selected = chosen,
                    role = Role.Button,
                ) { pressed ->
                    val fill =
                        when {
                            chosen -> colors.accent.copy(alpha = 0.15f)
                            pressed -> colors.surfaceRaised
                            else -> colors.bg
                        }
                    Box(
                        Modifier
                            .background(fill, pill)
                            .border(1.dp, if (chosen) colors.accent else colors.border, pill)
                            .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
                        contentAlignment = Alignment.Center,
                    ) {
                        KitText(
                            option,
                            type.bodyStrong,
                            if (chosen) colors.accentText else colors.text,
                            Modifier.a11yHidden(),
                            fontSize = MaglevTypeSize.md,
                        )
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- working row

/** The "Assistant is working" row: three small squares that light one at a time, then what it is doing. */
@Composable
internal fun WorkingRow(label: String) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val reduce = rememberReduceMotion()
    var lit by remember { mutableIntStateOf(0) }
    LaunchedEffect(reduce) {
        if (reduce) return@LaunchedEffect
        while (true) {
            delay(AssistantMotion.STEP.toLong())
            lit = (lit + 1) % 3
        }
    }
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = MaglevTouch.min)
            .clearAndSetSemantics {
                contentDescription = AssistantCopy.WORKING
                liveRegion = LiveRegionMode.Polite
            },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.xs)) {
            repeat(3) { index ->
                Box(
                    Modifier
                        .size(6.dp)
                        .background(colors.accent.copy(alpha = if (reduce || index == lit) 1f else 0.25f)),
                )
            }
        }
        KitText(label, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
    }
}

/** The haptic a Clear action gives, named here so the screen and the test agree. */
internal val CLEAR_HAPTIC: MaglevHaptic = MaglevHaptic.Warn
