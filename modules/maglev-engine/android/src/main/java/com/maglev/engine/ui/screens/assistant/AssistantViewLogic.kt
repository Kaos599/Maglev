package com.maglev.engine.ui.screens.assistant

import java.math.BigDecimal
import java.math.RoundingMode

/**
 * The Assistant's pure view decisions: the Kotlin port of utils/assistant/chatView.ts plus the
 * card and announcement lines from cardMachine.ts and useChatAnnouncements.ts.
 *
 * Nothing here draws or holds state. Every function is total: unknown input degrades to a
 * sensible fallback, never throws.
 */

// ---------------------------------------------------------------- steps

/** What one tool is called while it runs, when it is done, and when it failed. */
internal data class ToolMeta(
    val icon: String,
    val running: String,
    val done: String,
    val failed: String,
)

private val TOOL_META: Map<String, ToolMeta> =
    mapOf(
        "search_torrents" to ToolMeta("search", "Searching", "Searched", "Couldn't search"),
        "browse_torrents" to ToolMeta("search", "Looking at what is out", "Looked at what is out", "Couldn't list"),
        "get_result_details" to ToolMeta("folder", "Looking inside", "Looked inside", "Couldn't look inside"),
        "parse_release_name" to ToolMeta("file-doc", "Reading the name", "Read the name", "Couldn't read the name"),
        "get_free_space" to ToolMeta("storage", "Checking space", "Checked space", "Couldn't check space"),
        "list_transfers" to ToolMeta("transfers", "Checking your downloads", "Checked your downloads", "Couldn't check your downloads"),
        "get_transfer_details" to ToolMeta("transfers", "Looking at a download", "Looked at a download", "Couldn't look at a download"),
        "explain_error" to ToolMeta("warning", "Finding out what went wrong", "Found out what went wrong", "Couldn't find out what went wrong"),
    )

private val TOOL_FALLBACK = ToolMeta("check", "Working", "Done", "Couldn't finish")

private val SOURCE_COUNT = Regex("(\\d+)\\s+sources?", RegexOption.IGNORE_CASE)
private val RESULT_HANDLE = Regex("\\br\\d+\\b")

private fun toolMeta(tool: String?): ToolMeta = tool?.let { TOOL_META[it] } ?: TOOL_FALLBACK

/** The label for one step, by state. Falls back to the step's own text when the tool is unknown. */
internal fun stepLabel(step: ProgressStep): String {
    val known = step.tool?.let { TOOL_META[it] } ?: return step.text
    val base =
        when (step.state) {
            StepState.RUNNING -> known.running
            StepState.FAILED -> known.failed
            StepState.DONE -> known.done
        }
    if (step.tool == "search_torrents") {
        val n = SOURCE_COUNT.find(step.text)?.groupValues?.get(1)
        if (n != null) return "$base $n source${if (n == "1") "" else "s"}"
    }
    if (step.tool == "get_result_details") {
        val h = RESULT_HANDLE.find(step.text)?.value
        if (h != null) return "$base $h"
    }
    return base
}

/** The step's icon: a warning when it failed, else the tool's icon. */
internal fun stepIcon(step: ProgressStep): String = if (step.state == StepState.FAILED) "warning" else toolMeta(step.tool).icon

/** The expanded line: the plain detail if the app gave one, else the step's own text when it says more than the label. */
internal fun stepDetail(step: ProgressStep): String {
    val detail = step.detail
    if (!detail.isNullOrEmpty()) return detail
    return if (step.text.isNotEmpty() && step.text != stepLabel(step)) step.text else ""
}

/**
 * One line for the collapsed "Steps" header: "Searched 4 sources · Looked inside r1".
 * While a step runs it names that step instead, so the header always says what is happening.
 */
internal fun stepsSummary(steps: List<ProgressStep>): String {
    if (steps.isEmpty()) return ""
    val running = steps.filter { it.state == StepState.RUNNING }
    if (running.isNotEmpty()) return stepLabel(running.last()) + "\u2026"
    val seen = mutableSetOf<String>()
    val parts = mutableListOf<String>()
    for (step in steps) {
        if (step.state == StepState.FAILED) continue
        val label = stepLabel(step)
        if (seen.add(label)) parts.add(label)
    }
    if (parts.size > 3) {
        val more = parts.size - 3
        while (parts.size > 3) parts.removeAt(parts.size - 1)
        parts.add("$more more")
    }
    val failed = steps.count { it.state == StepState.FAILED }
    if (failed > 0) parts.add(if (failed == 1) "1 step failed" else "$failed steps failed")
    return parts.joinToString(" · ")
}

/**
 * Whether the "Steps" list is open. The user's own choice wins; with none, it opens while a
 * step runs and rests closed once the turn is over.
 */
internal fun traceOpen(userChoice: Boolean?, steps: List<ProgressStep>): Boolean = userChoice ?: stepsRunning(steps)

/** The words next to the working squares, or null when the turn already shows its own progress. */
internal fun workingLabel(phase: ChatPhase?): String? = if (phase == ChatPhase.THINKING) "Thinking\u2026" else null

/** True when any step is still running. */
internal fun stepsRunning(steps: List<ProgressStep>): Boolean = steps.any { it.state == StepState.RUNNING }

// ---------------------------------------------------------------- What's inside

private val KIND_ORDER =
    listOf(
        FileKind.VIDEO,
        FileKind.AUDIO,
        FileKind.SUBTITLE,
        FileKind.IMAGE,
        FileKind.ARCHIVE,
        FileKind.APP,
        FileKind.BOOK,
        FileKind.TEXT,
        FileKind.OTHER,
    )

private val KIND_WORDS: Map<FileKind, Pair<String, String>> =
    mapOf(
        FileKind.VIDEO to ("video" to "videos"),
        FileKind.AUDIO to ("audio file" to "audio files"),
        FileKind.SUBTITLE to ("subtitle" to "subtitles"),
        FileKind.IMAGE to ("image" to "images"),
        FileKind.ARCHIVE to ("archive" to "archives"),
        FileKind.APP to ("app" to "apps"),
        FileKind.BOOK to ("book" to "books"),
        FileKind.TEXT to ("text file" to "text files"),
        FileKind.OTHER to ("other file" to "other files"),
    )

/** "1 video · 3 subtitles · 4.2 GB". Uses the total from the file list, never the .torrent's own size. */
internal fun kindsSummary(details: ResultDetailsView): String {
    val parts = mutableListOf<String>()
    for (kind in KIND_ORDER) {
        val n = details.kinds[kind] ?: 0
        if (n > 0) {
            val words = KIND_WORDS.getValue(kind)
            parts.add("$n ${if (n == 1) words.first else words.second}")
        }
    }
    if (parts.isEmpty() && details.fileCount > 0) {
        parts.add("${details.fileCount} ${if (details.fileCount == 1) "file" else "files"}")
    }
    if (details.totalText.isNotEmpty()) parts.add(details.totalText)
    return parts.joinToString(" · ")
}

private val KIND_ICON: Map<FileKind, String> =
    mapOf(
        FileKind.VIDEO to "file-video",
        FileKind.AUDIO to "file-audio",
        FileKind.SUBTITLE to "file-doc",
        FileKind.IMAGE to "file-image",
        FileKind.ARCHIVE to "file-archive",
        FileKind.APP to "file-app",
        FileKind.BOOK to "file-doc",
        FileKind.TEXT to "file-doc",
        FileKind.OTHER to "file",
    )

internal fun kindIcon(kind: FileKind): String = KIND_ICON[kind] ?: "file"

// ---------------------------------------------------------------- light formatting

internal data class Span(
    val text: String,
    val bold: Boolean = false,
)

/** One block of assistant text: a paragraph, or a bullet or numbered list. */
internal sealed interface Block {
    data class Paragraph(val spans: List<Span>) : Block

    data class BulletList(val items: List<List<Span>>) : Block

    data class NumberList(val items: List<List<Span>>) : Block
}

private val IMAGE_LINK = Regex("!\\[([^\\]]*)\\]\\([^)]*\\)")
private val LINK = Regex("\\[([^\\]]*)\\]\\([^)]*\\)")
private val CODE_TICKS = Regex("`+")
private val UNDERSCORE_BOLD = Regex("__(.+?)__")
private val BOLD = Regex("\\*\\*([^*]+?)\\*\\*")
private val STRAY_BOLD = Regex("\\*\\*")
private val BULLET = Regex("^[-*\u2022]\\s+(.*)$")
private val NUMBERED = Regex("^\\d+[.)]\\s+(.*)$")
private val HEADING = Regex("^#{1,6}\\s+(.*)$")

/** Bold spans from **x**. Links and images collapse to their label, code ticks and stray markers are dropped. */
internal fun parseInline(raw: String): List<Span> {
    var text = IMAGE_LINK.replace(raw) { it.groupValues[1] }
    text = LINK.replace(text) { it.groupValues[1] }
    text = CODE_TICKS.replace(text, "")
    text = UNDERSCORE_BOLD.replace(text) { "**${it.groupValues[1]}**" }
    val out = mutableListOf<Span>()
    var last = 0
    for (match in BOLD.findAll(text)) {
        if (match.range.first > last) out.add(Span(text.substring(last, match.range.first)))
        out.add(Span(match.groupValues[1], bold = true))
        last = match.range.last + 1
    }
    if (last < text.length) out.add(Span(text.substring(last)))
    return out
        .map { span -> if (span.bold) span else Span(STRAY_BOLD.replace(span.text, "")) }
        .filter { it.text.isNotEmpty() }
}

/**
 * Paragraphs, "- " / "* " bullet lists, "1." numbered lists and **bold**. Headings become bold
 * lines. Nothing else is interpreted: no links, no images, no HTML. Safe on partial text while it streams.
 */
internal fun parseLight(text: String): List<Block> {
    val blocks = mutableListOf<Block>()
    var para = mutableListOf<String>()
    var listType: String? = null
    var listItems = mutableListOf<List<Span>>()

    fun flushPara() {
        if (para.isNotEmpty()) {
            blocks.add(Block.Paragraph(parseInline(para.joinToString(" "))))
            para = mutableListOf()
        }
    }

    fun flushList() {
        val type = listType ?: return
        blocks.add(if (type == "ul") Block.BulletList(listItems) else Block.NumberList(listItems))
        listType = null
        listItems = mutableListOf()
    }

    for (line in text.replace(Regex("\\r\\n?"), "\n").split("\n")) {
        val t = line.trim()
        if (t.isEmpty()) {
            flushPara()
            flushList()
            continue
        }
        val bullet = BULLET.matchEntire(t)
        val num = NUMBERED.matchEntire(t)
        val head = HEADING.matchEntire(t)
        when {
            bullet != null || num != null -> {
                flushPara()
                val type = if (bullet != null) "ul" else "ol"
                if (listType != null && listType != type) flushList()
                if (listType == null) listType = type
                listItems.add(parseInline((bullet ?: num)!!.groupValues[1]))
            }
            head != null -> {
                flushPara()
                flushList()
                blocks.add(Block.Paragraph(parseInline(head.groupValues[1]).map { it.copy(bold = true) }))
            }
            else -> {
                flushList()
                para.add(t)
            }
        }
    }
    flushPara()
    flushList()
    return blocks.filter { block ->
        when (block) {
            is Block.Paragraph -> block.spans.isNotEmpty()
            is Block.BulletList -> block.items.isNotEmpty()
            is Block.NumberList -> block.items.isNotEmpty()
        }
    }
}

// ---------------------------------------------------------------- empty state and composer

/** One-tap prompts on the empty chat. */
internal val SUGGESTIONS: List<String> =
    listOf(
        "What's new in movies this week?",
        "Popular shows right now",
        "Why is my download stuck?",
        "What does WEB-DL mean?",
        "Suggest a good book to read",
        "How do I download a game?",
    )

/** JS toFixed(1) for a non-negative double: round the exact value, ties to the larger. */
private fun fixed1(x: Double): String = BigDecimal(x).setScale(1, RoundingMode.HALF_UP).toPlainString()

/** JS toFixed(0) for a non-negative double. */
private fun fixed0(x: Double): String = BigDecimal(x).setScale(0, RoundingMode.HALF_UP).toPlainString()

/** 950 -> "950", 12400 -> "12.4k", 2300000 -> "2.3M". */
internal fun compactCount(n: Long): String {
    val v = if (n > 0) n else 0
    if (v < 1000) return v.toString()
    if (v < 1_000_000) {
        val text = if (v < 100_000) fixed1(v / 1000.0) else fixed0(v / 1000.0)
        return text.removeSuffix(".0") + "k"
    }
    return fixed1(v / 1_000_000.0).removeSuffix(".0") + "M"
}

/** "12.4k tokens used" in plain words. Zero reads "No tokens used yet". */
internal fun tokensLine(used: TokensUsed): String =
    if (used.total > 0) "${compactCount(used.total)} tokens used" else "No tokens used yet"

/** The model chip's text: the model if known, else the provider. */
internal fun modelChipText(modelName: String?, providerName: String): String =
    modelName?.trim()?.takeIf { it.isNotEmpty() } ?: providerName

// ---------------------------------------------------------------- links to screens

internal data class AppRoute(
    val pathname: String,
    val params: Map<String, String> = emptyMap(),
)

private val SETTINGS_PATH: Map<String, String> =
    mapOf(
        "storage" to "/settings/storage",
        "network" to "/settings/network",
        "assistant" to "/settings/assistant",
        "search_providers" to "/settings/search-providers",
        "schedule" to "/settings/scheduling",
        "speed" to "/settings/speed",
        "downloads" to "/settings/downloads",
        "notifications" to "/settings/notifications",
    )

/**
 * ScreenTarget to an app route. Transfers and Search take no route params, so those open the tab
 * itself. Link downloads (ids "dl_..." or "dl:...") have no route of their own and open Transfers.
 * Unknown shapes fall back to Transfers.
 */
internal fun routeForTarget(target: ScreenTarget): AppRoute =
    when (target) {
        is ScreenTarget.Transfer ->
            if (target.id.isNotEmpty() && !target.id.startsWith("dl_") && !target.id.startsWith("dl:")) {
                AppRoute("/torrent/[id]", mapOf("id" to target.id))
            } else {
                AppRoute("/")
            }
        is ScreenTarget.Search -> {
            val query = target.query?.trim().orEmpty()
            if (query.isNotEmpty()) AppRoute("/search", mapOf("q" to query)) else AppRoute("/search")
        }
        ScreenTarget.AddDownload -> AppRoute("/add-download")
        is ScreenTarget.SettingsScreen -> AppRoute(target.section?.let { SETTINGS_PATH[it] } ?: "/settings")
        is ScreenTarget.Transfers -> {
            val filter = target.filter
            if (!filter.isNullOrEmpty()) AppRoute("/", mapOf("filter" to filter)) else AppRoute("/")
        }
    }

/** Speech for a question once it is answered or shown. */
internal fun questionLabel(question: String, answered: String?): String =
    if (!answered.isNullOrEmpty()) "$question You chose $answered." else "$question Choose one answer."

// ---------------------------------------------------------------- "What the Assistant can do" sheet

/** The collapsed "Technical details" lines. [contextLabel] is optional and skipped when empty. */
internal fun capabilitiesFacts(modelName: String?, providerName: String, contextLabel: String? = null): List<String> {
    val model =
        modelName?.trim()?.takeIf { it.isNotEmpty() }
            ?: if (Regex("openrouter", RegexOption.IGNORE_CASE).containsMatchIn(providerName)) {
                "Auto (any free model)"
            } else {
                "the provider's default model"
            }
    val context = contextLabel?.trim()?.takeIf { it.isNotEmpty() }?.let { " Context $it." } ?: ""
    return listOf(
        "Model: $model on $providerName.$context",
        "Each message can use up to 6 model requests, 8 tool calls and 2 cards, only 1 of which can delete.",
        "Tools: search by title, list what is new or popular, look inside a result, list downloads, ask you a question, open a screen, propose an add, propose a change.",
        "The model only sees names, sizes, sharing counts and file lists from the search sources you turned on, and the names of your downloads. It never sees your files.",
        "Every fact on a card is worked out by Maglev, not the model, and every tool call is checked before it runs.",
        "Smaller models sometimes answer without searching, make up details in their text, or send a broken tool call. Maglev rejects broken calls; the text can still be wrong.",
        "OpenRouter's free models are rate limited (about 20 requests a minute, and 50 a day on accounts with less than \$10 of credit), and one message can use several requests.",
    )
}

/** Open the sheet on first sight: chat is ready and the user never closed it before. */
internal fun shouldAutoOpenCapabilities(gate: ChatGate, seenAt: Long?): Boolean = gate == ChatGate.READY && seenAt == null

// ---------------------------------------------------------------- cards

/** The one-line caption a settled card shows: its summary, its caption, or the fixed default. */
internal const val CARD_EXPIRED_CAPTION = "Expired. Ask again for a fresh plan."

/** The label on Confirm, by card state. */
internal fun cardConfirmLabel(state: CardState, view: ProposalCardView): String =
    when (state) {
        is CardState.Confirming -> AssistantCopy.CHECKING
        is CardState.Executing -> AssistantCopy.WORKING_CARD
        is CardState.Failed -> AssistantCopy.TRY_AGAIN
        else -> view.confirmLabel
    }

/** The problem line on a card, if any: a failed action's error, or why the last check refused it. */
internal fun cardProblem(state: CardState): String? =
    when (state) {
        is CardState.Failed -> state.error
        is CardState.Proposed -> state.reason
        else -> null
    }

/** True while a card action is in flight, so its buttons are disabled. */
internal fun cardWorking(state: CardState): Boolean = state is CardState.Confirming || state is CardState.Executing

// ---------------------------------------------------------------- announcements

/** What a screen reader should say for a card that just settled, or null for states that need no speech. */
internal fun cardAnnouncement(state: CardState): String? =
    when (state) {
        is CardState.Done -> state.summary ?: "Done."
        is CardState.Dismissed -> "Dismissed."
        is CardState.Expired -> state.caption ?: "Expired."
        is CardState.Failed -> state.error
        else -> null
    }

/** The signature a chat item is remembered by, so a change is spoken once and streamed text is not. */
internal fun itemSignature(item: ChatItem): String =
    when (item) {
        is ChatItem.Assistant -> if (item.streaming) "streaming" else "final"
        is ChatItem.ErrorNote -> "error"
        is ChatItem.Question -> if (item.answered == null) "open" else "answered"
        is ChatItem.Note -> "note"
        is ChatItem.Card ->
            when (item.state) {
                is CardState.Proposed -> "proposed"
                is CardState.Confirming -> "confirming"
                is CardState.Executing -> "executing"
                is CardState.Done -> "done"
                is CardState.Failed -> "failed"
                is CardState.Expired -> "expired"
                is CardState.Dismissed -> "dismissed"
            }
        is ChatItem.User -> "user"
        is ChatItem.Progress -> "progress"
        is ChatItem.Results -> "results"
        is ChatItem.Link -> "link"
    }

/** The line to speak for an item that changed, or null. [previous] is null on the first pass: nothing is spoken then. */
internal fun itemAnnouncement(item: ChatItem, previous: Map<String, String>?): String? {
    val before = previous ?: return null
    return when (item) {
        is ChatItem.Assistant ->
            if (!item.streaming && item.text.isNotEmpty() && before[item.id] != "final") item.text else null
        is ChatItem.ErrorNote -> if (item.id !in before) item.message else null
        is ChatItem.Question -> if (item.id !in before) item.question else null
        is ChatItem.Note -> if (item.id !in before) item.text else null
        is ChatItem.Card -> if (before[item.id] != itemSignature(item)) cardAnnouncement(item.state) else null
        else -> null
    }
}

/** The signatures after this pass and the lines to speak, joined in the RN order. */
internal data class Announcements(
    val signatures: Map<String, String>,
    val spoken: List<String>,
) {
    /** What a screen reader should say now, or null. */
    val line: String? get() = if (spoken.isEmpty()) null else spoken.joinToString(" ")
}

internal fun announcements(items: List<ChatItem>, previous: Map<String, String>?): Announcements {
    val signatures = LinkedHashMap<String, String>()
    val spoken = mutableListOf<String>()
    for (item in items) {
        signatures[item.id] = itemSignature(item)
        itemAnnouncement(item, previous)?.let { spoken.add(it) }
    }
    return Announcements(signatures, spoken)
}

// ---------------------------------------------------------------- result card helpers

/** The one meta line under a result's chips: size, sharing and sources, skipping empty parts. */
internal fun resultMeta(view: ResultCardView): String =
    listOf(view.sizeText, view.sharingText, view.sourcesText).filter { it.isNotEmpty() }.joinToString(" · ")

/** The badge word for a result label, or null. */
internal fun resultLabelText(label: ResultLabel?): String? =
    when (label) {
        ResultLabel.BEST_FIT -> "Best fit"
        ResultLabel.SMALLER -> "Smaller"
        ResultLabel.BEST_QUALITY -> "Best quality"
        null -> null
    }

/** The word in the fit pill, or null when the fit is unknown (no pill). */
internal fun resultFitText(fit: ResultFit): String? =
    when (fit) {
        ResultFit.FITS -> "Fits"
        ResultFit.TIGHT -> "Tight"
        ResultFit.TOO_BIG -> "Too big"
        ResultFit.UNKNOWN -> null
    }
