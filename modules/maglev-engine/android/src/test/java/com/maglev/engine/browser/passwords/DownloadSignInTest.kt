package com.maglev.engine.browser.passwords

import com.maglev.engine.WithEnglishTexts
import com.maglev.engine.browser.passwords.file.ExportLogin
import com.maglev.engine.browser.passwords.file.FileDelete
import com.maglev.engine.browser.passwords.file.FileProblem
import com.maglev.engine.browser.passwords.file.PasswordFile
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A download that its site refuses without a sign-in: which names it is offered, and what goes where after the tap. */
class DownloadSignInTest : WithEnglishTexts() {
    private val nas = "https://nas.example:8443"

    private val crypto = FakeCrypto()
    private var charge = InCharge.MAGLEV
    private var clock = 1_000L
    private val whys = mutableListOf<UnlockFor>()
    private var during: () -> Unit = { crypto.fresh = true }
    private val vault = PasswordVault(FakeFile(), crypto, { clock })
    private val desk = PasswordDesk(
        vault = vault,
        files = object : PasswordFiles {
            override fun read(uri: String) = PasswordFile.Refused(FileProblem.BOOKMARKS)
            override fun delete(uri: String) = FileDelete.DELETED
            override fun export(folderUri: String, logins: List<ExportLogin>) = throw UnsupportedOperationException()
        },
        unlock = Unlock { whys += it; during() },
        settings = object : PasswordSettings {
            override var asking = true
            override var lineShown = true
        },
        inCharge = { charge },
        hasScreenLock = { crypto.screenLock },
        clock = { clock },
        scope = CoroutineScope(Dispatchers.Unconfined),
        io = Dispatchers.Unconfined,
    )

    /** Rust, as far as Kotlin sees it. [sent] keeps the very array it was handed, to see that it is wiped. */
    private inner class Site : DownloadSite {
        var asked: Map<String, Any?> = mapOf("ok" to true, "origin" to nas, "realm" to "Media")
        var says: Map<String, Any?> = mapOf("ok" to true, "private" to false, "taken" to true)
        val questions = mutableListOf<String>()
        val answers = mutableListOf<String>()
        var sent: ByteArray? = null
        override fun asking(id: String) = asked.also { questions += id }
        override fun linkAsking(url: String, options: Map<String, Any?>) = asked.also { questions += url }
        override fun answer(id: String, origin: String, realm: String, username: String, password: ByteArray): Map<String, Any?> {
            answers += "$id $origin $realm $username:${String(password)}"
            sent = password
            return says
        }
    }

    private val site = Site()
    private val downloads = DownloadSignIn(desk, site)

    private fun saved(password: String = "one", name: String = "anna", origin: String = nas, realm: String? = "Media") =
        vault.put(vault.expect(Account(origin, realm, name), Secret(password), PasswordVault.BY_BOX)).id

    private fun names(reply: Map<String, Any?>) = (reply["names"] as List<*>).map { (it as Map<*, *>)["username"] }
    private fun code(block: suspend () -> Unit): PwCode? = codeOf { runBlocking { block() } }

    @Test fun theNamesOfTheAddressAndAreaThatAskWithoutAnUnlockOrAPassword() = runBlocking {
        saved()
        saved(name = "ben", realm = "Admin")
        val reply = downloads.names("d1")
        assertEquals(listOf("anna"), names(reply))
        assertEquals(listOf("anna"), names(downloads.namesForLink("$nas/a.bin", emptyMap())))
        assertEquals(listOf("d1", "$nas/a.bin"), site.questions)
        assertTrue(whys.isEmpty())
        assertFalse(reply.toString().contains("one"))
    }

    @Test fun noNamesWhenNobodyCanAnswer() = runBlocking {
        saved()
        // A plain http address or another kind of sign-in: Rust names nobody, and asking again would change nothing.
        site.asked = mapOf("ok" to true)
        assertEquals(mapOf("names" to emptyList<Any>(), "answered" to true), downloads.names("d1"))
        for (code in listOf("NETWORK", "BLOCKED", "HTTP_STATUS")) {
            site.asked = mapOf("ok" to false, "code" to code, "message" to "x")
            assertEquals(mapOf("names" to emptyList<Any>(), "answered" to false), downloads.names("d1"))
            assertEquals(false, downloads.namesForLink("$nas/a.bin", emptyMap())["answered"])
        }
    }

    @Test fun theSiteIsNotAskedWhenMaglevHasNothingToOffer() = runBlocking {
        assertEquals(emptyList<String>(), names(downloads.names("d1")))
        saved()
        charge = InCharge.PHONE
        assertEquals(emptyList<String>(), names(downloads.names("d1")))
        charge = InCharge.MAGLEV
        crypto.removeScreenLock()
        assertEquals(emptyList<String>(), names(downloads.names("d1")))
        assertTrue(site.questions.isEmpty())
    }

    @Test fun afterTheUnlockItGoesOnceToTheAddressAndAreaRustNamed() = runBlocking {
        val id = saved()
        val reply = downloads.signIn("d1", id)
        assertEquals(listOf("d1 $nas Media anna:one"), site.answers)
        assertEquals(listOf(UnlockFor.SIGN_IN_DOWNLOAD), whys)
        assertTrue(site.sent!!.all { it == 0.toByte() })
        assertTrue(reply.isEmpty())
        assertTrue(vault.entry(id).worked)
    }

    @Test fun aRefusalChangesNothingSavedAndCarriesNoTextOfItsOwn() = runBlocking {
        val id = saved()
        val before = vault.entry(id)
        site.says = mapOf("ok" to false, "code" to "AUTH_REQUIRED", "message" to "nas.example said no", "http_status" to 401)
        assertEquals(mapOf("ok" to false, "code" to "AUTH_REQUIRED"), downloads.signIn("d1", id))
        assertTrue(site.sent!!.all { it == 0.toByte() })
        assertEquals(before.worked, vault.entry(id).worked)
        assertEquals(before.usedAt, vault.entry(id).usedAt)
    }

    @Test fun aBusySiteAndACheckSayWhatTheyAreAndGetNothing() = runBlocking {
        val id = saved()
        site.asked = mapOf("ok" to false, "code" to "HTTP_STATUS", "message" to "x", "http_status" to 503, "retry_after_secs" to 540)
        assertEquals(mapOf("ok" to false, "code" to "HTTP_STATUS", "retryAfterSecs" to 540), downloads.signIn("d1", id))
        site.asked = mapOf("ok" to false, "code" to "SITE_CHECK", "message" to "x", "http_status" to 403)
        assertEquals(mapOf("ok" to false, "code" to "SITE_CHECK"), downloads.signIn("d1", id))
        assertTrue(whys.isEmpty())
        assertTrue(site.answers.isEmpty())
    }

    @Test fun aDownloadFromPrivateBrowsingLeavesNoDateBehind() = runBlocking {
        val id = saved()
        val before = vault.entry(id)
        site.says = mapOf("ok" to true, "private" to true, "taken" to true)
        downloads.signIn("d1", id)
        assertEquals(1, site.answers.size)
        assertEquals(before.usedAt, vault.entry(id).usedAt)
        assertEquals(before.worked, vault.entry(id).worked)
    }

    @Test fun onlyAPasswordTheSiteTookEndsThePreviousOne() = runBlocking {
        saved("one")
        val id = saved("two")
        val before = vault.entry(id)
        assertTrue(before.hasPrevious)
        // The site stopped asking while the prompt was open: the download goes on, and nobody has tried the password.
        site.says = mapOf("ok" to true, "private" to false, "taken" to false)
        assertTrue(downloads.signIn("d1", id).isEmpty())
        assertTrue(vault.entry(id).hasPrevious)
        assertEquals(before.worked, vault.entry(id).worked)
        assertEquals(before.usedAt, vault.entry(id).usedAt)
        site.says = mapOf("ok" to true, "private" to false, "taken" to true)
        downloads.signIn("d2", id)
        assertFalse(vault.entry(id).hasPrevious)
        assertTrue(vault.entry(id).worked)
    }

    @Test fun aWrongPasswordGoesOutOncePerTapWhileTheUnlockIsStillGood() = runBlocking {
        val id = saved()
        site.says = mapOf("ok" to false, "code" to "AUTH_REQUIRED")
        downloads.signIn("d1", id)
        assertEquals(1, site.answers.size)
        downloads.signIn("d1", id)
        assertEquals(2, site.answers.size)
        assertEquals("one prompt for both", listOf(UnlockFor.SIGN_IN_DOWNLOAD), whys)
    }

    @Test fun aClosedUnlockSendsNothing() {
        val id = saved()
        during = { fail(PwCode.UNLOCK_CANCELLED) }
        assertEquals(PwCode.UNLOCK_CANCELLED, code { downloads.signIn("d1", id) })
        assertTrue(site.answers.isEmpty())
    }

    @Test fun aSiteThatNowAsksForAnotherAreaGetsNothing() {
        val id = saved()
        site.asked = mapOf("ok" to true, "origin" to nas, "realm" to "Admin")
        assertEquals(PwCode.OTHER_ADDRESS, code { downloads.signIn("d1", id) })
        assertTrue(whys.isEmpty())
        assertTrue(site.answers.isEmpty())
        assertNull(site.sent)
    }

    @Test fun aDownloadThatNoLongerWaitsSendsNothing() = runBlocking {
        val id = saved()
        site.asked = mapOf("ok" to false, "code" to "INVALID_STATE", "message" to "x")
        assertEquals("INVALID_STATE", downloads.signIn("d1", id)["code"])
        site.asked = mapOf("ok" to true)
        assertEquals("INVALID_STATE", downloads.signIn("d1", id)["code"])
        assertTrue(whys.isEmpty())
        assertTrue(site.answers.isEmpty())
    }
}
