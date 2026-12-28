package com.maglev.engine.browser.passwords

import com.maglev.engine.browser.passwords.file.FileLogin
import com.maglev.engine.browser.passwords.file.PasswordFile
import com.maglev.engine.browser.passwords.file.PasswordFileReader
import com.maglev.engine.browser.passwords.file.Saved
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail as failed
import org.junit.Test

/** The rules of specs/password-store, on the real class. */
class PasswordVaultTest {
    private val crypto = FakeCrypto()
    private val file = FakeFile()
    private var clock = 1_000L
    private var vault = open()

    private val shop = "https://shop.example"
    private fun open() = PasswordVault(file, crypto, { clock })
    /** Android closed Maglev: only the file and the Keystore are left. */
    private fun restart() { vault = open() }
    private fun anna(realm: String? = null) = Account(shop, realm, "anna")
    private fun save(password: String, account: Account = anna(), worked: Boolean = true, sure: Boolean = false) =
        vault.put(vault.expect(account, Secret(password), PasswordVault.BY_PAGE), worked = worked, sure = sure)
    private fun word(id: String): String {
        crypto.fresh = true
        return vault.open(id).password.text().also { crypto.fresh = false }
    }
    private fun login(password: String, name: String = "anna", site: String = shop, realm: String? = null, line: Int = 1) =
        FileLogin(line, site, "", name, password, realm)
    private fun read(vararg logins: FileLogin) = PasswordFile.Read(logins.toList(), emptyList(), emptyMap(), false)
    private fun import(replace: Boolean, vararg logins: FileLogin): Imported? {
        val (rev, preview) = vault.preview(read(*logins))
        return vault.importApply(rev, preview, replace)
    }

    @Test fun aSavedPasswordOpensAgainAfterARestartAndOnlyAfterAnUnlock() {
        val id = save("one").id
        restart()
        assertEquals("anna", vault.list().single().username)
        try {
            vault.open(id)
            failed("opened without an unlock")
        } catch (_: NeedsUnlock) {
        }
        assertEquals("one", word(id))
    }

    @Test fun theFileShowsNoNameAddressOrPassword() {
        save("secret-word")
        val raw = String(file.bytes!!, Charsets.ISO_8859_1)
        for (word in listOf("anna", "shop", "secret-word")) assertFalse(raw.contains(word))
    }

    @Test fun nothingPrintsWhatItHolds() {
        val ticket = vault.expect(anna(), Secret("secret-word"), PasswordVault.BY_PAGE)
        val id = vault.put(ticket).id
        crypto.fresh = true
        val all = listOf(ticket, ticket.account, ticket.password, vault.open(id).password, vault.entry(id))
        for (it in all) assertFalse(it.toString().contains("secret-word") || it.toString().contains("anna"))
    }

    // ClearedStays

    @Test fun clearWithStaleOrUnreadableRevisionLeavesTheFileAndMarkerAlone() {
        save("one")
        val expected = vault.summary().rev
        save("two", Account(shop, null, "ben"))
        val before = file.bytes!!.clone()
        assertEquals(PwCode.CLEAR_CHANGED, codeOf { vault.clear(expected) })
        assertArrayEquals(before, file.bytes)
        assertFalse(file.oldClearing)
        restart()
        file.bytes = byteArrayOf(9, 9, 9)
        assertEquals(PwCode.STORE_UNREADABLE, codeOf { vault.clear(expected) })
        assertArrayEquals(byteArrayOf(9, 9, 9), file.bytes)
        assertFalse(file.oldClearing)
    }

    @Test fun aLateSaveNeverBringsBackWhatWasCleared() {
        save("one")
        val late = vault.expect(anna(), Secret("two"), PasswordVault.BY_BOX)
        assertEquals(1, vault.clear(vault.summary().rev))
        assertEquals(PwCode.OFFER_GONE, codeOf { vault.put(late) })
        assertTrue(vault.list().isEmpty())
        save("three")
        assertEquals(1, vault.list().size)
    }

    @Test fun aLateSaveNeverBringsBackADeletedEntryAlsoUnderACorrectedName() {
        val id = save("one").id
        val late = vault.expect(anna(), Secret("two"), PasswordVault.BY_BOX)
        val other = vault.expect(Account(shop, null, "ann"), Secret("two"), PasswordVault.BY_PAGE)
        val apart = vault.expect(Account(shop, null, "ben"), Secret("two"), PasswordVault.BY_PAGE)
        vault.delete(id)
        assertEquals(PwCode.OFFER_GONE, codeOf { vault.put(late) })
        assertEquals(PwCode.OFFER_GONE, codeOf { vault.put(other, anna()) })
        assertNotNull(vault.put(apart))
        assertEquals(listOf("ben"), vault.list().map { it.username })
    }

    @Test fun clearingLeavesNoFileNoKeyAndNoNeverList() {
        save("one")
        vault.neverAdd("https://bank.example")
        vault.clear(vault.summary().rev)
        assertNull(file.bytes)
        assertTrue(crypto.states.isEmpty())
        restart()
        assertTrue(vault.list().isEmpty() && vault.never().isEmpty())
    }

    @Test fun failedClearFinalizationCannotRestoreTheCachedPasswords() {
        save("old")
        val late = vault.expect(anna(), Secret("late"), PasswordVault.BY_PAGE)
        file.finishFails = true
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.clear(vault.summary().rev) })
        assertNull(file.bytes)
        assertEquals(PwCode.OFFER_GONE, codeOf { vault.put(late) })
        file.finishFails = false
        save("new", Account(shop, null, "ben"))
        assertTrue("finishing the marker must not clear the newly saved row", vault.oldClearPending())
        restart()
        assertEquals(listOf("ben"), vault.list().map { it.username })
    }

    @Test fun recoveredClearRetiresKeysOnlyWhenNoNewDocumentUsesThem() {
        save("old")
        file.finishFails = true
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.clear(vault.summary().rev) })
        assertTrue(crypto.states.isNotEmpty())
        file.finishFails = false
        assertTrue(vault.oldClearPending())
        assertTrue("retired keys must not survive finalized empty clear", crypto.states.isEmpty())
        assertFalse("the old list key must also be retired", crypto.hasListKey)
    }

    @Test fun recoveredClearKeepsNewPasswordsAndExceptions() {
        save("old")
        file.finishFails = true
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.clear(vault.summary().rev) })
        file.finishFails = false
        save("new", Account(shop, null, "ben"))
        vault.neverAdd("https://bank.example")
        assertTrue(vault.oldClearPending())
        restart()
        assertEquals(listOf("ben"), vault.list().map { it.username })
        assertEquals("new", word(vault.list().single().id))
        assertEquals(listOf("https://bank.example"), vault.never())
    }

    @Test fun deletingAFreshAccountDoesNotRecordNewLegacyFingerprints() {
        val id = save("synthetic").id
        vault.delete(id)
        val doc = Envelope.open(crypto, file.bytes!!)
        assertTrue(doc.oldSignInsRemoved.isEmpty())
    }

    @Test fun deletionPreservesExistingLegacyFingerprintFields() {
        val id = save("synthetic").id
        val doc = Envelope.open(crypto, file.bytes!!)
        file.bytes = Envelope.seal(crypto, doc.with(oldSignInsRemoved = setOf("existing")), true)
        restart()
        vault.delete(id)
        assertEquals(setOf("existing"), Envelope.open(crypto, file.bytes!!).oldSignInsRemoved)
    }

    @Test fun deleteDoesNotRecreateAMissingStoreFromCache() {
        val id = save("old").id
        val writes = file.writes
        file.bytes = null
        assertEquals(PwCode.BUSY, codeOf { vault.delete(id) })
        assertEquals(writes, file.writes)
        assertNull(file.bytes)
        assertEquals(PwCode.BUSY, codeOf { vault.list() })
    }

    @Test fun retryCannotConfirmARestoredPasswordOrOverwriteIt() {
        val id = save("old").id
        val original = file.bytes!!.clone()
        file.lasts = false
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        val writes = file.writes
        file.bytes = original.clone()
        file.lasts = true
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        assertEquals(writes, file.writes)
        assertArrayEquals(original, file.bytes)
        assertEquals(id, vault.list().single().id)
        restart()
        assertEquals("old", word(id))
    }

    @Test fun retryRefusesAnotherSnapshotEvenAtTheExpectedRevisionWithTheRowGone() {
        var syncs = 0
        vault = PasswordVault(object : StoreFile by file {
            override fun confirmWrite() { syncs++; file.confirmWrite() }
        }, crypto)
        val id = save("old").id
        file.lasts = false
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        val current = Envelope.open(crypto, file.bytes!!)
        val replacement = Envelope.seal(crypto, current.with(never = listOf(shop)), true)
        file.bytes = replacement.clone()
        file.lasts = true
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        assertEquals(0, syncs)
        assertArrayEquals(replacement, file.bytes)
        assertEquals(listOf(shop), vault.never())
    }

    @Test fun aFailedInspectionKeepsThePendingDeleteForTheActualFile() {
        val id = save("old").id
        file.lasts = false
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        val removed = file.bytes!!.clone()
        val writes = file.writes
        file.lasts = true
        file.bytes = null
        assertEquals(PwCode.BUSY, codeOf { vault.delete(id) })
        file.bytes = byteArrayOf(9)
        assertEquals(PwCode.STORE_UNREADABLE, codeOf { vault.delete(id) })
        file.bytes = removed.clone()
        file.lasts = false
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        file.lasts = true
        vault.delete(id)
        assertEquals(writes, file.writes)
        assertArrayEquals(removed, file.bytes)
        restart()
        assertTrue(vault.list().isEmpty())
    }

    @Test fun aLaterDurableSaveStillNeedsAMatchingDiskBeforeDeleteSuccess() {
        val id = save("old").id
        val original = file.bytes!!.clone()
        file.lasts = false
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        file.lasts = true
        save("new", Account(shop, null, "ben"))
        file.bytes = original.clone()
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        assertArrayEquals(original, file.bytes)
        assertEquals(id, open().list().single().id)
    }

    @Test fun aLaterSaveCanCarryTheDeleteForwardButAnUnsyncedSaveStillNeedsSync() {
        val id = save("old").id
        file.lasts = false
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        val other = save("new", Account(shop, null, "ben")).id
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        file.lasts = true
        vault.used(other)
        val writes = file.writes
        file.lasts = false
        vault.delete(id)
        assertEquals(writes, file.writes)
        restart()
        assertEquals(other, vault.list().single().id)
        assertEquals("new", word(other))
    }

    @Test fun retryRechecksTheRealFileAfterSync() {
        val folder = org.junit.rules.TemporaryFolder()
        folder.create()
        try {
            val dir = folder.newFolder("vault")
            var onSync: () -> Unit = {}
            val store = DiskStoreFile(dir, JvmStorePaths) { if (it == dir) onSync() }
            vault = PasswordVault(store, crypto)
            val id = save("old").id
            val original = store.read()!!
            onSync = { throw java.io.IOException("sync") }
            assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
            assertTrue(PasswordVault(store, crypto).list().isEmpty())
            onSync = { java.io.File(dir, "store").writeBytes(original) }
            assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
            assertArrayEquals(original, store.read())
            assertEquals(id, PasswordVault(store, crypto).list().single().id)
        } finally {
            folder.delete()
        }
    }

    @Test fun aRenamedDeleteCanBeConfirmedOnRetry() {
        val changes = mutableListOf<Long>()
        vault = PasswordVault(file, crypto, { clock }) { changes += it }
        val id = save("old").id
        file.lasts = false
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        assertTrue(vault.list().isEmpty())
        val afterDelete = changes.size
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        file.lasts = true
        assertNull(codeOf { vault.delete(id) })
        assertEquals(afterDelete, changes.size)
        restart()
        assertTrue(vault.list().isEmpty())
    }

    @Test fun clearingRefusesAFileThatCannotBeRead() {
        file.bytes = byteArrayOf(9, 9, 9)
        assertEquals(PwCode.STORE_UNREADABLE, codeOf { vault.list() })
        assertEquals(PwCode.STORE_UNREADABLE, codeOf { vault.clear(0) })
        assertArrayEquals(byteArrayOf(9, 9, 9), file.bytes)
        assertFalse(file.oldClearing)
    }

    @Test fun aStoreThatNeverOpensAgainCanBeDeletedAndSavingWorksRightAfter() {
        for (damage in listOf<() -> Unit>({ crypto.loseListKey() }, { file.bytes = byteArrayOf(9, 9, 9) })) {
            save("one")
            vault.neverAdd("https://bank.example")
            damage()
            restart()
            val late = vault.expect(anna(), Secret("late"), PasswordVault.BY_PAGE)
            assertEquals(PwCode.STORE_UNREADABLE, codeOf { save("two") })
            vault.clearUnreadable()
            assertNull(file.bytes)
            assertTrue(crypto.states.isEmpty())
            assertFalse(crypto.hasListKey)
            assertTrue("the old list may go, and is never imported", vault.oldClearPending())
            assertEquals(PwCode.OFFER_GONE, codeOf { vault.put(late) })
            assertTrue(vault.never().isEmpty())
            save("two")
            restart()
            assertEquals("two", word(vault.list().single().id))
            vault.clear(vault.summary().rev)
        }
    }

    @Test fun deletingAnUnreadableStoreLooksAtTheFileAndNotAtTheCachedList() {
        save("one")
        assertEquals(1, vault.list().size)
        file.bytes = byteArrayOf(9, 9, 9)
        vault.clearUnreadable()
        assertNull(file.bytes)
        assertTrue(vault.list().isEmpty())
    }

    @Test fun aStoreThatOpensOrIsOnlyBusyIsNeverDeletedAsUnreadable() {
        val id = save("one").id
        val before = file.bytes!!.clone()
        val changes = mutableListOf<Long>()
        vault = PasswordVault(file, crypto, { clock }) { changes += it }
        crypto.busy = true
        assertEquals(PwCode.BUSY, codeOf { vault.clearUnreadable() })
        assertTrue(changes.isEmpty())
        crypto.busy = false
        assertEquals(PwCode.CLEAR_CHANGED, codeOf { vault.clearUnreadable() })
        assertEquals("the page reads again", listOf(vault.summary().rev), changes)
        assertArrayEquals(before, file.bytes)
        assertFalse(file.oldClearing || file.oldCleared)
        assertEquals("one", word(id))
    }

    @Test fun anUnfinishedDeletionOfAnUnreadableStoreIsFinishedLikeAClear() {
        file.bytes = byteArrayOf(9, 9, 9)
        file.finishFails = true
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.clearUnreadable() })
        assertNull(file.bytes)
        file.finishFails = false
        save("new")
        assertTrue(vault.oldClearPending())
        assertEquals(1, vault.list().size)
    }

    @Test fun theRevisionGoesOnAfterAClear() {
        save("one")
        val before = vault.summary().rev
        vault.clear(vault.summary().rev)
        assertTrue(vault.summary().rev > before)
    }

    // GoodKept

    @Test fun aChangedPasswordStaysAsThePreviousOneUntilTheSiteSurelyTookTheNew() {
        val id = save("one").id
        assertEquals(SaveResult.UPDATED, save("two").result)
        assertTrue(vault.entry(id).hasPrevious)
        vault.worked(id, vault.entry(id).rev, sure = false)
        assertTrue("a guess drops nothing", vault.entry(id).hasPrevious)
        vault.worked(id, vault.entry(id).rev, sure = true)
        assertFalse(vault.entry(id).hasPrevious)
        assertEquals("two", word(id))
    }

    @Test fun aYesForAPasswordThatChangedMeanwhileDropsNothing() {
        val id = save("one").id
        save("two")
        val opened = vault.entry(id).rev
        save("three")
        vault.worked(id, opened, sure = true)
        assertTrue(vault.entry(id).hasPrevious)
    }

    @Test fun restoringGoesThroughEveryPreviousPasswordAndLosesNone() {
        val id = save("one").id
        save("two")
        save("three")
        val seen = (1..3).map { vault.restorePrevious(id); word(id) }
        assertEquals(listOf("two", "one", "three"), seen)
        assertFalse(vault.entry(id).worked)
    }

    @Test fun fivePreviousPasswordsAreKeptAndNoneTwice() {
        val id = save("p0").id
        for (n in listOf(1, 2, 1, 3, 4, 5, 6, 7)) save("p$n")
        val seen = HashSet<String>()
        repeat(6) { seen += word(id); vault.restorePrevious(id) }
        assertEquals(setOf("p7", "p6", "p5", "p4", "p3", "p1"), seen)
    }

    @Test fun theSamePasswordAgainIsNoChange() {
        val id = save("one").id
        assertEquals(SaveResult.SAME, save("one").result)
        assertFalse(vault.entry(id).hasPrevious)
        assertEquals(Saved.SAME, vault.look(anna(), Secret("one")))
        assertEquals(Saved.OTHER_PASSWORD, vault.look(anna(), Secret("two")))
    }

    // AreasApart

    @Test fun twoAreasOfASiteNeverOverwriteEachOther() {
        val media = save("one", anna("Media")).id
        val admin = save("two", anna("Admin")).id
        val page = save("three").id
        assertEquals(3, setOf(media, admin, page).size)
        assertEquals(listOf("one", "two", "three"), listOf(media, admin, page).map { word(it) })
        assertEquals(media, save("one", anna(" Media ")).id)
        assertEquals(page, save("three", anna("")).id)
    }

    @Test fun wwwIsTheSameSiteAndAnotherHostOrPortIsNot() {
        val id = save("one").id
        assertEquals(id, save("one", Account("https://www.shop.example", null, "anna")).id)
        save("two", Account("https://a.shop.example", null, "anna"))
        save("three", Account("https://shop.example:8443", null, "anna"))
        assertEquals(1, vault.forSite("https://www.shop.example").size)
        assertEquals(3, vault.list().size)
    }

    // Edits

    @Test fun anEditKeepsTheOldPasswordAndRefusesATakenName() {
        val id = save("one").id
        val ben = save("two", Account(shop, null, "ben")).id
        vault.edit(id, "anna@shop", null)
        assertEquals("one", word(id))
        assertFalse(vault.entry(id).hasPrevious)
        vault.edit(id, "anna@shop", Secret("new"))
        assertEquals("new", word(id))
        assertTrue(vault.entry(id).hasPrevious)
        try {
            vault.edit(id, "ben", null)
            failed("took a name that is in use")
        } catch (e: PasswordException) {
            assertEquals(PwCode.EXISTS, e.code)
            assertEquals(ben, e.details!!["id"])
        }
    }

    @Test fun emptyAndEndlessPasswordsAreRefused() {
        assertEquals(PwCode.EMPTY, codeOf { save("") })
        assertEquals(PwCode.TOO_LONG, codeOf { save("x".repeat(4001)) })
        assertEquals(PwCode.TOO_LONG, codeOf { save("x", Account(shop, null, "n".repeat(1001))) })
        assertNotNull(save("x".repeat(4000), Account(shop, null, "n".repeat(1000))))
    }

    // Writing

    @Test fun aWriteThatFailsChangesNothing() {
        val id = save("one").id
        file.full = true
        assertEquals(PwCode.WRITE_FAILED, codeOf { save("two") })
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.delete(id) })
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.clear(vault.summary().rev) })
        assertEquals("one", word(id))
        restart()
        assertEquals("one", word(id))
    }

    @Test fun aDamagedFileIsNeverWrittenOver() {
        save("one")
        val bad = file.bytes!!.copyOf().also { it[it.size - 1] = (it.last() + 1).toByte() }
        file.bytes = bad
        restart()
        assertEquals(PwCode.STORE_UNREADABLE, codeOf { save("two") })
        assertArrayEquals(bad, file.bytes)
    }

    @Test fun aLostListKeyIsNotReplacedWhileTheFileIsThere() {
        save("one")
        val before = file.bytes
        crypto.loseListKey()
        restart()
        assertEquals(PwCode.STORE_UNREADABLE, codeOf { vault.list() })
        assertEquals(PwCode.STORE_UNREADABLE, codeOf { save("two") })
        assertArrayEquals(before, file.bytes)
    }

    // SavedOpens, KeyAlive

    @Test fun withNoScreenLockNothingIsSaved() {
        crypto.screenLock = false
        assertEquals(PwCode.NO_SCREEN_LOCK, codeOf { save("one") })
        assertNull(file.bytes)
    }

    @Test fun afterTheLockWasTurnedOffOnlyTheNamesAreLeftAndANewPasswordOpens() {
        val id = save("one").id
        val ben = save("two", Account(shop, null, "ben")).id
        crypto.removeScreenLock()
        assertEquals(2, vault.summary().lost)
        assertEquals(PwCode.KEY_LOST, codeOf { vault.open(id) })
        crypto.screenLock = true
        assertEquals(Saved.NOTHING, vault.look(anna(), Secret("one")))
        assertEquals(id, save("one").id)
        assertEquals("one", word(id))
        assertFalse("a lost password is no previous one", vault.entry(id).hasPrevious)
        assertTrue(vault.entry(ben).lost)
        restart()
        assertEquals("one", word(id))
    }

    /** Only a key that nothing names any more is deleted. */
    @Test fun aKeyThatOnlySeemedLostStillOpensWhatItSealed() {
        val old = save("one").id
        val key = crypto.states.keys.single()
        crypto.states[key] = KeyState.SEEMS_LOST
        assertTrue(vault.entry(old).lost)
        restart()
        val later = save("two", Account(shop, null, "ben")).id
        assertEquals(PwCode.KEY_LOST, codeOf { vault.open(old) })
        assertEquals(2, crypto.states.size)
        crypto.states[key] = KeyState.ALIVE
        assertEquals("one", word(old))
        assertEquals("two", word(later))
    }

    // ErasedStays, NeverCosts, SavesAgain

    /** Android 8.1 is plain about a dead key only until the next screen lock is set. */
    @Test fun whatAndroidOnceCalledGoneStaysErased() {
        val id = save("one").id
        val key = crypto.states.keys.single()
        crypto.removeScreenLock()
        assertTrue(vault.entry(id).lost)
        crypto.screenLock = true
        for (answer in listOf(KeyState.UNKNOWN, KeyState.ALIVE)) {
            crypto.states[key] = answer
            restart()
            assertTrue("the Keystore says $answer", vault.entry(id).lost)
            assertEquals(1, vault.summary().lost)
            assertEquals(PwCode.KEY_LOST, codeOf { vault.open(id) })
        }
        val ben = vault.add(Account(shop, null, "ben"), Secret("two"))
        restart()
        assertEquals("two", word(ben))
        assertTrue(vault.entry(id).lost)
        assertEquals(id, save("three").id)
        assertEquals("three", word(id))
    }

    /** The old key may only be out of reach for a moment, so it stays and what it sealed is not marked. */
    @Test fun aNewPasswordIsSavedAlsoWhenTheOldKeyGivesNoAnswer() {
        val id = save("one").id
        val key = crypto.states.keys.single()
        crypto.states[key] = KeyState.UNKNOWN
        val ben = vault.add(Account(shop, null, "ben"), Secret("two"))
        assertEquals("two", word(ben))
        assertFalse(vault.entry(id).lost)
        crypto.states[key] = KeyState.ALIVE
        restart()
        assertEquals("one", word(id))
        assertEquals("two", word(ben))
    }

    /** On Android 12 and later a key from before that asks for the unlock also when no unlock can ever open it. */
    @Test fun afterAnUpdateToAndroid12NothingNewIsSealedWithTheOldKey() {
        val id = save("one").id
        val key = crypto.states.keys.single()
        crypto.fromOldAndroid += key
        restart()
        val ben = vault.add(Account(shop, null, "ben"), Secret("two"))
        val made = (crypto.states.keys - key).single()
        val saved = Envelope.open(crypto, file.bytes!!)
        fun keyOf(row: String) = saved.wraps.getValue(saved.rows.single { it.id == row }.current.wrap).keyId
        assertEquals("the new password", made, keyOf(ben))
        assertEquals("the old one stays with its key", key, keyOf(id))
        assertEquals("one", word(id))
        assertEquals("two", word(ben))
        vault.add(Account(shop, null, "cleo"), Secret("three"))
        assertEquals("one new key is enough", setOf(key, made), crypto.states.keys.toSet())
    }

    /** "Already saved" would be wrong when nothing opens the saved one any more. */
    @Test fun afterAnUpdateToAndroid12TheSamePasswordIsSavedAgain() {
        val id = save("one").id
        val ben = save("two", Account(shop, null, "ben")).id
        val key = crypto.states.keys.single()
        crypto.fromOldAndroid += key
        assertEquals(SaveResult.UPDATED, save("one").result)
        vault.edit(ben, "ben", Secret("two"))
        assertEquals("nothing needs the old key any more", 1, crypto.states.size)
        assertFalse(key in crypto.states)
        assertEquals("one", word(id))
        assertEquals("two", word(ben))
        assertFalse(vault.entry(id).hasPrevious)
        assertEquals(SaveResult.SAME, save("one").result)
    }

    @Test fun afterAnUpdateToAndroid12ANewKeyThatDoesNotAnswerSealsNothing() {
        save("one")
        val key = crypto.states.keys.single()
        val before = file.bytes
        crypto.fromOldAndroid += key
        crypto.ofNewKeys = KeyState.UNKNOWN
        assertEquals(PwCode.BUSY, codeOf { save("two") })
        assertArrayEquals(before, file.bytes)
        assertEquals(setOf(key), crypto.states.keys.toSet())
    }

    @Test fun nothingIsSealedWithANewKeyThatGivesNoAnswerEither() {
        val id = save("one").id
        val key = crypto.states.keys.single()
        val before = file.bytes
        crypto.states[key] = KeyState.UNKNOWN
        crypto.ofNewKeys = KeyState.UNKNOWN
        assertEquals(PwCode.BUSY, codeOf { save("two") })
        assertArrayEquals(before, file.bytes)
        assertEquals("the useless new key is not left behind", setOf(key), crypto.states.keys.toSet())
        crypto.states[key] = KeyState.ALIVE
        assertEquals("one", word(id))
    }

    @Test fun aSaveSaysNoScreenLockWhenTheLockGoesDuringIt() {
        save("one")
        crypto.states[crypto.states.keys.single()] = KeyState.UNKNOWN
        crypto.afterNewKey = { crypto.removeScreenLock() }
        assertEquals(PwCode.NO_SCREEN_LOCK, codeOf { save("two") })
    }

    @Test fun aLossThatCannotBeWrittenIsStillShownAndWrittenLater() {
        val id = save("one").id
        val key = crypto.states.keys.single()
        crypto.removeScreenLock()
        file.full = true
        assertTrue(vault.entry(id).lost)
        file.full = false
        assertTrue(vault.entry(id).lost)
        val writes = file.writes
        assertTrue(vault.entry(id).lost)
        assertEquals("written once", writes, file.writes)
        crypto.states[key] = KeyState.UNKNOWN
        restart()
        assertTrue(vault.entry(id).lost)
    }

    @Test fun theNoteOfAnErasedKeyGoesWithTheLastPasswordItSealed() {
        val id = save("one").id
        val key = crypto.states.keys.single()
        crypto.removeScreenLock()
        assertTrue(vault.entry(id).lost)
        fun noted() = Envelope.open(crypto, file.bytes!!).lostKeys
        assertEquals(setOf(key), noted())
        crypto.screenLock = true
        val ben = save("two", Account(shop, null, "ben")).id
        assertEquals("anna's password is still sealed with it", setOf(key), noted())
        vault.delete(id)
        assertEquals(emptySet<String>(), noted())
        assertEquals("two", word(ben))
    }

    @Test fun aFileFromBeforeErasedKeysWereNotedStillOpens() {
        save("one")
        val old = JSONObject(String(Envelope.open(crypto, file.bytes!!).encode(), Charsets.UTF_8))
        assertNotNull(old.remove("lostKeys"))
        val read = Doc.decode(old.toString().toByteArray(Charsets.UTF_8))
        assertEquals("anna", read.rows.single().username)
        assertEquals(emptySet<String>(), read.lostKeys)
    }

    @Test fun aKeystoreThatGivesNoAnswerLosesNothing() {
        val id = save("one").id
        crypto.busy = true
        assertEquals(PwCode.BUSY, codeOf { save("two") })
        assertFalse(vault.entry(id).lost)
        crypto.busy = false
        assertEquals("one", word(id))
    }

    @Test fun keysNothingUsesAreDropped() {
        val id = save("one").id
        crypto.removeScreenLock()
        crypto.screenLock = true
        vault.delete(id)
        save("two")
        assertEquals(1, crypto.states.size)
    }

    @Test fun aKeyThatTheOldFileNeedsStaysWhileAPowerCutCanBringThatFileBack() {
        val id = save("one").id
        crypto.states[crypto.states.keys.single()] = KeyState.UNKNOWN
        val before = file.bytes
        file.lasts = false
        save("two", sure = true)
        crypto.states.keys.forEach { crypto.states[it] = KeyState.ALIVE }
        val after = file.bytes
        file.bytes = before
        restart()
        assertEquals("one", word(id))
        file.bytes = after
        file.lasts = true
        restart()
        crypto.states[crypto.states.keys.last()] = KeyState.UNKNOWN
        save("three", sure = true)
        assertEquals("the next change of keys takes the unused ones", 1, crypto.states.size)
        assertEquals("three", word(id))
    }

    // ImportWhole, LaterKept

    @Test fun anImportIsOneWriteWithOneKey() {
        save("one")
        val writes = file.writes
        val done = import(true, login("two"), login("x", "ben"), login("y", "cleo"))!!
        assertEquals(listOf(2, 1, 0, 0), listOf(done.added, done.replaced, done.kept, done.same))
        assertEquals(writes + 1, file.writes)
        crypto.fresh = true
        val (all, lost) = vault.openAll(HashMap())
        assertEquals(setOf("two", "x", "y"), all.map { it.password }.toSet())
        assertEquals(0, lost)
        assertEquals("one unlock step for the whole import", 1, crypto.unwraps)
    }

    @Test fun anImportThatCannotBeWrittenAddsNothing() {
        save("one")
        val (rev, preview) = vault.preview(read(login("x", "ben"), login("y", "cleo")))
        file.full = true
        assertEquals(PwCode.WRITE_FAILED, codeOf { vault.importApply(rev, preview, true) })
        assertEquals(1, vault.list().size)
    }

    @Test fun anImportWaitsForAnotherLookWhenTheStoreChanged() {
        val (rev, preview) = vault.preview(read(login("x", "ben")))
        save("one")
        assertNull(vault.importApply(rev, preview, false))
        assertEquals(1, vault.list().size)
    }

    @Test fun anAreaWithSpacesInTheFileIsTheSameAccountAndUndoTakesItAway() {
        val file = "url,username,password,httpRealm\n$shop,anna,one,Media\n$shop,anna,two, Media \n"
        val (rev, preview) = vault.preview(PasswordFileReader.read(file.toByteArray()) as PasswordFile.Read)
        assertEquals(1, vault.importApply(rev, preview, true)!!.added)
        assertEquals("two", word(vault.list().single().id))
        assertEquals(1, vault.importUndo().removed)
        assertTrue(vault.list().isEmpty())
    }

    @Test fun keepingLeavesTheSavedPasswordAlone() {
        val id = save("one").id
        val done = import(false, login("two"), login("one", realm = "Media"))!!
        assertEquals(listOf(1, 0, 1), listOf(done.added, done.replaced, done.kept))
        assertTrue(done.keepFileFirst)
        assertEquals("one", word(id))
        assertFalse(vault.entry(id).hasPrevious)
    }

    @Test fun aNameTwiceInTheFileKeepsTheEarlierPasswordAsThePreviousOne() {
        import(true, login("old", line = 1), login("new", line = 2))
        val id = vault.list().single().id
        assertEquals("new", word(id))
        vault.restorePrevious(id)
        assertEquals("old", word(id))
    }

    /** Five previous ones are kept. The page offers to delete the file next, and it may have the only copy of a sixth. */
    @Test fun anImportWithMorePreviousPasswordsThanFitSaysToKeepTheFile() {
        val file = { name: String, words: Int -> Array(words) { login("$name$it", name, line = it + 1) } }
        assertFalse("all of them fit", import(false, *file("ben", 6))!!.keepFileFirst)
        assertTrue(import(false, *file("cleo", 7))!!.keepFileFirst)
        for (n in 1..5) save("mine$n")
        assertFalse("nothing but the new one in the file", import(true, login("six"))!!.keepFileFirst)
        assertTrue("the entry's own come first", import(true, login("seven", line = 1), login("eight", line = 2))!!.keepFileFirst)
    }

    @Test fun aFileBringsBackALostPassword() {
        val id = save("one").id
        crypto.removeScreenLock()
        crypto.screenLock = true
        val done = import(false, login("one"))!!
        assertEquals(1, done.added)
        assertEquals(id, vault.list().single().id)
        assertEquals("one", word(id))
    }

    /** "Already in Maglev" would offer to delete the file, and nothing may open the saved one any more. */
    @Test fun anImportSavesTheSamePasswordAgainWhenItsKeyMayOpenNothing() {
        val id = save("one").id
        val reasons = listOf<(String) -> Unit>({ crypto.fromOldAndroid += it }, { crypto.states[it] = KeyState.UNKNOWN })
        for (reason in reasons) {
            val key = crypto.states.keys.single()
            reason(key)
            val done = import(false, login("one"))!!
            assertEquals(listOf(1, 0), listOf(done.added, done.same))
            assertNull("an undo would bring back the one that may not open", vault.summary().undo)
            assertNull("so none is offered", done.undo)
            assertEquals("nothing needs the old key any more", 1, crypto.states.size)
            assertFalse(key in crypto.states)
            assertEquals("one", word(id))
            assertFalse(vault.entry(id).hasPrevious)
        }
        assertEquals(1, import(false, login("one"))!!.same)
    }

    /** The old copy may open nothing any more, and the page offers to delete the file next. */
    @Test fun anImportTakesTheFilesCopyOfAPreviousPasswordToo() {
        save("old")
        val id = save("new").id
        val key = crypto.states.keys.single()
        crypto.fromOldAndroid += key
        crypto.alwaysAsks += key
        val done = import(false, login("old", line = 1), login("new", line = 2))!!
        assertEquals(listOf(1, 0), listOf(done.added, done.same))
        assertTrue("there may be no room for every previous one", done.keepFileFirst)
        assertFalse("nothing needs the old key any more", key in crypto.states)
        assertEquals("new", word(id))
        vault.restorePrevious(id)
        assertEquals("old", word(id))
    }

    @Test fun anImportSaysWhatUndoingItWouldDo() {
        save("one")
        save("b1", Account(shop, null, "ben"))
        crypto.fromOldAndroid += crypto.states.keys.single()
        val done = import(true, login("one"), login("b2", "ben"), login("x", "cleo"))!!
        assertEquals("the same one again counts as imported", listOf(2, 1), listOf(done.added, done.replaced))
        assertEquals(listOf(1, 1), done.undo?.let { listOf(it.removed, it.restored) })
        val undone = vault.importUndo()
        assertEquals(listOf(1, 1, 0), listOf(undone.removed, undone.restored, undone.kept))
    }

    /** A change can come between the look and the save, and the page's older password must not win over it. */
    @Test fun aPageSavesAgainOnlyWhatIsStillSaved() {
        val id = save("one").id
        crypto.fromOldAndroid += crypto.states.keys.single()
        fun again(password: String) =
            vault.saveAgain(vault.expect(anna(), Secret(password), PasswordVault.BY_PAGE), anna(), worked = true)
        assertTrue(again("one"))
        assertEquals("one", word(id))
        assertFalse("with a new key, and with nothing before it", vault.entry(id).hasPrevious)
        vault.edit(id, "anna", Secret("two"))
        val writes = file.writes
        assertFalse(again("one"))
        assertEquals(writes, file.writes)
        assertEquals("two", word(id))
        vault.delete(id)
        assertFalse(again("two"))
        assertTrue(vault.list().isEmpty())
    }

    @Test fun undoingAnImportSurvivesARestartAndLeavesLaterChangesAlone() {
        val id = save("one").id
        val cleo = save("c1", Account(shop, null, "cleo")).id
        import(true, login("two"), login("x", "ben"), login("y", "dora"), login("c2", "cleo"))
        val dora = vault.list().single { it.username == "dora" }.id
        vault.edit(dora, "dora", Secret("mine"))
        vault.used(cleo)
        restart()
        val undone = vault.importUndo()
        assertEquals(listOf(1, 2, 1), listOf(undone.removed, undone.restored, undone.kept))
        assertEquals("one", word(id))
        assertEquals("c1", word(cleo))
        assertEquals("mine", word(dora))
        assertEquals(setOf("anna", "cleo", "dora"), vault.list().map { it.username }.toSet())
        assertEquals(PwCode.UNDO_GONE, codeOf { vault.importUndo() })
    }

    @Test fun undoNeverBringsBackADeletedEntry() {
        val id = save("one").id
        import(true, login("two"))
        vault.delete(id)
        assertEquals("nothing is left to undo", PwCode.UNDO_GONE, codeOf { vault.importUndo() })
        assertTrue(vault.list().isEmpty())
    }

    @Test fun aDeletedEntryLeavesNothingOfItselfForTheUndo() {
        val id = save("one").id
        import(true, login("two"), login("x", "ben"))
        assertEquals(2, Envelope.open(crypto, file.bytes!!).undo!!.rows.size)
        vault.delete(id)
        assertEquals(listOf("ben"), Envelope.open(crypto, file.bytes!!).let { d -> d.undo!!.rows.map { u -> d.rows.single { it.id == u.id }.username } })
        val undone = vault.importUndo()
        assertEquals(listOf(1, 0, 0), listOf(undone.removed, undone.restored, undone.kept))
    }

    @Test fun anImportCanBeUndoneForOneDay() {
        import(true, login("one"))
        clock += PasswordVault.UNDO_MS - 1
        assertNotNull(vault.summary().undo)
        clock += 1
        assertNull(vault.summary().undo)
        assertEquals(PwCode.UNDO_GONE, codeOf { vault.importUndo() })
        assertEquals(1, vault.list().size)
        save("x", Account(shop, null, "ben"))
        assertNull("the next write takes it out of the file", Envelope.open(crypto, file.bytes!!).undo)
        clock -= 2 * PasswordVault.UNDO_MS
        assertNull("setting the clock back brings nothing back", vault.summary().undo)
    }

    @Test fun theOfferToUndoCountsWhatWouldHappenNow() {
        save("one")
        val lost = save("l1", Account(shop, null, "lea")).id
        crypto.removeScreenLock()
        crypto.screenLock = true
        save("one")
        import(true, login("two"), login("x", "ben"), login("y", "dora"), login("l2", "lea"))
        fun counts() = vault.summary().undo?.let { listOf(it.removed, it.restored, it.kept) }
        assertEquals("an erased one gets no password back", listOf(3, 1, 0), counts())
        vault.edit(vault.list().single { it.username == "dora" }.id, "dora", Secret("mine"))
        assertEquals(listOf(2, 1, 1), counts())
        vault.delete(vault.list().single { it.username == "ben" }.id)
        assertEquals(listOf(1, 1, 1), counts())
        vault.edit(vault.list().single { it.username == "anna" }.id, "anna", Secret("three"))
        vault.edit(lost, "lea", Secret("l3"))
        assertNull("everything changed since, so there is nothing to offer", counts())
    }

    @Test fun anExportGoesOnAfterAnotherUnlock() {
        for (n in 1..4) save("p$n", Account(shop, null, "n$n"))
        crypto.fresh = true
        crypto.tiresAfter = 2
        val keys = HashMap<String, ByteArray>()
        try {
            vault.openAll(keys)
            failed("went on without an unlock")
        } catch (_: NeedsUnlock) {
        }
        crypto.fresh = true
        assertEquals(4, vault.openAll(keys).first.size)
        assertEquals(4, crypto.unwraps)
    }

    @Test fun anExportGoesOnWithoutAKeyThatDoesNotAnswerAndCountsWhatIsMissing() {
        save("one")
        save("two", Account(shop, null, "ben"))
        val key = crypto.states.keys.single()
        crypto.states[key] = KeyState.UNKNOWN
        save("three", Account(shop, null, "cleo"))
        crypto.fresh = true
        val (logins, lost, unopened) = vault.openAll(HashMap())
        assertEquals(listOf("three"), logins.map { it.password })
        assertEquals(listOf(0, 2), listOf(lost, unopened))
        crypto.states[key] = KeyState.ALIVE
        assertEquals("nothing is given up", 3, vault.openAll(HashMap()).first.size)
    }

    @Test fun anExportFailsWhenNoKeyAnswersOrOneStopsThatWorked() {
        for (n in 1..4) save("p$n", Account(shop, null, "n$n"))
        val key = crypto.states.keys.single()
        crypto.fresh = true
        crypto.states[key] = KeyState.UNKNOWN
        assertEquals(PwCode.BUSY, codeOf { vault.openAll(HashMap()) })
        crypto.states[key] = KeyState.ALIVE
        crypto.tiresAfter = 2
        val keys = HashMap<String, ByteArray>()
        try {
            vault.openAll(keys)
            failed("went on without an unlock")
        } catch (_: NeedsUnlock) {
        }
        crypto.states[key] = KeyState.UNKNOWN
        assertEquals("two are open, and the others can be in a moment", PwCode.BUSY, codeOf { vault.openAll(keys, unlocked = true) })
    }

    @Test fun neverIsForTheSiteAndCanBeTakenBack() {
        vault.neverAdd(shop)
        assertTrue(vault.isNever("https://www.shop.example/login"))
        assertFalse(vault.isNever("https://other.example"))
        restart()
        vault.neverRemove("https://www.shop.example")
        assertFalse(vault.isNever(shop))
    }
}
