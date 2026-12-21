package com.maglev.engine.ui.screens.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Assistant's pure view decisions, against utils/assistant/chatView.ts,
 * cardMachine.ts and useChatAnnouncements.ts: the same strings for the same input.
 */
class AssistantViewLogicTest {
    private fun step(
        text: String,
        state: StepState = StepState.DONE,
        tool: String? = null,
        detail: String? = null,
        callId: String = "c1",
    ) = ProgressStep(callId, text, state, tool, detail)

    @Test
    fun `a step label names the tool and its state, with the count it heard`() {
        assertEquals("Searching 4 sources", stepLabel(step("Searching 4 sources", StepState.RUNNING, "search_torrents")))
        assertEquals("Searched 1 source", stepLabel(step("Searched 1 source", tool = "search_torrents")))
        assertEquals("Couldn't search", stepLabel(step("Knaben didn't answer", StepState.FAILED, "search_torrents")))
        assertEquals("Looked inside r1", stepLabel(step("Looking inside r1", tool = "get_result_details")))
        // An unknown tool keeps the app's own line, already plain English.
        assertEquals("Knaben didn't answer", stepLabel(step("Knaben didn't answer", StepState.FAILED, "unknown_tool")))
        assertEquals("plain words", stepLabel(step("plain words")))
    }

    @Test
    fun `a step icon is the tool's, or a warning when it failed`() {
        assertEquals("search", stepIcon(step("x", tool = "search_torrents")))
        assertEquals("warning", stepIcon(step("x", StepState.FAILED, "search_torrents")))
        assertEquals("check", stepIcon(step("x")))
    }

    @Test
    fun `a step detail prefers the app's line, then its own text when it says more`() {
        assertEquals("23 results from 4 sources", stepDetail(step("x", detail = "23 results from 4 sources")))
        assertEquals("Looking inside r1", stepDetail(step("Looking inside r1", tool = "get_result_details")))
        assertEquals("Looking inside r1", stepDetail(step("Looking inside r1", detail = "", tool = "get_result_details")))
    }

    @Test
    fun `a running step names itself in the summary`() {
        val steps = listOf(step("Searched 4 sources", tool = "search_torrents"), step("Looking inside r1", StepState.RUNNING, "get_result_details"))
        assertEquals("Looking inside r1\u2026", stepsSummary(steps))
    }

    @Test
    fun `a finished summary dedupes, keeps three, counts the rest and the failures`() {
        val steps =
            listOf(
                step("Searched 4 sources", tool = "search_torrents"),
                step("Searched 4 sources", tool = "search_torrents"),
                step("Checked space", tool = "get_free_space"),
                step("Looked inside r1", tool = "get_result_details"),
                step("Checked your downloads", tool = "list_transfers"),
                step("Knaben didn't answer", StepState.FAILED, "search_torrents"),
                step("YTS didn't answer", StepState.FAILED, "search_torrents"),
            )
        assertEquals("Searched 4 sources · Checked space · Looked inside r1 · 1 more · 2 steps failed", stepsSummary(steps))
        assertEquals("", stepsSummary(emptyList()))
    }

    @Test
    fun `the steps list opens while running unless the person chose`() {
        val running = listOf(step("x", StepState.RUNNING, "search_torrents"))
        assertTrue(traceOpen(null, running))
        assertFalse(traceOpen(false, running))
        assertTrue(traceOpen(true, listOf(step("x"))))
        assertFalse(traceOpen(null, listOf(step("x"))))
    }

    @Test
    fun `the working row only speaks for thinking`() {
        assertEquals("Thinking\u2026", workingLabel(ChatPhase.THINKING))
        assertNull(workingLabel(ChatPhase.TOOLS))
        assertNull(workingLabel(null))
    }

    @Test
    fun `what's inside counts each kind in order and adds the real total`() {
        val details =
            ResultDetailsView(
                fileCount = 5,
                totalText = "4.2 GB",
                files = emptyList(),
                moreText = "",
                kinds = mapOf(FileKind.SUBTITLE to 3, FileKind.VIDEO to 1),
            )
        assertEquals("1 video · 3 subtitles · 4.2 GB", kindsSummary(details))
        // No kinds but files: the count, singular or plural.
        assertEquals("1 file · 2 GB", kindsSummary(details.copy(kinds = emptyMap(), fileCount = 1, totalText = "2 GB")))
        assertEquals("2 files", kindsSummary(details.copy(kinds = emptyMap(), fileCount = 2, totalText = "")))
        assertEquals("", kindsSummary(details.copy(kinds = emptyMap(), fileCount = 0, totalText = "")))
        assertEquals("file-video", kindIcon(FileKind.VIDEO))
        assertEquals("file", kindIcon(FileKind.OTHER))
    }

    @Test
    fun `inline text keeps bold, drops links to their label and code ticks`() {
        assertEquals(listOf(Span("Add "), Span("WEB-DL", bold = true), Span(" now")), parseInline("Add **WEB-DL** now"))
        assertEquals(listOf(Span("the docs")), parseInline("the [docs](https://example.com)"))
        assertEquals(listOf(Span("a picture")), parseInline("![a picture](https://example.com/x.png)"))
        assertEquals(listOf(Span("under", bold = true)), parseInline("__under__"))
        assertEquals(listOf(Span("code")), parseInline("`code`"))
        assertEquals(listOf(Span("plain ")), parseInline("plain **"))
        assertEquals(emptyList<Span>(), parseInline("**"))
    }

    @Test
    fun `light formatting reads paragraphs, lists and headings, and nothing else`() {
        val blocks =
            parseLight(
                "# Title\n" +
                    "One line\n" +
                    "wrapped line\n\n" +
                    "- first\n" +
                    "- **second**\n" +
                    "1. one\n" +
                    "2. two\n" +
                    "```\n" +
                    "tail",
            )
        assertEquals(5, blocks.size)
        assertEquals(Block.Paragraph(listOf(Span("Title", bold = true))), blocks[0])
        assertEquals(Block.Paragraph(listOf(Span("One line wrapped line"))), blocks[1])
        assertEquals(Block.BulletList(listOf(listOf(Span("first")), listOf(Span("second", bold = true)))), blocks[2])
        // A numbered list after a bullet list is its own block; the fence is plain text.
        assertEquals(Block.NumberList(listOf(listOf(Span("one")), listOf(Span("two")))), blocks[3])
        assertEquals(Block.Paragraph(listOf(Span(" tail"))), blocks[4])
        assertEquals(emptyList<Block>(), parseLight(""))
    }

    @Test
    fun `a count is short and never undefined`() {
        assertEquals("0", compactCount(0))
        assertEquals("950", compactCount(950))
        assertEquals("1k", compactCount(1000))
        assertEquals("1.1k", compactCount(1050))
        assertEquals("9.9k", compactCount(9950))
        assertEquals("12.4k", compactCount(12400))
        assertEquals("99.9k", compactCount(99949))
        assertEquals("100k", compactCount(99950))
        assertEquals("123k", compactCount(123456))
        assertEquals("1000k", compactCount(999999))
        assertEquals("1M", compactCount(1000000))
        assertEquals("2.3M", compactCount(2300000))
        assertEquals("12.5M", compactCount(12500000))
        assertEquals("0", compactCount(-4))
    }

    @Test
    fun `the token line is plain words`() {
        assertEquals("No tokens used yet", tokensLine(TokensUsed()))
        assertEquals("12.4k tokens used", tokensLine(TokensUsed(input = 12000, output = 400)))
        assertEquals("Llama 3.3 70B", modelChipText(" Llama 3.3 70B ", "OpenRouter"))
        assertEquals("OpenRouter", modelChipText(null, "OpenRouter"))
        assertEquals("OpenRouter", modelChipText("  ", "OpenRouter"))
    }

    @Test
    fun `a screen target becomes the same route the RN app pushes`() {
        assertEquals(AppRoute("/torrent/[id]", mapOf("id" to "t1")), routeForTarget(ScreenTarget.Transfer("t1")))
        // A link download has no route of its own: it opens Transfers.
        assertEquals(AppRoute("/"), routeForTarget(ScreenTarget.Transfer("dl_7")))
        assertEquals(AppRoute("/"), routeForTarget(ScreenTarget.Transfer("dl:7")))
        assertEquals(AppRoute("/search", mapOf("q" to "harbor")), routeForTarget(ScreenTarget.Search(" harbor ")))
        assertEquals(AppRoute("/search"), routeForTarget(ScreenTarget.Search("  ")))
        assertEquals(AppRoute("/add-download"), routeForTarget(ScreenTarget.AddDownload))
        assertEquals(AppRoute("/settings/assistant"), routeForTarget(ScreenTarget.SettingsScreen("assistant")))
        assertEquals(AppRoute("/settings"), routeForTarget(ScreenTarget.SettingsScreen(null)))
        assertEquals(AppRoute("/settings"), routeForTarget(ScreenTarget.SettingsScreen("nope")))
        assertEquals(AppRoute("/", mapOf("filter" to "errors")), routeForTarget(ScreenTarget.Transfers("errors")))
        assertEquals(AppRoute("/"), routeForTarget(ScreenTarget.Transfers(null)))
    }

    @Test
    fun `a question's spoken label says what was chosen`() {
        assertEquals("Which one? Choose one answer.", questionLabel("Which one?", null))
        assertEquals("Which one? Choose one answer.", questionLabel("Which one?", ""))
        assertEquals("Which one? You chose A.", questionLabel("Which one?", "A"))
    }

    @Test
    fun `the technical details name the model, the provider and the context`() {
        val facts = capabilitiesFacts("Llama 3.3 70B", "OpenRouter", "200k")
        assertEquals("Model: Llama 3.3 70B on OpenRouter. Context 200k.", facts.first())
        assertEquals("Model: Auto (any free model) on OpenRouter.", capabilitiesFacts(null, "OpenRouter").first())
        assertEquals("Model: the provider's default model on Groq.", capabilitiesFacts(" ", "Groq").first())
        assertEquals(7, facts.size)
        assertTrue(facts[1].startsWith("Each message can use up to 6 model requests"))
        assertTrue(facts.last().contains("\$10 of credit"))
    }

    @Test
    fun `the capabilities sheet opens once, only when the chat is ready`() {
        assertTrue(shouldAutoOpenCapabilities(ChatGate.READY, null))
        assertFalse(shouldAutoOpenCapabilities(ChatGate.READY, 1234L))
        assertFalse(shouldAutoOpenCapabilities(ChatGate.NO_KEY, null))
    }

    @Test
    fun `a card's confirm label follows its state`() {
        val view =
            ProposalCardView(
                cardId = "c1",
                tool = "propose_add",
                title = "Add torrent?",
                facts = listOf("5 files · 3.2 GB"),
                confirmLabel = "Add · 3.2 GB",
                dismissLabel = "Not now",
                danger = false,
                risky = false,
            )
        assertEquals("Add · 3.2 GB", cardConfirmLabel(CardState.Proposed("c1"), view))
        assertEquals("Checking\u2026", cardConfirmLabel(CardState.Confirming("c1"), view))
        assertEquals("Working\u2026", cardConfirmLabel(CardState.Executing("c1"), view))
        assertEquals("Try again", cardConfirmLabel(CardState.Failed("c1", "Couldn't add it."), view))
        assertTrue(cardWorking(CardState.Executing("c1")))
        assertFalse(cardWorking(CardState.Proposed("c1")))
        assertEquals("Too big for this phone.", cardProblem(CardState.Proposed("c1", "Too big for this phone.")))
        assertEquals("Couldn't add it.", cardProblem(CardState.Failed("c1", "Couldn't add it.")))
        assertNull(cardProblem(CardState.Done("c1", "Added.")))
    }

    @Test
    fun `a settled card has one spoken line`() {
        assertEquals("Added.", cardAnnouncement(CardState.Done("c1", "Added.")))
        assertEquals("Done.", cardAnnouncement(CardState.Done("c1")))
        assertEquals("Dismissed.", cardAnnouncement(CardState.Dismissed("c1")))
        assertEquals("Expired.", cardAnnouncement(CardState.Expired("c1")))
        assertEquals("A newer card replaced this one.", cardAnnouncement(CardState.Expired("c1", "A newer card replaced this one.")))
        assertEquals("Couldn't add it.", cardAnnouncement(CardState.Failed("c1", "Couldn't add it.")))
        assertNull(cardAnnouncement(CardState.Proposed("c1")))
    }

    @Test
    fun `a chat change is announced once, and streamed text is not`() {
        val first = listOf(ChatItem.User("u1", "hi"), ChatItem.Assistant("a1", "Hel", streaming = true))
        val seed = announcements(first, previous = null)
        assertEquals(emptyList<String>(), seed.spoken)
        assertEquals(mapOf("u1" to "user", "a1" to "streaming"), seed.signatures)

        val streaming = announcements(listOf(first[0], ChatItem.Assistant("a1", "Hello", streaming = true)), seed.signatures)
        assertEquals(emptyList<String>(), streaming.spoken)

        val final = announcements(listOf(first[0], ChatItem.Assistant("a1", "Hello there.", streaming = false)), streaming.signatures)
        assertEquals(listOf("Hello there."), final.spoken)

        // A new error, note and answered question each speak once.
        val grown =
            announcements(
                listOf(
                    ChatItem.ErrorNote("e1", "Couldn't connect.", ErrorAction.RETRY),
                    ChatItem.Note("n1", "Stopped."),
                    ChatItem.Question("q1", "Which one?", listOf("A", "B"), answered = "A"),
                ),
                final.signatures,
            )
        assertEquals(listOf("Couldn't connect.", "Stopped.", "Which one?"), grown.spoken)
        assertEquals("Couldn't connect. Stopped. Which one?", grown.line)

        // The same items again say nothing.
        assertEquals(emptyList<String>(), announcements(
            listOf(
                ChatItem.ErrorNote("e1", "Couldn't connect.", ErrorAction.RETRY),
                ChatItem.Note("n1", "Stopped."),
                ChatItem.Question("q1", "Which one?", listOf("A", "B"), answered = "A"),
            ),
            grown.signatures,
        ).spoken)

        // A card that settles speaks its result, once.
        val card = ChatItem.Card("c1", proposal(), CardState.Executing("c1"))
        val withCard = announcements(listOf(card), grown.signatures)
        assertEquals(emptyList<String>(), withCard.spoken)
        val settled = announcements(listOf(ChatItem.Card("c1", proposal(), CardState.Done("c1", "Added."))), withCard.signatures)
        assertEquals(listOf("Added."), settled.spoken)
    }

    private fun proposal() =
        ProposalCardView(
            cardId = "c1",
            tool = "propose_add",
            title = "Add torrent?",
            facts = listOf("5 files · 3.2 GB"),
            confirmLabel = "Add",
            dismissLabel = "Not now",
            danger = false,
            risky = false,
        )

    @Test
    fun `a result's meta line skips empty parts`() {
        val view =
            ResultCardView(
                handle = "r1",
                title = "The Last Harbor (2023)",
                chips = emptyList(),
                sizeText = "2.1 GB",
                sharingText = "120 sharing",
                sourcesText = "Knaben, YTS",
                fit = ResultFit.FITS,
                fitText = "9 GB left after",
                reasons = emptyList(),
            )
        assertEquals("2.1 GB · 120 sharing · Knaben, YTS", resultMeta(view))
        assertEquals("2.1 GB", resultMeta(view.copy(sharingText = "", sourcesText = "")))
        assertEquals("Best fit", resultLabelText(ResultLabel.BEST_FIT))
        assertEquals("Best quality", resultLabelText(ResultLabel.BEST_QUALITY))
        assertNull(resultLabelText(null))
        assertEquals("Fits", resultFitText(ResultFit.FITS))
        assertEquals("Too big", resultFitText(ResultFit.TOO_BIG))
        assertNull(resultFitText(ResultFit.UNKNOWN))
    }
}
