package com.maglev.engine.videosites.signin

import android.content.Context
import android.content.ContextWrapper
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** The shared card's account switch against the real files: what off takes back, and what it leaves alone. */
class SignInStoreTest {
    @get:Rule val folder = TemporaryFolder()

    private class Phone(val files: File) : ContextWrapper(null) {
        override fun getApplicationContext(): Context = this
        override fun getNoBackupFilesDir(): File = files
    }

    private lateinit var phone: Phone
    private val site = "example.com"

    @Before fun setUp() { phone = Phone(folder.newFolder()) }

    @Test fun switchingOffKeepsTheYesOfARunningQueue() {
        SignInGrants.grant(phone, "queue", site)
        val added = SignInStore.addSite(phone, site)
        assertNotNull(added)
        assertTrue(SignInStore.isListed(phone, site))

        assertTrue(SignInStore.takeBackSite(phone, site, added!!))
        assertFalse(SignInStore.isListed(phone, site))
        assertTrue(SignInGrants.allows(phone, site, Need.Grant("queue")))
        assertFalse(SignInGrants.allows(phone, site, Need.Listed))
    }

    @Test fun switchingOffLeavesAnEntryItDidNotAdd() {
        SignInStore.addSite(phone, site)
        assertNull("the site was listed already", SignInStore.addSite(phone, site))
        val listed = SignInStore.listSites(phone).single()

        assertFalse(SignInStore.takeBackSite(phone, site, listed.addedAt - 1))
        assertEquals(listOf(listed), SignInStore.listSites(phone))
    }

    @Test fun switchingOffKeepsAYesGivenElsewhereWhileItWasOn() {
        val added = SignInStore.addSite(phone, site)!!
        val yours = SignInStore.addSite(phone, site, restamp = true)!!
        assertTrue("a new stamp, also within the same millisecond", yours > added)

        assertFalse(SignInStore.takeBackSite(phone, site, added))
        assertEquals(listOf(SignInStore.Site(site, yours)), SignInStore.listSites(phone))
    }

    @Test fun switchingOffLeavesTheOtherSites() {
        SignInStore.addSite(phone, "other.example")
        val added = SignInStore.addSite(phone, site)!!
        SignInStore.takeBackSite(phone, site, added)
        assertEquals(listOf("other.example"), SignInStore.listSites(phone).map { it.site })
    }

    @Test fun stopUsingInSettingsStillEndsEveryGrantForTheSite() {
        SignInGrants.grant(phone, "queue", site)
        SignInGrants.grant(phone, "queue", "other.example")
        SignInStore.addSite(phone, site)

        assertTrue(SignInStore.removeSite(phone, site))
        assertFalse(SignInGrants.allows(phone, site, Need.Grant("queue")))
        assertTrue(SignInGrants.allows(phone, "other.example", Need.Grant("queue")))
    }
    @Test fun fullQueueParksAndResumesOnlyItsExistingGrant() {
        SignInGrants.grant(phone, "queue", site)
        SignInGrants.parkQueue(phone, "queue")
        assertFalse(SignInGrants.hasGrant(phone, "queue", site))
        assertFalse(SignInGrants.allows(phone, site, Need.Grant("queue")))
        assertTrue(SignInGrants.resumeQueue(phone, "queue"))
        assertTrue(SignInGrants.hasGrant(phone, "queue", site))
    }

    @Test fun siteStopDeletesParkedConsentAndRetryCannotRestoreIt() {
        SignInGrants.grant(phone, "queue", site)
        SignInGrants.parkQueue(phone, "queue")
        SignInStore.removeSite(phone, site)
        assertFalse(SignInGrants.resumeQueue(phone, "queue"))
        assertFalse(SignInGrants.hasGrant(phone, "queue", site))
    }

    @Test fun unreadableGrantDocumentCannotReportRevocationAndRetryRemovesIt() {
        SignInGrants.grant(phone, "queue", site)
        SignInGrants.parkQueue(phone, "queue")
        SignInStore.addSite(phone, site)
        val file = File(SignInFiles.dir(phone), "grants.json")
        val original = file.readBytes()
        file.writeText("not a grant document")
        try {
            SignInStore.removeSite(phone, site)
            org.junit.Assert.fail("an unreadable grant document cannot confirm revocation")
        } catch (_: Exception) { }
        assertTrue(SignInStore.isListed(phone, site))
        file.writeBytes(original)
        assertTrue(SignInStore.removeSite(phone, site))
        assertFalse(SignInGrants.resumeQueue(phone, "queue"))
    }

    @Test fun aGrantPathThatCannotBeReadNeverLooksLikeAnEmptyStore() {
        SignInGrants.grant(phone, "queue", site)
        SignInGrants.parkQueue(phone, "queue")
        SignInStore.addSite(phone, site)
        val file = File(SignInFiles.dir(phone), "grants.json")
        val original = file.readBytes()
        assertTrue(file.delete())
        assertTrue(file.mkdir())
        try {
            SignInStore.removeSite(phone, site)
            org.junit.Assert.fail("unreadable grants cannot confirm revocation")
        } catch (_: Exception) { }
        assertTrue(SignInStore.isListed(phone, site))
        assertTrue(file.delete())
        file.writeBytes(original)
        assertTrue(SignInStore.removeSite(phone, site))
        assertFalse(SignInGrants.resumeQueue(phone, "queue"))
    }

    @Test fun queueStopOrDismissDeletesParkedConsent() {
        SignInGrants.grant(phone, "queue", site)
        SignInGrants.parkQueue(phone, "queue")
        assertTrue(SignInGrants.revokeQueue(phone, "queue"))
        assertFalse(SignInGrants.resumeQueue(phone, "queue"))
    }

    @Test fun restartParksEndedQueuesAndDropsUnrelatedGrants() {
        SignInGrants.grant(phone, "full", site)
        SignInGrants.grant(phone, "running", site)
        SignInGrants.grant(phone, "gone", site)
        SignInGrants.sweep(phone, mapOf("full" to "full", "running" to "running"))
        assertFalse(SignInGrants.hasGrant(phone, "full", site))
        assertTrue(SignInGrants.hasGrant(phone, "running", site))
        assertFalse(SignInGrants.resumeQueue(phone, "gone"))
        assertTrue(SignInGrants.resumeQueue(phone, "full"))
    }

    @Test fun siteRevocationRemovesOnlyThatSiteAcrossActiveAndParkedQueues() {
        SignInGrants.grant(phone, "parked", site)
        SignInGrants.grant(phone, "parked", "other.example")
        SignInGrants.grant(phone, "running", site)
        SignInGrants.parkQueue(phone, "parked")
        SignInGrants.revoke(phone, site)
        assertFalse(SignInGrants.hasGrant(phone, "running", site))
        assertTrue(SignInGrants.resumeQueue(phone, "parked"))
        assertFalse(SignInGrants.hasGrant(phone, "parked", site))
        assertTrue(SignInGrants.hasGrant(phone, "parked", "other.example"))
    }

    @Test fun retryWithoutGrantNeverCreatesConsentFromTheSite() {
        assertFalse(SignInGrants.resumeQueue(phone, "queue"))
        assertFalse(SignInGrants.hasGrant(phone, "queue", site))
    }

    @Test fun explicitAccountRetryCanReactivateParkedConsent() {
        SignInGrants.grant(phone, "queue", site)
        SignInGrants.parkQueue(phone, "queue")
        SignInGrants.grant(phone, "queue", site)
        assertTrue(SignInGrants.hasGrant(phone, "queue", site))
    }

}
