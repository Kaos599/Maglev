package com.maglev.engine.browser.passwords.file

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.nio.charset.CharacterCodingException
import java.util.Date

/** Every site, name and password here is made up. */
class PasswordFileWriterTest {
    private fun bytes(vararg logins: ExportLogin): ByteArray =
        ByteArrayOutputStream().also { PasswordFileWriter.write(logins.toList(), it) }.toByteArray()

    private fun text(vararg logins: ExportLogin) = String(bytes(*logins), Charsets.UTF_8)

    private val awkward = listOf("blue-kettle-41", " lead and trail ", "=1+1", "'=1", "+49", "-x", "@home", "a,b;c", "say \"hi\"", "\"", "\"\"",
        "one\ntwo", "one\r\ntwo\r", "\ttab\t", "Grüße", "密码🔑", "0012", " ", "null", "back\\slash")

    @Test fun theFileIsWhatChromeWrites() {
        assertEquals("name,url,username,password,note\n" +
            "shop.example,https://shop.example/,anna@mail.example,blue-kettle-41,\n" +
            "files.example,https://files.example:8443/,,\"a,\"\"b\"\"\",\n",
            text(ExportLogin("https://shop.example", "anna@mail.example", "blue-kettle-41"), ExportLogin("https://files.example:8443", "", "a,\"b\"")))
    }

    @Test fun firefoxsColumnForHttpSignInsIsAddedOnlyWhenNeeded() {
        assertEquals("name,url,username,password,note,httpRealm\n" +
            "a.example,https://a.example/,anna,one,,\n" +
            "b.example,https://b.example/,anna,two,,\"Books, private\"\n",
            text(ExportLogin("https://a.example", "anna", "one"), ExportLogin("https://b.example", "anna", "two", "Books, private")))
    }

    @Test fun everyPasswordComesBackAsItWas() {
        val out = awkward.mapIndexed { i, password -> ExportLogin("https://s$i.example", "user " + password, password, if (i % 2 == 0) null else password) }
        val file = PasswordFileReader.read(bytes(*out.toTypedArray()), PasswordFileWriter.fileName(Date(0))) as PasswordFile.Read
        assertEquals(awkward, file.logins.map { it.password })
        assertEquals(awkward.map { "user $it" }, file.logins.map { it.username })
        assertEquals(out.map { it.origin }, file.logins.map { it.origin })
        // An area of nothing but spaces reads as none.
        assertEquals(out.map { it.httpRealm?.takeIf(String::isNotBlank) }, file.logins.map { it.httpRealm })
        assertEquals(0, file.leftOut.size)
        assertFalse(file.cut)
    }

    /**
     * Firefox stops at a quote it doesn't expect, Chrome drops the row, and Chrome counts quotes to find where a row
     * ends. All of them agree on a file where every quote is at an edge of its field or doubled.
     */
    @Test fun aStrictReaderAcceptsEveryRow() {
        val file = text(*awkward.map { ExportLogin("https://shop.example", it, it) }.toTypedArray())
        assertFalse(file.startsWith(0xFEFF.toChar()))
        val field = "(?:\"(?:[^\"]|\"\")*+\"|[^\",\r\n]*+)"
        val row = Regex("$field(?:,$field){4}\n")
        var at = 0
        var rows = 0
        while (at < file.length) {
            val match = row.find(file, at)
            assertTrue("row $rows", match != null && match.range.first == at)
            at = match!!.range.last + 1
            rows++
        }
        assertEquals(awkward.size + 1, rows)
    }

    @Test fun formulasAreCountedAndNotTouched() {
        val out = ByteArrayOutputStream()
        val done = PasswordFileWriter.write(listOf("=1", "+1", "-1", "@a", "a=", "'=1").map { ExportLogin("https://a.example", "anna", it) }, out)
        assertEquals(6, done.count)
        assertEquals(4, done.formulaLike)
        assertTrue(out.toString("UTF-8").contains("anna,=1,\n"))
    }

    @Test fun aPasswordThatIsNotTextStopsTheExport() {
        try {
            bytes(ExportLogin("https://a.example", "anna", "half " + 0xD83D.toChar() + " emoji"))
            fail("written")
        } catch (e: CharacterCodingException) {
            assertFalse(e.toString().contains("half"))
        }
    }

    @Test fun aFullDiskIsNotSwallowed() {
        val full = object : OutputStream() {
            override fun write(b: Int) { throw IOException("full") }
        }
        try {
            PasswordFileWriter.write(listOf(ExportLogin("https://a.example", "anna", "one")), full)
            fail("written")
        } catch (e: IOException) {
            assertEquals("full", e.message)
        }
    }

    @Test fun theNameEndsAsFirefoxNeedsIt() {
        assertTrue(Regex("maglev-passwords-\\d{4}-\\d{2}-\\d{2}\\.csv").matches(PasswordFileWriter.fileName(Date(0))))
    }

    @Test fun nothingPrintsAPassword() {
        assertFalse(ExportLogin("https://a.example", "anna", "blue-kettle-41").toString().contains("blue"))
    }
}
