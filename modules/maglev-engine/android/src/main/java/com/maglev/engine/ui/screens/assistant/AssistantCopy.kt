package com.maglev.engine.ui.screens.assistant

/**
 * Every string the Assistant screen shows, in the React Native order and wording
 * (app/(tabs)/assistant.tsx and the components under components/assistant). A sentence with a
 * value is a function; everything else is a constant. scripts/test-compose-assistant.js
 * compares this file with the RN source string by string.
 */
internal object AssistantCopy {
    const val TITLE = "ASSISTANT"

    // ---- the first-use notice (app/(tabs)/assistant.tsx) ----

    /** One point of the usage notice. */
    data class NoticePoint(val icon: String, val title: String, val body: String)

    /** Shown until accepted; Settings › Assistant can show it again. */
    val NOTICE: List<NoticePoint> =
        listOf(
            NoticePoint(
                "external",
                "What gets sent",
                "Your messages, and the torrent names, sizes and search results the Assistant looks at, go to the AI provider you choose. Your files never leave the phone.",
            ),
            NoticePoint(
                "shield",
                "Your key stays here",
                "Your API key is kept in this phone's secure storage and only sent to that provider.",
            ),
            NoticePoint(
                "warning",
                "It can be wrong",
                "Check the name, size and source on every card before you confirm.",
            ),
            NoticePoint(
                "check",
                "Nothing happens without your tap",
                "It only suggests. Adding, removing and changing anything needs you to press Confirm.",
            ),
            NoticePoint(
                "bandwidth",
                "Your provider may charge",
                "Each message uses tokens on your provider account. Maglev shows the count, not the cost.",
            ),
        )

    const val NOTICE_LEAD = "Before you start"
    const val NOTICE_LEGAL = "Only download what you have the right to."
    const val NOTICE_ACCEPT = "I understand"
    const val NOTICE_LATER = "Not now"

    // ---- the gate ----

    const val GATE_NO_KEY = "Add an API key in Settings \u2192 Assistant."
    const val GATE_DISABLED = "The Assistant is turned off. Turn it on in Settings \u2192 Assistant."
    const val GATE_NOT_ACCEPTED = "Read and accept the Assistant notice in Settings \u2192 Assistant to start."
    const val OPEN_SETTINGS = "Open settings"

    fun gateLine(gate: ChatGate): String =
        when (gate) {
            ChatGate.READY -> ""
            ChatGate.NO_KEY -> GATE_NO_KEY
            ChatGate.DISABLED -> GATE_DISABLED
            ChatGate.NOT_ACCEPTED -> GATE_NOT_ACCEPTED
        }

    // ---- the header ----

    /** The about button's label; the clear action's label. */
    const val CAPABILITIES_ACTION = "What the Assistant can do"
    const val CLEAR_CHAT = "Clear chat"
    const val CLEAR = "Clear"

    // ---- the empty chat ----

    fun privacyProvider(providerName: String) = "Your messages and the names of your downloads go to $providerName."

    const val PRIVACY_SAVED = "This chat is saved on your phone until you tap Clear."
    const val WHAT_CAN_IT_DO = "What can it do?"

    // ---- the clear confirmation sheet ----

    const val CLEAR_TITLE = "Clear this chat?"
    const val CLEAR_SUBTITLE = "Messages and cards go. Downloads stay."
    const val CANCEL = "Cancel"

    // ---- the composer ----

    const val COMPOSER_PLACEHOLDER = "Ask about a download"
    const val COMPOSER_LABEL = "Message"
    const val SEND = "Send"
    const val STOP = "Stop"

    fun modelLabel(modelText: String) = "Model: $modelText. Open Assistant settings"

    // ---- messages ----

    const val RETRY = "Retry"

    // ---- steps and the working row ----

    const val STEPS = "Steps"
    const val WORKING = "Assistant is working"

    // ---- what's inside ----

    const val WHATS_INSIDE = "What's inside"

    // ---- the capabilities sheet ----

    const val CAPABILITIES_TITLE = "What the Assistant can do"
    const val CAN_DO_LABEL = "It can"
    const val CANT_DO_LABEL = "It can't"
    const val CAPABILITIES_NOTE =
        "Free models are small. They can misread a question, stop early or pick the wrong result. Check every card before you confirm."
    const val TECHNICAL_DETAILS = "Technical details"
    const val SHOW_TECHNICAL_DETAILS = "Show technical details"
    const val HIDE_TECHNICAL_DETAILS = "Hide technical details"
    const val GOT_IT = "Got it"

    val CAN_DO: List<String> =
        listOf(
            "Find something to download and compare the copies: quality, size and how many people are sharing.",
            "Explain the words in file names, like WEB-DL or x265.",
            "Look inside a download before you add it.",
            "Check on your downloads and say why one is stuck.",
            "Get an add, pause, file choice or removal ready for you to confirm.",
            "Take you to the right screen or setting.",
        )

    val CANT_DO: List<String> =
        listOf(
            "Change anything without your tap. Every change is a card you confirm.",
            "Remember earlier chats. Leaving Maglev or tapping Clear ends the chat.",
            "Know the newest releases from memory. It searches for those.",
            "Tell you a file is safe, or what's legal where you live.",
        )

    // ---- the jargon sheet ----

    fun alsoCalled(names: List<String>) = "Also called ${names.joinToString(", ")}"

    const val ON_YOUR_PHONE = "On your phone: "
    const val CLOSE = "Close"

    // ---- a proposal card ----

    const val NEEDS_YOUR_OK = "Needs your OK"
    const val NAME_FROM_SOURCE = "Name from the source"
    const val ASSISTANT_SAYS = "Assistant says"
    const val CARD_FOOTER = "Sizes and space are checked by Maglev. The name comes from the source."
    const val DONE = "Done."
    const val DISMISSED = "Dismissed."
    const val CHECKING = "Checking\u2026"
    const val WORKING_CARD = "Working\u2026"
    const val TRY_AGAIN = "Try again"
    const val RISKY_TITLE = "Add from a risky source?"
    const val RISKY_ADD = "Add anyway"

    // ---- a result card ----

    const val CHOOSE_FILES = "Choose files"
    const val ASK_ABOUT_THIS = "Ask about this"

    fun chipLabel(label: String) = "$label, what is this?"
}
