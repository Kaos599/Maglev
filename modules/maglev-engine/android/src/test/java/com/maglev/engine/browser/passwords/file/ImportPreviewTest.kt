package com.maglev.engine.browser.passwords.file

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every site, name and password here is made up. */
class ImportPreviewTest {
    private fun file(vararg rows: String): PasswordFile.Read =
        PasswordFileReader.read(("name,url,username,password,note,httpRealm\n" + rows.joinToString("\n")).toByteArray()) as PasswordFile.Read

    /** Stands in for the store: site and name to password. */
    private fun store(vararg saved: Pair<String, String>): SavedLookup {
        val passwords = mapOf(*saved)
        return SavedLookup { login ->
            when (passwords[FileAddresses.siteKey(login.origin) + " " + login.username]) {
                null -> Saved.NOTHING
                login.password -> Saved.SAME
                else -> Saved.OTHER_PASSWORD
            }
        }
    }

    private fun List<FileLogin>.passwords() = map { it.password }

    @Test fun newAlreadyThereAndDifferent() {
        val preview = ImportPreview.of(
            file("A,https://a.example,anna,one", "B,https://b.example,anna,two", "C,https://www.c.example,anna,three"),
            store("https://b.example anna" to "two", "https://c.example anna" to "old"),
        )
        assertEquals(listOf("one"), preview.fresh.passwords())
        assertEquals(listOf("two"), preview.same.passwords())
        assertEquals(listOf("three"), preview.differs.passwords())

        val keep = preview.choose(replace = false)
        assertEquals(listOf("one"), keep.add.passwords())
        assertEquals(emptyList<String>(), keep.replace.passwords())
        // The file's other password isn't in Maglev.
        assertTrue(keep.keepFileFirst)

        val take = preview.choose(replace = true)
        assertEquals(listOf("one"), take.add.passwords())
        assertEquals(listOf("three"), take.replace.passwords())
        assertFalse(take.keepFileFirst)
    }

    @Test fun severalAccountsOnOneSiteAreAllNew() {
        val preview = ImportPreview.of(file("A,https://a.example,anna,one", "A,https://www.a.example,work,two", "B,https://b.example,anna,one"), store())
        assertEquals(3, preview.fresh.size)
        assertEquals(mapOf("https://a.example" to 2), preview.severalAccounts)
    }

    @Test fun theSameRowTwiceIsImportedOnce() {
        val preview = ImportPreview.of(
            file("A,https://a.example/login,anna,one", "A again,https://a.example/other,anna,one", "A,https://www.a.example,anna,one"), store())
        assertEquals(listOf("one"), preview.fresh.passwords())
        assertEquals(emptyList<String>(), preview.fresh.single().earlier)
        assertEquals(2, preview.repeated)
        assertFalse(preview.choose(replace = false).keepFileFirst)
    }

    @Test fun severalPasswordsForOneAccountAreAllKept() {
        val rows = file("A,https://a.example,anna,one", "A,https://a.example,anna,two", "A,https://a.example,anna,one", "A,https://a.example,anna,three")
        val login = ImportPreview.of(rows, store()).fresh.single()
        assertEquals("three", login.password)
        assertEquals(listOf("one", "two"), login.earlier)
        assertEquals(1, ImportPreview.of(rows, store()).repeated)
        // Maglev has the last one already, so nothing is written and the others are only in the file.
        val there = ImportPreview.of(rows, store("https://a.example anna" to "three"))
        assertEquals(1, there.same.size)
        assertTrue(there.choose(replace = true).keepFileFirst)
    }

    @Test fun anHttpSignInIsItsOwnAccount() {
        val preview = ImportPreview.of(
            file("A,https://a.example,anna,one", "A,https://a.example,anna,two,,Private books", "A,https://a.example,anna,three,,Films"), store())
        assertEquals(listOf(null, "Private books", "Films"), preview.fresh.map { it.realm })
        assertEquals(listOf("one", "two", "three"), preview.fresh.passwords())
    }

    @Test fun keepingTheFileComesFirstWhenAnythingStaysBehind() {
        assertFalse(ImportPreview.of(file("A,https://a.example,anna,one"), store()).choose(replace = false).keepFileFirst)
        for (behind in listOf(
            file("A,https://a.example,anna,one", "D,http://d.example,anna,four"),
            file("A,https://a.example,anna,one,a note"),
            file("A,https://a.example,anna,one", "B,https://b.example,anna,\"cut"),
        )) assertTrue(ImportPreview.of(behind, store()).choose(replace = true).keepFileFirst)
    }

    @Test fun theScreenGetsCountsAndNamesAndNoPassword() {
        val rows = (1..20).map { "S$it,https://s$it.example,anna,secret-$it" } +
            (1..9).map { "V$it,http://v$it.example,anna,secret-$it" } +
            listOf("T,https://t.example,anna,secret-a", "T,https://t.example,anna,secret-b", "U,https://u.example,anna,secret-c,a note")
        val preview = ImportPreview.of(file(*rows.toTypedArray()), store("https://u.example anna" to "old"))
        val map = preview.toMap(rows = 5)
        assertEquals(21, map["new"])
        assertEquals(0, map["same"])
        assertEquals(1, map["differsCount"])
        assertEquals(listOf(mapOf("origin" to "https://u.example", "username" to "anna", "realm" to null)), map["differs"])
        assertEquals(mapOf("http" to 9), map["leftOutCounts"])
        val leftOut = map["leftOut"] as List<*>
        assertEquals(5, leftOut.size)
        assertEquals(mapOf("line" to 22, "why" to "http", "origin" to "http://v1.example", "title" to "V1"), leftOut.first())
        assertEquals(mapOf("note" to 1), map["alsoHas"])
        assertFalse(map.toString(), map.toString().contains("secret"))
    }
}
