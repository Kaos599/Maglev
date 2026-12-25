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
    private fun store(vararg saved: Pair<String, String>) = SavedLookup { login ->
        when (mapOf(*saved)[FileAddresses.siteKey(login.origin) + " " + login.username]) {
            null -> Saved.NOTHING
            login.password -> Saved.SAME
            else -> Saved.OTHER_PASSWORD
        }
    }

    private fun List<FileLogin>.passwords() = map { it.password }

    @Test fun newAlreadyThereAndDifferent() {
        val preview = ImportPreview.of(
            file("A,https://a.example,anna,one", "B,https://b.example,anna,two", "C,https://www.c.example,anna,three", "D,http://d.example,anna,four"),
            store("https://b.example anna" to "two", "https://c.example anna" to "old"),
        )
        assertEquals(listOf("one"), preview.fresh.passwords())
        assertEquals(listOf("two"), preview.same.passwords())
        assertEquals(listOf("three"), preview.different.passwords())
        assertEquals(listOf(LeftOutReason.HTTP), preview.leftOut.map { it.reason })

        val keep = preview.choose()
        assertEquals(listOf("one"), keep.add.passwords())
        assertEquals(emptyList<FileLogin>(), keep.replace)
        assertEquals(listOf(LeftOutReason.HTTP, LeftOutReason.MAGLEV_KEPT), keep.leftOut.map { it.reason })

        val take = preview.choose(replace = preview.different.map { it.id }.toSet())
        assertEquals(listOf("one"), take.add.passwords())
        assertEquals(listOf("three"), take.replace.passwords())
        assertEquals(listOf(LeftOutReason.HTTP), take.leftOut.map { it.reason })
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
        assertEquals(2, preview.repeated)
        assertFalse(preview.choose().keepFileFirst)
    }

    @Test fun twoPasswordsForOneAccountWaitForAPick() {
        val preview = ImportPreview.of(
            file("A,https://a.example,anna,one", "A,https://a.example,anna,two", "A,https://a.example,anna,one", "B,https://b.example,anna,x"),
            store("https://a.example anna" to "two"),
        )
        assertEquals(listOf("x"), preview.fresh.passwords())
        assertEquals(1, preview.repeated)
        val clash = preview.clashes.single()
        assertEquals(listOf("one", "two"), clash.logins.passwords())

        val none = preview.choose()
        assertEquals(listOf("x"), none.add.passwords())
        assertEquals(listOf(LeftOutReason.TWO_PASSWORDS), none.leftOut.map { it.reason })
        assertTrue(none.keepFileFirst)

        val (one, two) = clash.logins.map { it.id }
        assertEquals(listOf("one"), preview.choose(picks = setOf(one)).replace.passwords())
        val already = preview.choose(picks = setOf(two))
        assertEquals(emptyList<FileLogin>(), already.replace)
        assertEquals(listOf("x"), already.add.passwords())
        assertFalse(already.keepFileFirst)
        assertEquals(none.leftOut.size, preview.choose(picks = setOf(one, two)).leftOut.size)
    }

    @Test fun aNewClashIsAddedOncePicked() {
        val preview = ImportPreview.of(file("A,https://a.example,anna,one", "A,https://a.example,anna,two"), store())
        val pick = preview.clashes.single().logins[1].id
        assertEquals(listOf("two"), preview.choose(picks = setOf(pick)).add.passwords())
    }

    @Test fun anHttpSignInIsItsOwnAccount() {
        val preview = ImportPreview.of(
            file("A,https://a.example,anna,one", "A,https://a.example,anna,two,,Private books", "A,https://a.example,anna,three,,Films"), store())
        assertEquals(listOf(null, "Private books", "Films"), preview.fresh.map { it.httpRealm })
        assertEquals(0, preview.clashes.size)
    }

    @Test fun keepingTheFileComesFirstWhenAnythingStaysBehind() {
        assertFalse(ImportPreview.of(file("A,https://a.example,anna,one"), store()).choose().keepFileFirst)
        for (behind in listOf(
            file("A,https://a.example,anna,one", "D,http://d.example,anna,four"),
            file("A,https://a.example,anna,one,a note"),
            file("A,https://a.example,anna,one", "B,https://b.example,anna,\"cut"),
        )) assertTrue(ImportPreview.of(behind, store()).choose().keepFileFirst)
    }

    @Test fun theScreenGetsCountsAndNamesAndNoPassword() {
        val rows = (1..20).map { "S$it,https://s$it.example,anna,secret-$it" } +
            listOf("T,https://t.example,anna,secret-a", "T,https://t.example,anna,secret-b", "U,https://u.example,anna,secret-c", "V,http://v.example,anna,secret-d")
        val map = ImportPreview.of(file(*rows.toTypedArray()), store("https://u.example anna" to "old")).toMap(rows = 5)
        val counts = map["counts"] as Map<*, *>
        assertEquals(20, counts["new"])
        assertEquals(1, counts["different"])
        assertEquals(1, counts["clashes"])
        assertEquals(1, counts["leftOut"])
        assertEquals(5, (map["new"] as List<*>).size)
        assertEquals(mapOf("HTTP" to 1), map["leftOutCounts"])
        assertTrue(map.toString().contains("https://s1.example"))
        assertFalse(map.toString(), map.toString().contains("secret"))
    }
}
