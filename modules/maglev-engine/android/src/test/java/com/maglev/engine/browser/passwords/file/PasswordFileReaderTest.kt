package com.maglev.engine.browser.passwords.file

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Every site, name and password here is made up. */
class PasswordFileReaderTest {
    private fun read(text: String, name: String? = null) = PasswordFileReader.read(text.toByteArray(), name)

    private fun ok(file: PasswordFile): PasswordFile.Read {
        assertTrue("refused: " + (file as? PasswordFile.Refused)?.problem, file is PasswordFile.Read)
        return file as PasswordFile.Read
    }

    private fun ok(text: String) = ok(read(text))

    private fun problem(file: PasswordFile): FileProblem? = (file as? PasswordFile.Refused)?.problem

    private fun PasswordFile.Read.plain() = logins.map { listOf(it.origin, it.username, it.password) }

    private fun PasswordFile.Read.reasons() = leftOut.map { it.reason }

    // Where files come from

    @Test fun chromeEdgeBraveAndGoogle() {
        val file = ok("name,url,username,password,note\n" +
            "shop.example,https://shop.example/login,anna@mail.example,blue-kettle-41,\n" +
            "shop.example,https://shop.example/login,work@mail.example,maple-window-65,\"two\nlines\"\n" +
            "Bus tickets,android://c2lnbg==@com.example.bus/,anna,green-bicycle-77,\n")
        assertEquals(listOf(
            listOf("https://shop.example", "anna@mail.example", "blue-kettle-41"),
            listOf("https://shop.example", "work@mail.example", "maple-window-65"),
        ), file.plain())
        assertEquals(listOf(2, 3), file.logins.map { it.line })
        assertNull(file.logins[0].realm)
        assertEquals(listOf(LeftOutReason.APP), file.reasons())
        assertEquals("Bus tickets", file.leftOut.single().title)
        assertEquals(5, file.leftOut.single().line)
        assertEquals(mapOf(FileExtra.NOTE to 1), file.extras)
        assertFalse(file.cut)
    }

    @Test fun firefoxAndItsHttpSignIns() {
        val file = ok("\"url\",\"username\",\"password\",\"httpRealm\",\"formActionOrigin\",\"guid\",\"timeCreated\",\"timeLastUsed\",\"timePasswordChanged\"\r\n" +
            "\"https://forum.example\",\"anna_reads\",\"paper-lantern-08\",,\"https://forum.example\",\"{1}\",\"1\",\"2\",\"3\"\r\n" +
            "\"https://files.example:8443\",\"reader\",\"quiet-harbour-3\",\"Private books\",,\"{2}\",\"1\",\"2\",\"3\"\r\n" +
            "\"chrome://FirefoxAccounts\",\"abc\",\"{\"\"version\"\":1}\",\"Firefox Accounts credentials\",,\"{3}\",\"1\",\"2\",\"3\"")
        assertEquals(listOf(null, "Private books"), file.logins.map { it.realm })
        assertEquals(listOf("https://forum.example", "https://files.example:8443"), file.logins.map { it.origin })
        assertEquals(listOf(LeftOutReason.NOT_A_SITE), file.reasons())
    }

    @Test fun spacesAroundAnAreaDoNotCount() {
        val file = ok("url,username,password,httpRealm\nhttps://a.example,anna,one, Media \nhttps://a.example,ben,two,\"  \"\n")
        assertEquals(listOf("Media", null), file.logins.map { it.realm })
    }

    @Test fun bitwardenCsv() {
        val file = ok("folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n" +
            "Social,1,login,Forum,,,0,\"https://forum.example/,https://www.forum.example,androidapp://com.example.forum\",anna,paper-lantern-08,OTPSEED\n" +
            ",,login,Shop,,\"PIN: 1234\",,shop.example,anna,blue-kettle-41,\n" +
            ",,note,My note,secret words,,,,,,\n")
        assertEquals(listOf("https://forum.example", "https://shop.example"), file.logins.map { it.origin })
        assertEquals(listOf("Forum", "Shop"), file.logins.map { it.title })
        assertEquals(listOf(LeftOutReason.NOT_A_LOGIN), file.reasons())
        assertEquals("My note", file.leftOut.single().title)
        assertEquals(mapOf(FileExtra.CODE to 1, FileExtra.ADDRESS to 1, FileExtra.NOTE to 1), file.extras)
    }

    @Test fun onePasswordCsv() {
        val file = ok("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\n" +
            "Shop,https://shop.example,anna,blue-kettle-41,otpauth://totp/x,false,false,,\n")
        assertEquals(listOf(listOf("https://shop.example", "anna", "blue-kettle-41")), file.plain())
        assertEquals(mapOf(FileExtra.CODE to 1), file.extras)
    }

    @Test fun bitwardenJson() {
        val file = ok("{\"encrypted\":false,\"folders\":[],\"items\":[" +
            "{\"type\":1,\"name\":\"Forum\",\"notes\":null,\"login\":{\"uris\":[{\"match\":null,\"uri\":\"https://forum.example/\"}," +
            "{\"match\":null,\"uri\":\"http://forum.example\"},{\"match\":null,\"uri\":\"https://talk.example\"}]," +
            "\"username\":\"anna\",\"password\":\" two\\nlines \",\"totp\":null}}," +
            "{\"type\":1,\"name\":\"No name\",\"login\":{\"uris\":[{\"uri\":\"https://shop.example\"}],\"username\":null,\"password\":\"blue-kettle-41\"," +
            "\"totp\":\"SEED\",\"fido2Credentials\":[{\"credentialId\":\"x\"}]}}," +
            "{\"type\":1,\"name\":\"Passkey only\",\"login\":{\"uris\":[{\"uri\":\"https://key.example\"}],\"password\":null}}," +
            "{\"type\":1,\"name\":\"No address\",\"login\":{\"uris\":null,\"username\":\"a\",\"password\":\"b\"}}," +
            "{\"type\":1,\"name\":\"Pattern\",\"login\":{\"uris\":[{\"match\":4,\"uri\":\"https://shop.example\"}],\"password\":\"b\"}}," +
            "{\"type\":2,\"name\":\"Note\",\"notes\":\"words\",\"secureNote\":{\"type\":0}}," +
            "{\"type\":3,\"name\":\"Card\",\"card\":{\"number\":\"1\"}}]}")
        assertEquals(listOf(
            listOf("https://forum.example", "anna", " two\nlines "),
            listOf("https://talk.example", "anna", " two\nlines "),
            listOf("https://shop.example", "", "blue-kettle-41"),
        ), file.plain())
        assertEquals(listOf(LeftOutReason.NO_PASSWORD, LeftOutReason.NO_ADDRESS, LeftOutReason.NOT_A_SITE,
            LeftOutReason.NOT_A_LOGIN, LeftOutReason.NOT_A_LOGIN), file.reasons())
        assertEquals(listOf("Passkey only", "No address", "Pattern", "Note", "Card"), file.leftOut.map { it.title })
        assertEquals(mapOf(FileExtra.CODE to 1, FileExtra.PASSKEY to 1), file.extras)
    }

    @Test fun anyOtherCsvByColumnName() {
        val want = listOf(listOf("https://shop.example", "anna", "blue-kettle-41"))
        for (text in listOf(
            "Password;User Name;Web-Site\nblue-kettle-41;anna;https://shop.example",
            "sep=;\r\nurl;username;password\r\nhttps://shop.example;anna;blue-kettle-41",
            "\n\nurl\tusername\tpassword\nhttps://shop.example\tanna\tblue-kettle-41\n\n",
            "address,name,password\nshop.example,anna,blue-kettle-41",
            "type,name,url,email,username,password\nlogin,Shop,https://shop.example,anna,,blue-kettle-41",
            " URL , USERNAME , PASSWORD \nhttps://shop.example,anna,blue-kettle-41",
        )) {
            assertEquals(text, want, ok(text).plain())
        }
    }

    // Exactly the password, or none

    @Test fun aPasswordIsNeverChanged() {
        for (password in listOf(" lead and trail ", "=1+1", "'=1", "+49", "-x", "@home", "a,b;c", "say \"hi\"", "one\ntwo", "one\r\ntwo\r",
            "\ttab\t", "Grüße", "密码🔑", "null", "\\n", "0012", " ")) {
            val cell = "\"" + password.replace("\"", "\"\"") + "\""
            assertEquals(password, ok("url,username,password\nhttps://shop.example,anna,$cell\n").logins.single().password)
        }
        assertEquals(" x ", ok("url,username,password\nhttps://shop.example,anna, x ").logins.single().password)
    }

    @Test fun aRowThatDoesNotAddUpIsLeftOutWithoutItsText() {
        val file = ok("url,username,password\nhttps://a.example,anna,pa,ss\nhttps://b.example,anna,\"pa\"ss\nhttps://c.example,anna,good\n")
        assertEquals(listOf(listOf("https://c.example", "anna", "good")), file.plain())
        assertEquals(listOf(LeftOutReason.BROKEN_ROW, LeftOutReason.BROKEN_ROW), file.reasons())
        assertEquals(listOf(2, 3), file.leftOut.map { it.line })
        assertEquals(listOf("", ""), file.leftOut.map { it.title })
        assertEquals(listOf(null, null), file.leftOut.map { it.origin })
        // An empty column too many is only untidy.
        assertEquals("good", ok("url,username,password\nhttps://c.example,anna,good,\n").logins.single().password)
    }

    @Test fun aFileThatStopsInTheMiddleSaysSo() {
        val file = ok("url,username,password\nhttps://a.example,anna,good\nhttps://b.example,anna,\"pap")
        assertEquals(listOf("good"), file.logins.map { it.password })
        assertEquals(listOf(LeftOutReason.BROKEN_ROW), file.reasons())
        assertTrue(file.cut)
    }

    @Test fun rowsLeftOutAreCountedByReason() {
        val file = ok("name,url,username,password\n" +
            "Router,http://192.168.1.1/,admin,x\n,http://nas.example:5000/a?t=1,admin,x\n,,anna,x\nShop,https://shop.example,anna,\nOdd,ftp://a.example,anna,x\n,,,\n")
        assertEquals(listOf(LeftOutReason.HTTP, LeftOutReason.HTTP, LeftOutReason.NO_ADDRESS, LeftOutReason.NO_PASSWORD, LeftOutReason.NOT_A_SITE), file.reasons())
        assertEquals(listOf("Router", "", "", "Shop", "Odd"), file.leftOut.map { it.title })
        assertEquals(listOf("http://192.168.1.1", "http://nas.example:5000", null, "https://shop.example", null), file.leftOut.map { it.origin })
        assertEquals(0, file.logins.size)
    }

    @Test fun whatTheStoreCannotHoldIsLeftOutAndNotShortened() {
        val file = ok("url,username,password\n" +
            "https://a.example,anna," + "x".repeat(4000) + "\nhttps://b.example,anna," + "x".repeat(4001) + "\n" +
            "https://c.example," + "n".repeat(1001) + ",x\n")
        assertEquals(listOf(4000), file.logins.map { it.password.length })
        assertEquals(listOf(LeftOutReason.TOO_LONG, LeftOutReason.TOO_LONG), file.reasons())
        assertEquals(listOf("https://b.example", "https://c.example"), file.leftOut.map { it.origin })
    }

    // Letters

    @Test fun utf8AndUtf16WithAndWithoutTheirMark() {
        val text = "url,username,password\r\nhttps://shop.example,jürgen,密码🔑\r\n"
        fun bytes(vararg mark: Int) = ByteArray(mark.size) { mark[it].toByte() }
        for (file in listOf(
            text.toByteArray(),
            bytes(0xEF, 0xBB, 0xBF) + text.toByteArray(),
            bytes(0xFF, 0xFE) + text.toByteArray(Charsets.UTF_16LE),
            bytes(0xFE, 0xFF) + text.toByteArray(Charsets.UTF_16BE),
            text.toByteArray(Charsets.UTF_16LE),
            text.toByteArray(Charsets.UTF_16BE),
        )) {
            assertEquals(listOf(listOf("https://shop.example", "jürgen", "密码🔑")), ok(PasswordFileReader.read(file)).plain())
        }
    }

    @Test fun anotherEncodingIsRefusedAndNotGuessed() {
        val file = "url,username,password\nhttps://shop.example,anna,Grüße\n".toByteArray(Charsets.ISO_8859_1)
        assertEquals(FileProblem.ENCODING, problem(PasswordFileReader.read(file)))
    }

    // Files that aren't a list of passwords

    @Test fun encryptedFilesSaySo() {
        assertEquals(FileProblem.SAMSUNG_PASS, problem(read("AAAA", "Samsung Pass.SPASS")))
        assertEquals(FileProblem.ENCRYPTED, problem(read("QUJDREVGR0g+/".repeat(40) + "==\n", "export.txt")))
        assertEquals(FileProblem.ENCRYPTED, problem(read("{\"encrypted\":true,\"passwordProtected\":true,\"data\":\"2.abc|def\"}")))
        assertEquals(FileProblem.ENCRYPTED, problem(read("{\"encrypted\":true,\"items\":[{\"type\":1,\"login\":{\"password\":\"2.x|y\"}}]}")))
        assertEquals(FileProblem.ENCRYPTED, problem(read("{\"nextId\":2,\"logins\":[{\"id\":1,\"encryptedPassword\":\"x\"}]}")))
        assertEquals(FileProblem.ENCRYPTED, problem(read("-----BEGIN PGP MESSAGE-----\n\nabc\n")))
        val keePass = byteArrayOf(0x03, 0xD9.toByte(), 0xA2.toByte(), 0x9A.toByte(), 0, 0)
        assertEquals(FileProblem.ENCRYPTED, problem(PasswordFileReader.read(keePass)))
    }

    @Test fun otherKindsOfFileAreNamed() {
        assertEquals(FileProblem.BOOKMARKS, problem(read("<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p></DL>")))
        assertEquals(FileProblem.BOOKMARKS, problem(read("{\"checksum\":\"x\",\"roots\":{},\"version\":1}")))
        assertEquals(FileProblem.BOOKMARKS, problem(read("{\"guid\":\"root\",\"type\":\"text/x-moz-place-container\"}")))
        val zip = byteArrayOf(0x50, 0x4B, 0x03, 0x04)
        assertEquals(FileProblem.ONE_PUX, problem(PasswordFileReader.read(zip, "me.1pux")))
        assertEquals(FileProblem.ONE_PUX, problem(PasswordFileReader.read(zip + "..export.attributes..".toByteArray(), "me")))
        assertEquals(FileProblem.ZIP, problem(PasswordFileReader.read(zip + "..data.json..".toByteArray())))
        for (text in listOf("<html><body>Hello</body></html>", "[1,2]", "{\"a\":1}", "Dear diary,\nnothing happened", "%PDF-1.7")) {
            assertEquals(text, FileProblem.NOT_PASSWORDS, problem(read(text)))
        }
        val picture = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D)
        assertEquals(FileProblem.NOT_PASSWORDS, problem(PasswordFileReader.read(picture)))
    }

    @Test fun nothingInsideMissingColumnsAndTooBig() {
        for (text in listOf("", " \n\n", "url,username,password\n", "url,username,password\n,,\n", "{\"encrypted\":false,\"items\":[]}")) {
            assertEquals(text, FileProblem.EMPTY, problem(read(text)))
        }
        assertEquals(FileProblem.NOT_PASSWORDS, problem(read("url,password\nhttps://shop.example,x")))
        assertEquals(FileProblem.NOT_PASSWORDS, problem(read("username,password\nanna,x")))
        assertEquals(FileProblem.TWO_PASSWORD_COLUMNS, problem(read("url,username,password,login_password\nhttps://shop.example,anna,x,y")))
        assertEquals(FileProblem.DAMAGED, problem(read("{\"encrypted\":false,\"items\":[{\"type\":1,")))
        assertEquals(FileProblem.TOO_BIG, problem(PasswordFileReader.read(ByteArray(PasswordFileReader.MAX_BYTES + 1) { 'a'.code.toByte() })))
        assertTrue(PasswordFileReader.read("[".repeat(1_000_000).toByteArray()) is PasswordFile.Refused)
    }

    @Test fun tenMegabytesOfSignIns() {
        val text = StringBuilder("name,url,username,password,note\n")
        var count = 0
        while (text.length < PasswordFileReader.MAX_BYTES - 200) {
            text.append("Shop,https://shop$count.example/login,anna$count@mail.example,\"blue, kettle $count\",\n")
            count++
        }
        val started = System.nanoTime()
        assertEquals(count, ok(text.toString()).logins.size)
        assertTrue((System.nanoTime() - started) / 1_000_000 < 30_000)
    }

    @Test fun nothingPrintsAPassword() {
        val file = ok("name,url,username,password\nShop,https://shop.example,anna,blue-kettle-41\nblue-kettle-41,http://a.example,anna,x\n")
        val printed = file.logins.toString() + file.leftOut.toString() + file.toString()
        for (secret in listOf("blue-kettle-41", "anna")) assertFalse(printed, printed.contains(secret))
    }
}
