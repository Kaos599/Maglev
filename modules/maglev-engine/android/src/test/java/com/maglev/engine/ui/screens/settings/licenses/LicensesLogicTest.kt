package com.maglev.engine.ui.screens.settings.licenses

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The pure decisions of Settings › Licenses: the same rows, order and hints as
 * app/settings/licenses.tsx, over the generated constants/licenses.generated.ts data.
 */
class LicensesLogicTest {
    @Test
    fun `the page opens with the licence text link`() {
        val intro = licenseSections(emptyList()).first()
        assertNull(intro.heading)
        assertEquals(LicensesCopy.intro, intro.intro)
        assertEquals(1, intro.rows.size)
        val row = intro.rows.single()
        assertEquals("Read the license", row.title)
        assertEquals("file", row.icon)
        assertEquals("Opens the license text on GitHub", row.hint)
        assertEquals("https://github.com/Kaos599/Maglev/blob/main/LICENSE", row.url)
    }

    @Test
    fun `every generated row is in the built with card once, in order`() {
        val section = licenseSections(LICENSE_ROWS).last()
        assertEquals("Built with", section.heading)
        assertNull(section.intro)
        assertEquals(LICENSE_ROWS.size, section.rows.size)
        assertEquals(LICENSE_ROWS.map { it.name }, section.rows.map { it.title })
        assertEquals(LICENSE_ROWS.map { it.license }, section.rows.map { it.value })
        assertEquals(LICENSE_ROWS.size, section.rows.map { it.title }.toSet().size)
    }

    @Test
    fun `a row with a URL opens its page and says the hint`() {
        val row = LicenseRow("tokio", "1.54.1", "MIT", "https://crates.io/crates/tokio")
        assertEquals("https://crates.io/crates/tokio", licenseUrl(row.url))
        assertEquals("Opens the project page", licenseHint(row.url))
        assertEquals(LicenseItem("tokio", "MIT", "https://crates.io/crates/tokio", "Opens the project page"), licenseItem(row))
    }

    @Test
    fun `a row with no URL stays plain`() {
        for (url in listOf("", "   ")) {
            assertNull(licenseUrl(url))
            assertNull(licenseHint(url))
            val item = licenseItem(LicenseRow("name", "1.0", "MIT", url))
            assertNull(item.url)
            assertNull(item.hint)
        }
    }

    @Test
    fun `the generated rows are complete`() {
        assertTrue(LICENSE_ROWS.isNotEmpty())
        for (row in LICENSE_ROWS) {
            assertTrue(row.name, row.name.isNotBlank())
            assertTrue(row.license, row.license.isNotBlank())
            // Today every dependency has a page; a blank one would be drawn as plain text.
            assertTrue(row.name, row.url.startsWith("https://"))
        }
    }
}
