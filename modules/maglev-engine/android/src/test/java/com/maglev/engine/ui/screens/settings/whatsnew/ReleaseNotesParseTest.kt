package com.maglev.engine.ui.screens.settings.whatsnew

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The pure What's New logic: the markdown parser (from utils/releaseNotesParse.ts) and the copy. */
class ReleaseNotesParseTest {
    @Test
    fun twoSectionsKeepTheirTitlesAndOneItemPerBullet() {
        val sections = parseReleaseNotes("## What's new\n- One\n- Two\n\n## What's fixed\n* Three\n")
        assertEquals(listOf("What's new", "What's fixed"), sections.map { it.title })
        assertEquals(listOf(2, 1), sections.map { it.items.size })
    }

    @Test
    fun inlineMarkdownIsStripped() {
        val sections = parseReleaseNotes("## What's new\n- Search your **settings**. See [the site](https://x.y) and the `thing`.")
        assertEquals(listOf("Search your settings. See the site and the thing."), sections.single().items)
    }

    @Test
    fun anImageIsRemovedAndAWrappedLineJoinsItsBullet() {
        val sections = parseReleaseNotes("## New\n- First ![shot](a.png) line\n  continued here\n- Second\n")
        assertEquals(listOf("First line continued here", "Second"), sections.single().items)
    }

    @Test
    fun bulletsBeforeAnyHeadingGoInAnUntitledSection() {
        val sections = parseReleaseNotes("- a\n- b")
        assertEquals(1, sections.size)
        assertEquals("", sections[0].title)
        assertEquals(listOf("a", "b"), sections[0].items)
    }

    @Test
    fun emptyInputGivesNoSections() {
        assertTrue(parseReleaseNotes("").isEmpty())
        assertTrue(parseReleaseNotes("\n  \n").isEmpty())
    }

    @Test
    fun headingWithoutItemsIsDropped() {
        val sections = parseReleaseNotes("## Empty\n## Filled\n- one")
        assertEquals(listOf("Filled"), sections.map { it.title })
    }

    @Test
    fun windowsLineEndingsReadTheSame() {
        assertEquals(parseReleaseNotes("## H\n- a\n- b"), parseReleaseNotes("## H\r\n- a\r\n- b\r\n"))
    }

    @Test
    fun everyBundledNoteParsesIntoNonEmptySections() {
        assertTrue(ReleaseNotesData.notes.isNotEmpty())
        for ((version, markdown) in ReleaseNotesData.notes) {
            val sections = parseReleaseNotes(markdown)
            assertTrue("$version has no sections", sections.isNotEmpty())
            assertTrue("$version has an empty section", sections.all { it.items.isNotEmpty() })
            assertTrue("$version has an empty item", sections.all { section -> section.items.all { it.isNotEmpty() } })
        }
    }

    @Test
    fun thePageTitleShowsTheVersionOrADash() {
        assertEquals("Release notes for 1.7", WhatsNewCopy.releaseNotesFor("1.7"))
        assertEquals("Release notes for —", WhatsNewCopy.releaseNotesFor(""))
        assertEquals("1.7", WhatsNewCopy.displayVersion("1.7"))
        assertEquals("—", WhatsNewCopy.displayVersion(""))
    }
}
