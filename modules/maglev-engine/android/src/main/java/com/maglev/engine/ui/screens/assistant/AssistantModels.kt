package com.maglev.engine.ui.screens.assistant

import kotlinx.coroutines.flow.StateFlow

/**
 * The data the Assistant screen draws, field for field the view models of
 * utils/assistant/runtime.ts and utils/assistant/cardMachine.ts.
 *
 * The screen renders these and calls [AssistantHost]; it never talks to the model, the
 * engine or search, and it keeps no copy of the chat. The host owns the one chat state.
 */

/** Why the composer is locked. 'ready' means Send works. */
internal enum class ChatGate {
    READY,
    DISABLED,
    NOT_ACCEPTED,
    NO_KEY,
}

/** What a busy turn is doing: waiting for the model, running a tool, or streaming text. */
internal enum class ChatPhase {
    IDLE,
    THINKING,
    TOOLS,
    WRITING,
}

internal enum class StepState {
    RUNNING,
    DONE,
    FAILED,
}

/** One line of a turn's "Steps" list. Every text is app-written. */
internal data class ProgressStep(
    /** The tool call this step belongs to. */
    val callId: String,
    /** Real facts only: "Searching 4 sources", "Looking inside r1". */
    val text: String,
    val state: StepState,
    /** The tool this step belongs to, e.g. "search_torrents"; the UI maps it to a plain label and icon. */
    val tool: String? = null,
    /** One plain line shown when the step is expanded. */
    val detail: String? = null,
)

/** The kind of a file inside a torrent, as the safety check names it. */
internal enum class FileKind(val wire: String) {
    VIDEO("video"),
    AUDIO("audio"),
    SUBTITLE("subtitle"),
    IMAGE("image"),
    ARCHIVE("archive"),
    APP("app"),
    BOOK("book"),
    TEXT("text"),
    OTHER("other"),
    ;

    companion object {
        fun fromWire(value: String?): FileKind = entries.firstOrNull { it.wire == value } ?: OTHER
    }
}

internal enum class FileFlag {
    DANGER,
    WARN,
}

/** One file row under "What's inside". */
internal data class FileRowView(
    /** File name without folders, sanitised. */
    val name: String,
    /** e.g. "1.9 GB". */
    val sizeText: String,
    val kind: FileKind,
    /** From the safety check: danger for an app or script hidden in media, warn for anything amber. */
    val flag: FileFlag? = null,
)

/** The contents of one result, app-computed from the torrent's file list. */
internal data class ResultDetailsView(
    /** All files in the torrent. */
    val fileCount: Int,
    /** Sum of all file sizes, e.g. "4.2 GB". Never the size of the .torrent file itself. */
    val totalText: String,
    /** Up to 8 rows, largest first. */
    val files: List<FileRowView>,
    /** e.g. "and 12 more files". Empty when every file is listed. */
    val moreText: String,
    /** Counts per kind, for a one-line summary such as "1 video · 3 subtitles". */
    val kinds: Map<FileKind, Int>,
)

/** A glossary term as a result card shows it: the key to explain, and its short label. */
internal data class Chip(
    val key: String,
    val label: String,
)

internal enum class ResultFit(val wire: String) {
    FITS("fits"),
    TIGHT("tight"),
    TOO_BIG("too_big"),
    UNKNOWN("unknown"),
    ;

    companion object {
        fun fromWire(value: String?): ResultFit = entries.firstOrNull { it.wire == value } ?: UNKNOWN
    }
}

/** The badge on the shortlisted three. */
internal enum class ResultLabel(val wire: String) {
    BEST_FIT("best-fit"),
    SMALLER("smaller"),
    BEST_QUALITY("best-quality"),
    ;

    companion object {
        fun fromWire(value: String?): ResultLabel? = entries.firstOrNull { it.wire == value }
    }
}

internal enum class SafetyLevel {
    RED,
    AMBER,
    GREEN,
}

internal data class SafetyView(
    val level: SafetyLevel,
    val text: String,
)

/** One shortlisted search result. Every value is app-computed. */
internal data class ResultCardView(
    /** Session handle, e.g. "r1". */
    val handle: String,
    /** Clean title and year from the parser, e.g. "The Last Harbor (2023)". */
    val title: String,
    /** Quality tokens in order, each a tappable jargon chip. */
    val chips: List<Chip>,
    /** e.g. "2.1 GB". */
    val sizeText: String,
    /** e.g. "120 sharing". Uses "sharing", never "seeders". */
    val sharingText: String,
    /** Short source names, e.g. "Knaben, YTS". */
    val sourcesText: String,
    val fit: ResultFit,
    /** e.g. "9 GB left after". Empty when unknown. */
    val fitText: String,
    /** Plain reasons from scoring, at most 3. */
    val reasons: List<String>,
    /** Badge on the shortlisted three only. */
    val label: ResultLabel? = null,
    /** Warning line when every source of the result is flagged risky. */
    val riskyWarning: String? = null,
    /** Present only after get_result_details looked inside. Red shows a danger banner. */
    val safety: SafetyView? = null,
    /** What is inside, present only after get_result_details looked inside. */
    val details: ResultDetailsView? = null,
    /** Restored from a saved chat: its handle belongs to a past session, so its actions are off. */
    val expired: Boolean = false,
)

/** A proposal awaiting the user's tap. */
internal data class ProposalCardView(
    val cardId: String,
    /** The proposal tool that made it, e.g. "propose_add". */
    val tool: String,
    /** "Add torrent?", "Pause this download?", "Remove 3 files?", "Run these 3 steps?" */
    val title: String,
    /**
     * The name as the source gave it (sanitised, but not checked by Maglev), on its own row
     * labelled "Name from the source", never inside [facts].
     */
    val sourceName: String? = null,
    /** App-computed lines only: "5 files · 3.2 GB", "Needs 3.2 GB · 9 GB left after". */
    val facts: List<String>,
    /** The model's one-sentence reason, output-filtered. Shown under "Assistant says". */
    val reason: String? = null,
    /** Verb label: "Add · 2.1 GB", "Pause", "Remove 3 files". */
    val confirmLabel: String,
    /** "Not now". */
    val dismissLabel: String,
    /** Destructive: danger tone on Confirm and the fixed removal copy in [facts]. */
    val danger: Boolean,
    /** A source is flagged risky: the UI shows "Add from a risky source?" before confirm. */
    val risky: Boolean,
    /** propose_plan only: one line per step. */
    val steps: List<String> = emptyList(),
)

/** The card machine's state, never invented: the seven kinds cardMachine.ts defines. */
internal sealed interface CardState {
    val cardId: String

    data class Proposed(override val cardId: String, val reason: String? = null) : CardState

    data class Confirming(override val cardId: String) : CardState

    data class Executing(override val cardId: String) : CardState

    data class Done(override val cardId: String, val summary: String? = null) : CardState

    data class Failed(override val cardId: String, val error: String? = null) : CardState

    data class Expired(override val cardId: String, val caption: String? = null) : CardState

    data class Dismissed(override val cardId: String) : CardState
}

/** A place the Assistant may offer to open. Resolved by the app, never a URL. */
internal sealed interface ScreenTarget {
    data class Transfers(val filter: String? = null) : ScreenTarget

    data class Transfer(val id: String) : ScreenTarget

    data class Search(val query: String? = null) : ScreenTarget

    data object AddDownload : ScreenTarget

    data class SettingsScreen(val section: String? = null) : ScreenTarget
}

internal enum class ErrorAction {
    SETTINGS,
    RETRY,
}

/** One entry in the chat list, the same union runtime.ts calls ChatItem. */
internal sealed interface ChatItem {
    val id: String

    data class User(override val id: String, val text: String) : ChatItem

    /** Output-filtered model text; [streaming] while the round-trip is still sending it. */
    data class Assistant(override val id: String, val text: String, val streaming: Boolean) : ChatItem

    data class Progress(override val id: String, val steps: List<ProgressStep>) : ChatItem

    data class Results(override val id: String, val results: List<ResultCardView>) : ChatItem

    data class Card(override val id: String, val view: ProposalCardView, val state: CardState) : ChatItem

    /** One-line app note: "Added.", "Freed 1.9 GB.", "Stopped." */
    data class Note(override val id: String, val text: String) : ChatItem

    /** Plain-English error copy; [action] is the one recovery the UI offers. */
    data class ErrorNote(override val id: String, val message: String, val action: ErrorAction? = null) : ChatItem

    /** ask_user: a question with tappable answers; [answered] is set once tapped. */
    data class Question(
        override val id: String,
        val question: String,
        val options: List<String>,
        val answered: String? = null,
    ) : ChatItem

    /** open_screen: a button that takes the user somewhere in the app. */
    data class Link(override val id: String, val label: String, val target: ScreenTarget) : ChatItem
}

/** Lifetime token counters from the provider's usage. Shown as tokens, never money. */
internal data class TokensUsed(val input: Long = 0, val output: Long = 0) {
    val total: Long get() = input + output
}

/** Everything the chat screen renders at one moment. Produced by the host's chat controller. */
internal data class AssistantChatState(
    val items: List<ChatItem> = emptyList(),
    val gate: ChatGate = ChatGate.NO_KEY,
    /** A turn is in flight: Send becomes Stop. */
    val busy: Boolean = false,
    /** What the turn is doing right now. */
    val phase: ChatPhase = ChatPhase.IDLE,
    /** e.g. "OpenRouter". */
    val providerName: String = "",
    /** The model in use as the user knows it, e.g. "Llama 3.3 70B (free)". */
    val modelName: String? = null,
    val tokensUsed: TokensUsed = TokensUsed(),
)

/**
 * The host-owned Assistant chat: the one state and the actions the screen calls.
 * The Compose screen reads [state] and never keeps its own chat.
 */
internal interface AssistantHost {
    val state: StateFlow<AssistantChatState>

    fun send(text: String)

    fun stop()

    /** Chat, cards and handles go. */
    fun clear()

    /** Call after the risky-source sheet was accepted. */
    fun confirm(cardId: String)

    fun dismiss(cardId: String)

    /** Run the last question again; adds no second user message. */
    fun retry()

    /** "Ask about this" on a result: a canned question naming the handle. */
    fun askAbout(handle: String)

    /** The magnet or .torrent URL for a result handle, if known. */
    fun sourceFor(handle: String): String?

    /** A tap on a question chip: locks the question and sends the option as the next message. */
    fun answer(itemId: String, option: String)
}
