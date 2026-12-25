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
}
