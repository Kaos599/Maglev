package com.maglev.engine.ui.screens.settings.whatsnew

/**
 * Release notes markdown as titled sections of plain text. 1:1 port of
 * utils/releaseNotesParse.ts: the React Native What's New screen and this one must split the
 * same notes into the same sections and items.
 */

/** One "## Heading" from a release-notes file and its bullet points, as plain text. */
internal data class NotesSection(val title: String, val items: List<String>)

private val HEADING = Regex("^#{1,6}\\s+(.*)$")
private val BULLET = Regex("^[-*+]\\s+(.*)$")
private val IMAGE = Regex("!\\[[^\\]]*\\]\\([^)]*\\)")
private val LINK = Regex("\\[([^\\]]+)\\]\\([^)]*\\)")
private val MARKUP = Regex("(\\*\\*|__|`)")
private val SPACES = Regex("\\s+")

/** Strip inline markdown (images, bold, code, links) from one line. */
internal fun inlineNotes(text: String): String =
    text
        .replace(IMAGE, "")
        // A link keeps its label: the same $1 the TypeScript replacement asks for.
        .replace(LINK) { it.groupValues[1] }
        .replace(MARKUP, "")
        // Java's \s is the ASCII set; JavaScript's also covers Unicode spaces, which the
        // bundled notes do not contain.
        .replace(SPACES, " ")
        .trim()

/**
 * Splits release-notes markdown into titled sections with one item per bullet.
 * A line that is neither a heading nor a bullet continues the previous bullet (wrapped text).
 * Bullets before the first heading go into a section with an empty title.
 */
internal fun parseReleaseNotes(markdown: String): List<NotesSection> {
    val sections = mutableListOf<NotesSection>()
    var current = -1
    for (raw in markdown.replace("\r\n", "\n").replace('\r', '\n').split('\n')) {
        val line = raw.trim()
        if (line.isEmpty()) continue
        val heading = HEADING.find(line)
        if (heading != null) {
            sections += NotesSection(inlineNotes(heading.groupValues[1]), emptyList())
            current = sections.lastIndex
            continue
        }
        if (current < 0) {
            sections += NotesSection("", emptyList())
            current = sections.lastIndex
        }
        val bullet = BULLET.find(line)
        val items = sections[current].items
        if (bullet != null || items.isEmpty()) {
            sections[current] =
                sections[current].copy(items = items + inlineNotes(if (bullet != null) bullet.groupValues[1] else line))
        } else {
            sections[current] =
                sections[current].copy(items = items.dropLast(1) + inlineNotes(items.last() + " " + line))
        }
    }
    return sections.filter { it.items.isNotEmpty() }
}
