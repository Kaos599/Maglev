package com.maglev.engine.browser.passwords

import com.maglev.engine.browser.passwords.file.ExportLogin
import com.maglev.engine.browser.passwords.file.FileDelete
import com.maglev.engine.browser.passwords.file.FileExport
import com.maglev.engine.browser.passwords.file.FileLogin
import com.maglev.engine.browser.passwords.file.FileProblem
import com.maglev.engine.browser.passwords.file.PasswordFile
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What the unlock guards, what a page may cause, and that no reply carries a password that wasn't asked for. */
class PasswordDeskTest {
    private class Files : PasswordFiles {
        var file: PasswordFile = PasswordFile.Refused(FileProblem.BOOKMARKS)
        var written: List<ExportLogin> = emptyList()
        var deleted: String? = null
        var leftBehind: Boolean? = null
        override fun read(uri: String) = file
        override fun delete(uri: String) = FileDelete.DELETED.also { deleted = uri }
        override fun export(folderUri: String, logins: List<ExportLogin>): FileExport {
            leftBehind?.let { return FileExport.Failed(it) }
            written = logins
            return FileExport.Done("maglev-passwords.csv")
        }
    }

    private class Settings : PasswordSettings {
        override var asking = true
        override var lineShown = false
    }

    private val crypto = FakeCrypto()
    private var clock = 0L
    private var charge = InCharge.MAGLEV
    private val vault = PasswordVault(FakeFile(), crypto, { clock })
    private val settings = Settings()
    private val files = Files()
    private var asks = 0
    private val whys = mutableListOf<UnlockFor>()
    /** What happens while the prompt is open. The default is a yes. */
    private var during: () -> Unit = { crypto.fresh = true }
    private val heard = mutableListOf<Map<String, Any?>?>()
    private val desk = PasswordDesk(
        vault = vault,
        files = files,
        unlock = Unlock { why -> asks++; whys += why; during() },
        settings = settings,
        inCharge = { charge },
        hasScreenLock = { crypto.screenLock },
        clock = { clock },
        scope = CoroutineScope(Dispatchers.Unconfined),
        io = Dispatchers.Unconfined,
        offerChanged = { heard += it },
    )

    private val shop = "https://shop.example"
    private val filled = mutableListOf<String>()
    private fun spot(origin: String = shop, document: String = "d1", privateTab: Boolean = false) =
        Spot(1, document, "b1", origin, privateTab) { name, password -> filled += "$name:${password.text()}"; true }

    private fun saved(password: String = "one", name: String = "anna", origin: String = shop, realm: String? = null) =
        vault.put(vault.expect(Account(origin, realm, name), Secret(password), PasswordVault.BY_PAGE)).id

    private fun send(
        password: String = "one", name: String = "anna", page: String? = "$shop/login", isNew: Boolean = false,
        privateTab: Boolean = false, certError: Boolean = false, typed: Boolean = true, filled: Boolean = false, tab: Int = 1,
    ) = desk.formSent(SentForm(tab, page, privateTab, certError, typed, filled, isNew, name, Secret(password)))

    private fun signedIn(password: String = "one", name: String = "anna") {
        send(password, name)
        desk.formAccepted(1)
    }

    private fun offerId() = desk.offer()!!["offerId"] as String
    private fun code(block: suspend () -> Unit): PwCode? = codeOf { runBlocking { block() } }
    private fun run(block: suspend () -> Unit): Unit = runBlocking { block() }

    // What asks

    @Test fun showingCopyingChangingDeletingAndExportingAskEveryTimeAlsoRightAfterAFill() = run {
        val id = saved()
        val ben = saved("old", "ben")
        saved("new", "ben")
        desk.fill(desk.fills.show(spot()), id, false)
        assertEquals(1, asks)
        val steps = listOf<suspend () -> Unit>(
            { assertEquals("one", desk.show(id)["password"]) },
            { desk.copy(id) { assertEquals("one", it.text()) } },
            { assertEquals("one", desk.editBegin(id)["password"]) },
            { desk.restorePrevious(ben) },
            { desk.export("folder") },
            { desk.delete(ben) },
            { desk.clear() },
        )
        for ((n, step) in steps.withIndex()) {
            step()
            assertEquals("step $n", n + 2, asks)
        }
        assertEquals(
            listOf(
                UnlockFor.FILL, UnlockFor.SHOW, UnlockFor.COPY, UnlockFor.EDIT, UnlockFor.RESTORE, UnlockFor.EXPORT, UnlockFor.DELETE,
                UnlockFor.DELETE_ALL,
            ),
            whys,
        )
    }

    @Test fun everyPromptSaysWhatItIsFor() {
        val texts = UnlockFor.entries.map { it.text }
        assertEquals(texts.size, texts.toSet().size)
        for (text in texts) assertTrue(text, text.startsWith("Maglev needs this to ") && text.endsWith("."))
    }

    @Test fun nothingIsShownWhenThePersonSaysNo() {
        val id = saved()
        during = { fail(PwCode.UNLOCK_CANCELLED) }
        assertEquals(PwCode.UNLOCK_CANCELLED, code { desk.show(id) })
        assertEquals(PwCode.UNLOCK_CANCELLED, code { desk.delete(id) })
        assertEquals(PwCode.UNLOCK_CANCELLED, code { desk.fill(desk.fills.show(spot()), id, false) })
        assertTrue(filled.isEmpty())
        assertEquals(1, vault.list().size)
    }

    @Test fun aPhoneUnlockedAMomentAgoIsNoProof() = run {
        val id = saved()
        crypto.fresh = true
        desk.fill(desk.fills.show(spot()), id, false)
        assertEquals(1, asks)
    }

    @Test fun oneUnlockFillsForFiveMinutesOrUntilMaglevCloses() = run {
        val id = saved()
        val fill: suspend () -> Unit = { desk.fill(desk.fills.show(spot()), id, false) }
        fill()
        fill()
        assertEquals(1, asks)
        clock += UnlockSession.LENGTH_MS
        fill()
        assertEquals(2, asks)
        desk.closed()
        fill()
        assertEquals(3, asks)
        assertEquals(4, filled.size)
    }

    @Test fun anUnlockTheKeyDoesNotTakeSaysSo() {
        val id = saved()
        during = {}
        assertEquals(PwCode.USE_PIN, code { desk.show(id) })
    }

    @Test fun withNoScreenLockOnlyDeletingGoesOn() = run {
        val id = saved()
        saved("x", "ben")
        crypto.removeScreenLock()
        assertEquals(PwCode.KEY_LOST, code { desk.show(id) })
        assertEquals(PwCode.NO_SCREEN_LOCK, code { desk.add("a.example", "x", Secret("y")) })
        desk.delete(id)
        assertEquals("PW_NO_SCREEN_LOCK", desk.status(true)["whyNot"])
        assertEquals(1, desk.clear()["removed"])
        assertEquals(0, asks)
    }

    // Filling in

    @Test fun aPageThatChangedDuringTheUnlockGetsNothing() {
        val id = saved()
        during = { crypto.fresh = true; desk.pageChanged(1) }
        assertEquals(PwCode.PAGE_CHANGED, code { desk.fill(desk.fills.show(spot()), id, false) })
        assertTrue(filled.isEmpty())
    }

    @Test fun anotherAddressNeedsAYesThatNamesBoth() = run {
        val id = saved()
        val fill = desk.fills.show(spot("https://login.example"))
        try {
            desk.fill(fill, id, false)
        } catch (e: PasswordException) {
            assertEquals(mapOf("savedFor" to shop, "fillOn" to "https://login.example"), e.details)
        }
        assertEquals(0, asks)
        assertTrue(filled.isEmpty())
        desk.fill(fill, id, true)
        assertEquals(listOf("anna:one"), filled)
    }

    @Test fun anotherAddressAsksEveryTimeAndStartsNoFiveMinutes() = run {
        val id = saved()
        val elsewhere: suspend () -> Unit = { desk.fill(desk.fills.show(spot("https://login.example", document = "d2")), id, true) }
        elsewhere()
        assertEquals("it opens nothing for the fills after it", 1, asks)
        desk.fill(desk.fills.show(spot()), id, false)
        assertEquals(2, asks)
        desk.fill(desk.fills.show(spot()), id, true)
        assertEquals("its own address, whatever the caller says", 2, asks)
        elsewhere()
        elsewhere()
        assertEquals(4, asks)
        assertEquals(listOf(UnlockFor.FILL_ELSEWHERE, UnlockFor.FILL, UnlockFor.FILL_ELSEWHERE, UnlockFor.FILL_ELSEWHERE), whys)
        during = { fail(PwCode.UNLOCK_CANCELLED) }
        val before = filled.size
        assertEquals(PwCode.UNLOCK_CANCELLED, code { elsewhere() })
        assertEquals(before, filled.size)
    }

    @Test fun theNamesAboveTheKeyboardHoldNoPassword() = run {
        assertNull(desk.boxShown(spot()))
        saved("secret-word", realm = "Media")
        saved("secret-word")
        val shown = desk.boxShown(spot("https://www.shop.example"))!!
        assertFalse(shown.toString().contains("secret-word"))
        assertEquals(listOf(null, "Media"), (shown["names"] as List<*>).map { (it as Map<*, *>)["realm"] })
    }

    // Asking to save

    @Test fun onlyWhatAPersonTypedOnASecurePageIsAskedAbout() {
        send(page = "http://shop.example"); desk.formAccepted(1)
        send(privateTab = true); desk.formAccepted(1)
        send(certError = true); desk.formAccepted(1)
        send(typed = false); desk.formAccepted(1)
        vault.neverAdd(shop)
        signedIn()
        vault.neverRemove(shop)
        settings.asking = false
        signedIn()
        settings.asking = true
        charge = InCharge.PHONE
        signedIn()
        assertNull(desk.offer())
        assertTrue(heard.isEmpty())
        charge = InCharge.MAGLEV
        signedIn("secret-word")
        assertEquals("save", desk.offer()!!["kind"])
        assertFalse(heard.toString().contains("secret-word"))
    }

    @Test fun aSavedPasswordIsNotAskedAboutAgain() {
        val id = saved()
        signedIn()
        assertNull(desk.offer())
        assertTrue(vault.entry(id).worked)
    }

    /** Taking it for saved would leave it with a key that may open nothing any more. */
    @Test fun aSignInOnAPageSavesTheSamePasswordAgainWhenItsKeyMayOpenNothing() = run {
        val id = saved()
        val reasons = listOf<(String) -> Unit>({ crypto.fromOldAndroid += it }, { crypto.states[it] = KeyState.UNKNOWN })
        for (reason in reasons) {
            val key = crypto.states.keys.single()
            reason(key)
            signedIn()
            assertNull(desk.offer())
            assertFalse(key in crypto.states)
            assertEquals("one", desk.show(id)["password"])
            assertTrue(vault.entry(id).worked)
            assertFalse(vault.entry(id).hasPrevious)
        }
    }

    @Test fun savingANewSignInAsksNothingAndChangingOneAsks() = run {
        signedIn()
        assertEquals("saved", desk.offerAnswer(offerId(), "save", null, null)["result"])
        assertEquals(0, asks)
        signedIn("two")
        val id = offerId()
        assertEquals("update", desk.offer()!!["kind"])
        during = { fail(PwCode.UNLOCK_CANCELLED) }
        assertEquals(PwCode.UNLOCK_CANCELLED, code { desk.offerAnswer(id, "save", null, null) })
        assertNotNull("a no at the prompt leaves the question", desk.offer())
        during = { crypto.fresh = true }
        assertEquals("updated", desk.offerAnswer(id, "save", null, null)["result"])
        assertNull(desk.offer())
        assertTrue(vault.list().single().hasPrevious)
    }

    @Test fun showInTheBarAsksOnceMaglevWasLeftOrTwoMinutesWentBy() = run {
        signedIn("typed")
        val id = offerId()
        assertEquals("typed", desk.offerShow(id)["password"])
        assertEquals(0, asks)
        desk.front(false)
        clock += 3_600_000
        desk.front(true)
        during = { fail(PwCode.UNLOCK_CANCELLED) }
        assertEquals(PwCode.UNLOCK_CANCELLED, code { desk.offerShow(id) })
        assertNotNull("a no at the prompt leaves the question", desk.offer())
        during = {}
        repeat(2) { assertEquals("typed", desk.offerShow(id)["password"]) }
        assertEquals("every time", 3, asks)
        assertEquals(setOf(UnlockFor.SHOW_TYPED), whys.toSet())
        during = { vault.clear(); desk.setCharge { charge = InCharge.PHONE } }
        assertEquals(PwCode.OFFER_GONE, code { desk.offerShow(id) })
    }

    /** Within the five minutes a fill asks nothing, so whoever holds the phone could read the saved password in the bar. */
    @Test fun showInTheBarAsksForAPasswordMaglevFilledIn() = run {
        val id = saved()
        desk.fill(desk.fills.show(spot()), id, false)
        val sent = listOf<() -> Unit>(
            { signedIn(name = "x") },
            { signedIn("onex") },
            { send("onex", isNew = true) },
            // A later page of the tab, and another tab of the site.
            { desk.pageChanged(1); send("onex", page = "https://login.example/"); desk.formAccepted(1) },
            { desk.tabClosed(1); send("onex", tab = 2, page = "https://www.shop.example/"); desk.formAccepted(2) },
        )
        for ((n, form) in sent.withIndex()) {
            form()
            whys.clear()
            during = { fail(PwCode.UNLOCK_CANCELLED) }
            assertEquals("form $n", PwCode.UNLOCK_CANCELLED, code { desk.offerShow(offerId()) })
            assertNotNull("a no at the prompt leaves the question", desk.offer())
            during = {}
            repeat(2) { desk.offerShow(offerId()) }
            assertEquals("form $n, every time", List(3) { UnlockFor.SHOW }, whys)
            desk.offerAnswer(offerId(), "notNow", null, null)
        }
        asks = 0
        send("own", tab = 3, page = "https://news.example/")
        desk.formAccepted(3)
        assertEquals("own", desk.offerShow(offerId())["password"])
        assertEquals("typed in a tab and on a site with no fill", 0, asks)
    }

    @Test fun aFillThatThePageGotOnlyInPartCountsToo() = run {
        val id = saved()
        val broken = Spot(1, "d1", "b1", shop) { _, _ -> false }
        assertEquals(PwCode.PAGE_CHANGED, code { desk.fill(desk.fills.show(broken), id, false) })
        signedIn("onex")
        asks = 0
        desk.offerShow(offerId())
        assertEquals(1, asks)
    }

    @Test fun showInTheBarAsksWhenThePageHadTextNobodyTyped() = run {
        send("two", filled = true)
        desk.formAccepted(1)
        desk.offerShow(offerId())
        assertEquals(listOf(UnlockFor.SHOW), whys)
    }

    @Test fun aFormWithNoNameAsksWhichAccount() = run {
        val anna = saved()
        saved("x", "ben")
        send("two", "", isNew = true)
        val offer = desk.offer()!!
        assertEquals("new", offer["kind"])
        assertEquals(2, (offer["accounts"] as List<*>).size)
        val id = offerId()
        assertEquals(PwCode.PICK_ACCOUNT, code { desk.offerAnswer(id, "save", null, null) })
        assertEquals(anna, desk.offerAnswer(id, "save", null, anna)["id"])
        assertEquals(2, vault.list().size)
    }

    @Test fun theNameFromThePageBeforeIsUsed() {
        desk.formNamed(1, "$shop/name", false, "anna")
        signedIn(name = "")
        assertEquals("anna", desk.offer()!!["username"])
    }

    @Test fun neverIsAskedNoMoreAndCanBeTakenBack() = run {
        signedIn()
        desk.offerAnswer(offerId(), "never", null, null)
        signedIn()
        assertNull(desk.offer())
        desk.neverRemove(shop)
        signedIn()
        assertNotNull(desk.offer())
    }

    @Test fun aClearDuringTheUnlockSavesNothing() {
        saved()
        signedIn("two")
        val id = offerId()
        during = { crypto.fresh = true; vault.clear() }
        assertEquals(PwCode.OFFER_GONE, code { desk.offerAnswer(id, "save", null, null) })
        assertTrue(vault.list().isEmpty())
    }

    @Test fun anotherChoiceOfWhoIsInChargeEndsEverythingOpen() = run {
        signedIn()
        val fill = desk.fills.show(spot())
        val box = desk.expectSignIn(shop, "Media", "anna", Secret("one"))
        desk.setCharge { charge = InCharge.PHONE }
        assertNull(desk.offer())
        assertNull(desk.fills.spot(fill))
        assertEquals("PW_OFFER_GONE", desk.signInAnswered(box, true)["saveCode"])
        assertTrue(vault.list().isEmpty())
    }

    /** The pages that are open stay Maglev's, so a question about a new password is not given up. */
    @Test fun aTapThatConfirmsMaglevLeavesWhatIsOpen() = run {
        signedIn()
        val fill = desk.fills.show(spot())
        val box = desk.expectSignIn(shop, "Media", "anna", Secret("one"))
        desk.setCharge { charge = InCharge.MAGLEV }
        assertNotNull(desk.offer())
        assertNotNull(desk.fills.spot(fill))
        assertEquals("saved", desk.signInAnswered(box, true)["saved"])
    }

    // Small sign-in boxes

    @Test fun aTypedAnswerIsSavedOnlyAfterTheSiteLetThePersonIn() = run {
        val wrong = desk.expectSignIn(shop, "Media", "anna", Secret("bad"))
        assertEquals(mapOf("accepted" to false, "saved" to null), desk.signInAnswered(wrong, false))
        assertTrue(vault.list().isEmpty())
        val right = desk.expectSignIn(shop, "Media", "anna", Secret("good"))
        assertEquals("saved", desk.signInAnswered(right, true)["saved"])
        assertEquals("Media", vault.list().single().realm)
        assertEquals(0, asks)
    }

    @Test fun changingASavedAnswerAsksBeforeAnythingIsSent() = run {
        val id = saved(realm = "Media")
        during = { fail(PwCode.UNLOCK_CANCELLED) }
        assertEquals(PwCode.UNLOCK_CANCELLED, code { desk.expectSignIn(shop, "Media", "anna", Secret("two")) })
        during = {}
        assertEquals("updated", desk.signInAnswered(desk.expectSignIn(shop, "Media", "anna", Secret("two")), true)["saved"])
        assertFalse("the site said yes, so the old one is done", vault.entry(id).hasPrevious)
    }

    @Test fun signingInWorksWhenSavingCannot() = run {
        crypto.screenLock = false
        val reply = desk.signInAnswered(desk.expectSignIn(shop, null, "anna", Secret("one")), true)
        assertEquals(true, reply["accepted"])
        assertNull(reply["saved"])
        assertEquals("PW_NO_SCREEN_LOCK", reply["saveCode"])
    }

    @Test fun aSavedSignInGoesOnlyToItsOwnSite() = run {
        val id = saved(realm = "Media")
        assertEquals(PwCode.OTHER_ADDRESS, code { desk.openForSignIn(id, "https://other.example/file", "Media") })
        assertEquals(PwCode.NOT_SECURE, code { desk.openForSignIn(id, "http://shop.example/file", "Media") })
        assertEquals(0, asks)
        assertEquals("one", desk.openForSignIn(id, "$shop/file", "Media").password.text())
    }

    @Test fun aDownloadIsOfferedOnlyTheVeryAddressAndArea() = run {
        assertFalse(desk.hasForDownloads())
        val id = saved(realm = "Media")
        saved(name = "ben", realm = "Admin")
        saved(name = "cleo")
        assertTrue(desk.hasForDownloads())
        assertEquals(listOf(mapOf("id" to id, "username" to "anna")), desk.namesForDownload("$shop/file", "Media"))
        assertTrue(desk.namesForDownload("https://www.shop.example/file", "Media").isEmpty())
        assertTrue(desk.namesForDownload("http://shop.example/file", "Media").isEmpty())
        charge = InCharge.PHONE
        assertTrue(desk.namesForDownload("$shop/file", "Media").isEmpty())
        assertFalse(desk.hasForDownloads())
        charge = InCharge.MAGLEV
        crypto.removeScreenLock()
        assertTrue(desk.namesForDownload("$shop/file", "Media").isEmpty())
        assertFalse(desk.hasForDownloads())
    }

    @Test fun aDownloadOpensOnlyTheVeryAddressAndArea() = run {
        val id = saved(realm = "Media")
        assertEquals(PwCode.OTHER_ADDRESS, code { desk.openForDownload(id, "https://www.shop.example/file", "Media") })
        assertEquals(PwCode.OTHER_ADDRESS, code { desk.openForDownload(id, "$shop/file", "Admin") })
        assertEquals(PwCode.OTHER_ADDRESS, code { desk.openForDownload(id, "$shop/file", "") })
        assertEquals(PwCode.NOT_SECURE, code { desk.openForDownload(id, "http://shop.example/file", "Media") })
        assertEquals(0, asks)
        assertEquals("one", desk.openForDownload(id, "$shop/file", "Media").password.text())
        assertEquals(listOf(UnlockFor.SIGN_IN_DOWNLOAD), whys)
    }

    @Test fun aYesFromAnotherAreaDropsNoPreviousPassword() = run {
        val id = saved(realm = "Media")
        saved("two", realm = "Media")
        desk.signInWorked(desk.openForSignIn(id, shop, "Admin"))
        assertTrue(vault.entry(id).hasPrevious)
        desk.signInWorked(desk.openForSignIn(id, shop, "Media"))
        assertFalse(vault.entry(id).hasPrevious)
    }

    @Test fun aPrivateTabFillsAndLeavesNoDate() = run {
        val id = saved()
        val before = vault.summary().rev
        clock = 1_000L
        desk.fill(desk.fills.show(spot(privateTab = true)), id, false)
        assertEquals(listOf("anna:one"), filled)
        assertNull(vault.entry(id).usedAt)
        assertEquals(before, vault.summary().rev)
        desk.fill(desk.fills.show(spot(document = "d2")), id, false)
        assertEquals(1_000L, vault.entry(id).usedAt)
    }

    // Files and edits

    @Test fun replacingAsksAndAddingDoesNot() = run {
        saved()
        val logins = listOf(FileLogin(1, shop, "", "anna", "two", null), FileLogin(2, shop, "", "ben", "x", null))
        files.file = PasswordFile.Read(logins, emptyList(), emptyMap(), false)
        val first = desk.importOpen("content://file")
        assertFalse(first.toString().contains("two"))
        val id = first["importId"] as String
        assertEquals(PwCode.IMPORT_GONE, code { desk.importDeleteFile(id) })
        assertEquals(1, desk.importApply(id, false)["kept"])
        assertEquals(0, asks)
        assertEquals("deleted", desk.importDeleteFile(id)["result"])
        assertEquals("content://file", files.deleted)
        assertEquals(PwCode.IMPORT_GONE, code { desk.importApply(id, true) })
        val second = desk.importOpen("content://file")["importId"] as String
        val done = desk.importApply(second, true)
        assertEquals(1, done["replaced"])
        assertEquals(1, asks)
        assertEquals(1, (desk.status(true)["undo"] as Map<*, *>)["replaced"])
        assertEquals("the page asks with the same numbers", desk.status(true)["undo"], done["undo"])
        assertEquals(1, desk.importUndo()["restored"])
        assertEquals(listOf(UnlockFor.REPLACE, UnlockFor.UNDO_IMPORT), whys)
        assertNull(desk.status(true)["undo"])
    }

    @Test fun anImportThatNoLongerFitsShowsItselfAgain() = run {
        files.file = PasswordFile.Read(listOf(FileLogin(1, shop, "", "anna", "two", null)), emptyList(), emptyMap(), false)
        val id = desk.importOpen("content://file")["importId"] as String
        saved()
        try {
            desk.importApply(id, false)
        } catch (e: PasswordException) {
            assertEquals(PwCode.IMPORT_CHANGED, e.code)
            assertEquals(1, e.details!!["differsCount"])
        }
        assertEquals(1, desk.importApply(id, false)["kept"])
    }

    @Test fun aFileThatIsNoneSaysWhatItIs() = run {
        try {
            desk.importOpen("content://file")
        } catch (e: PasswordException) {
            assertEquals("PW_FILE_NOT_PASSWORDS", e.toMap()["code"])
            assertEquals("That file has bookmarks, not passwords.", e.toMap()["message"])
        }
    }

    @Test fun anExportAsksAgainWhenOneUnlockIsTooShort() = run {
        for (n in 1..4) saved("p$n", "n$n")
        crypto.tiresAfter = 2
        assertEquals(4, desk.export("folder")["count"])
        assertEquals(2, asks)
        assertEquals(setOf("p1", "p2", "p3", "p4"), files.written.map { it.password }.toSet())
        files.leftBehind = true
        assertEquals(PwCode.EXPORT_FAILED, code { desk.export("folder") })
    }

    @Test fun anExportGoesOnWithoutAKeyThatAsksForEver() = run {
        saved("one")
        crypto.alwaysAsks += crypto.states.keys.single()
        assertEquals("nothing else to export", PwCode.USE_PIN, code { desk.export("folder") })
        crypto.fromOldAndroid += crypto.alwaysAsks
        for (n in 1..3) saved("p$n", "n$n")
        asks = 0
        val reply = desk.export("folder")
        assertEquals(listOf(3, 0, 1), listOf(reply["count"], reply["lost"], reply["unopened"]))
        assertEquals(setOf("p1", "p2", "p3"), files.written.map { it.password }.toSet())
        assertEquals("once more for the key that still asks, and no more after that", 2, asks)
    }

    @Test fun closingTheSecondUnlockOfAnExportLeavesOutWhatStillAsks() = run {
        saved("one")
        crypto.alwaysAsks += crypto.states.keys.single()
        crypto.fromOldAndroid += crypto.alwaysAsks
        for (n in 1..3) saved("p$n", "n$n")
        during = { if (asks == 2) throw UnlockClosed(); crypto.fresh = true }
        val reply = desk.export("folder")
        assertEquals(listOf(3, 0, 1), listOf(reply["count"], reply["lost"], reply["unopened"]))
        assertEquals(setOf("p1", "p2", "p3"), files.written.map { it.password }.toSet())
        assertEquals(2, asks)
        files.written = emptyList()
        during = { throw UnlockClosed() }
        assertEquals("the first one stops it", PwCode.UNLOCK_CANCELLED, code { desk.export("folder") })
        assertTrue(files.written.isEmpty())
    }

    /** Nobody chose to go on without the rest, and Maglev may not be on screen to say that something is missing. */
    @Test fun anExportEndsWhenAndroidTakesItsSecondUnlockAway() = run {
        saved("one")
        crypto.alwaysAsks += crypto.states.keys.single()
        crypto.fromOldAndroid += crypto.alwaysAsks
        for (n in 1..3) saved("p$n", "n$n")
        during = { if (asks == 2) fail(PwCode.UNLOCK_CANCELLED); crypto.fresh = true }
        assertEquals(PwCode.UNLOCK_CANCELLED, code { desk.export("folder") })
        assertTrue(files.written.isEmpty())
        assertEquals(2, asks)
    }

    /** What is left would open with one more unlock, so a file without it would be half an export. */
    @Test fun closingTheSecondUnlockEndsAnExportWhoseKeyOpenedSomethingBefore() = run {
        for (n in 1..4) saved("p$n", "n$n")
        crypto.tiresAfter = 2
        during = { if (asks == 2) throw UnlockClosed(); crypto.fresh = true }
        assertEquals(PwCode.UNLOCK_CANCELLED, code { desk.export("folder") })
        assertTrue(files.written.isEmpty())
        assertEquals(2, asks)
    }

    /** Else the only way to type it again would be to delete the entry first. */
    @Test fun editOpensWithAnEmptyBoxWhenTheKeyMayOpenNothing() = run {
        val id = saved()
        val key = crypto.states.keys.single()
        crypto.alwaysAsks += key
        assertEquals("a key that surely works", PwCode.USE_PIN, code { desk.editBegin(id) })
        crypto.fromOldAndroid += key
        val edit = desk.editBegin(id)
        assertEquals("anna", edit["username"])
        assertNull(edit["password"])
        desk.editSave(edit["ticket"] as String, "anna", Secret("one"))
        assertEquals("one", desk.show(id)["password"])
        crypto.states[crypto.states.keys.single()] = KeyState.UNKNOWN
        assertNull(desk.editBegin(id)["password"])
        during = { fail(PwCode.UNLOCK_CANCELLED) }
        assertEquals("not without the unlock", PwCode.UNLOCK_CANCELLED, code { desk.editBegin(id) })
    }

    @Test fun oneEditTicketIsOneSave() = run {
        val id = saved()
        val ticket = desk.editBegin(id)["ticket"] as String
        desk.editSave(ticket, "anna", Secret("two"))
        assertEquals(1, asks)
        assertEquals(PwCode.UNLOCK_FAILED, code { desk.editSave(ticket, "anna", Secret("three")) })
        val late = desk.editBegin(id)["ticket"] as String
        clock += UnlockSession.LENGTH_MS
        desk.editSave(late, "anna", Secret("three"))
        assertEquals("the late one asks again", 3, asks)
    }

    @Test fun theOldListMovesOnceAndNeverWinsOverTheStore() = run {
        saved("mine", realm = "Media")
        val raw = """[{"origin":"$shop","realm":"Media","username":"anna","password":"old"},
            {"origin":"$shop","realm":"Admin","username":"anna","password":"two"},
            {"origin":"http://plain.example","realm":"","username":"x","password":"y"}]"""
        assertEquals(mapOf("moved" to 1, "kept" to 1), desk.moveOld(raw))
        assertEquals(mapOf("moved" to 0, "kept" to 2), desk.moveOld(raw))
        assertEquals(mapOf("moved" to 0, "kept" to 0), desk.moveOld("[]"))
        for (damaged in listOf("not json", raw.dropLast(9), "{}")) {
            assertEquals("the caller keeps the old list", PwCode.STORE_UNREADABLE, code { desk.moveOld(damaged) })
        }
        val good = """{"origin":"https://c.example","realm":"r","username":"u","password":"p"}"""
        val before = vault.list().size
        for (unread in listOf("7", "null", "{}", """{"origin":"https://d.example"}""", """{"origin":5,"password":"p"}""", """{"origin":"https://d.example","password":5}""")) {
            assertEquals(unread, PwCode.STORE_UNREADABLE, code { desk.moveOld("[$good, $unread]") })
        }
        assertEquals("nothing is taken from a list that stays, or a deleted entry would come back", before, vault.list().size)
        crypto.screenLock = false
        val more = """[{"origin":"https://b.example","realm":"r","username":"u","password":"p"}]"""
        assertEquals(PwCode.NO_SCREEN_LOCK, code { desk.moveOld(more) })
    }

    @Test fun theListAndTheStatusHoldNoPassword() = run {
        saved("secret-word")
        assertFalse(desk.list().toString().contains("secret-word"))
        val status = desk.status(true)
        assertEquals(true, status["canSave"])
        assertEquals("PW_OLD_WEBVIEW", desk.status(false)["whyNot"])
        assertEquals(1, status["saved"])
    }
}
