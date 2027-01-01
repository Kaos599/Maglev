package com.maglev.engine.videosites.signin

import android.content.Context
import android.content.ContextWrapper
import com.maglev.engine.videosites.VideoWork
import com.maglev.engine.videosites.VideoJobs
import org.json.JSONObject
import org.json.JSONArray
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
        override fun getFilesDir(): File = files
    }

    private lateinit var phone: Phone
    private val site = "example.com"

    @Before fun setUp() { phone = Phone(folder.newFolder()) }

    @Test fun siteAddCanApprovePlaylistWithoutChangingTheDefault() {
        SignInStore.addSite(phone, site, restamp = true, playlistFirst = true)
        SignInStore.addSite(phone, "other.org", restamp = true)
        assertTrue(SignInGrants.allows(phone, site, Need.PlaylistFirst))
        assertFalse(SignInGrants.allows(phone, "other.org", Need.PlaylistFirst))
    }

    @Test fun legacyListingOnlyChangesWithExplicitSiteConsentAndRemovalResetsIt() {
        File(SignInFiles.dir(phone), "sites.json").writeText("""{"sites":[{"site":"example.com","addedAt":1}]}""")
        assertTrue(SignInGrants.allows(phone, site, Need.Listed))
        assertFalse(SignInGrants.allows(phone, site, Need.PlaylistFirst))
        SignInStore.setPlaylistFirst(phone, site, true)
        assertTrue(SignInGrants.allows(phone, site, Need.PlaylistFirst))
        assertFalse(SignInGrants.allows(phone, "other.org", Need.PlaylistFirst))
        SignInStore.addSite(phone, site, restamp = true)
        assertTrue(SignInStore.siteFlags(phone, site).playlistFirst)
        SignInStore.setPlaylistFirst(phone, site, false)
        assertTrue(SignInGrants.allows(phone, site, Need.Listed))
        assertFalse(SignInGrants.allows(phone, site, Need.PlaylistFirst))
        SignInStore.setPlaylistFirst(phone, site, true)
        SignInStore.removeSite(phone, site)
        SignInStore.addSite(phone, site)
        assertFalse(SignInGrants.allows(phone, site, Need.PlaylistFirst))
    }

    @Test fun displayFlagsAreSiteSpecificAndReadAgainAfterEveryChange() {
        val file = File(SignInFiles.dir(phone), "sites.json")
        file.writeText("""{"sites":[{"site":"example.com"}],"declined":["other.org"],"here":{"example.com":1},"loginStale":{"example.com":1}}""")
        val first = SignInStore.siteFlags(phone, site)
        assertTrue(first.listed && first.here && first.stale && !first.declined)
        val other = SignInStore.siteFlags(phone, "other.org")
        assertTrue(!other.listed && !other.here && !other.stale && other.declined)
        file.writeText("""{"ytStale":true}""")
        assertTrue(SignInStore.siteFlags(phone, SignInSites.YOUTUBE).stale)
        assertFalse(SignInStore.siteFlags(phone, site).listed)
    }

    @Test fun staleDecryptionFailureCannotDeleteAReplacementOrRecreateAMarker() {
        val dir = SignInFiles.dir(phone).apply { mkdirs() }
        val enc = File(dir, "cookies.enc")
        val info = File(dir, "cookies.json")
        val failed = byteArrayOf(1, 2, 3)
        val replacement = byteArrayOf(4, 5, 6)
        enc.writeBytes(replacement)
        val metadata = """{"importedAt":42,"sites":["example.com"],"cookies":2}"""
        info.writeText(metadata)

        assertEquals(SignInCodes.UNAVAILABLE, SignInStore.unreadableSnapshot(phone, failed).code)
        assertTrue(enc.readBytes().contentEquals(replacement))
        assertEquals(metadata, info.readText())

        enc.delete()
        info.delete()
        assertEquals(SignInCodes.UNAVAILABLE, SignInStore.unreadableSnapshot(phone, failed).code)
        assertFalse(info.exists())

        enc.writeBytes(failed)
        info.writeText(metadata)
        assertEquals(SignInCodes.FILE_UNREADABLE, SignInStore.unreadableSnapshot(phone, failed).code)
        assertFalse(enc.exists())
        assertTrue(JSONObject(info.readText()).getBoolean("unreadable"))
    }

    private fun legacyGrant(queue: String, site: String) {
        if (VideoWork.load(phone, queue) == null) {
            VideoWork.save(phone, JSONObject().put("id", queue).put("kind", "queue").put("state", "running"))
        }
        val file = File(SignInFiles.dir(phone), "grants.json")
        val saved = if (file.isFile) JSONArray(file.readText()) else JSONArray()
        val kept = (0 until saved.length()).map(saved::getJSONObject)
            .filterNot { it.optString("queue") == queue && it.optString("site") == site }
        file.writeText(JSONArray(kept + JSONObject().put("queue", queue).put("site", site)).toString())
    }

    @Test fun switchingOffKeepsTheYesOfARunningQueue() {
        legacyGrant("queue", site)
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
        legacyGrant("queue", site)
        legacyGrant("queue", "other.example")
        SignInStore.addSite(phone, site)

        assertTrue(SignInStore.removeSite(phone, site))
        assertFalse(SignInGrants.allows(phone, site, Need.Grant("queue")))
        assertTrue(SignInGrants.allows(phone, "other.example", Need.Grant("queue")))
    }
    @Test fun fullQueueParksAndResumesOnlyItsExistingGrant() {
        legacyGrant("queue", site)
        SignInGrants.parkQueue(phone, "queue")
        assertFalse(SignInGrants.hasGrant(phone, "queue", site))
        assertFalse(SignInGrants.allows(phone, site, Need.Grant("queue")))
        assertTrue(SignInGrants.resumeQueue(phone, "queue"))
        assertTrue(SignInGrants.hasGrant(phone, "queue", site))
    }

    @Test fun siteStopDeletesParkedConsentAndRetryCannotRestoreIt() {
        legacyGrant("queue", site)
        SignInGrants.parkQueue(phone, "queue")
        SignInStore.removeSite(phone, site)
        assertFalse(SignInGrants.resumeQueue(phone, "queue"))
        assertFalse(SignInGrants.hasGrant(phone, "queue", site))
    }

    @Test fun unreadableGrantDocumentCannotReportRevocationAndRetryRemovesIt() {
        legacyGrant("queue", site)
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
        legacyGrant("queue", site)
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
        legacyGrant("queue", site)
        SignInGrants.parkQueue(phone, "queue")
        assertTrue(SignInGrants.revokeQueue(phone, "queue"))
        assertFalse(SignInGrants.resumeQueue(phone, "queue"))
    }

    @Test fun networkWaitKeepsRevocableConsentThroughRestart() {
        val queue = JSONObject().put("kind", "queue").put("id", "network").put("state", "waitingNetwork")
        SignInGrants.prepareQueue(phone, "network", previousRun = null, run = "accepted", sites = setOf(site))
        VideoWork.save(phone, queue.put("accountGrantRun", "accepted"))

        SignInGrants.sweep(phone)
        assertEquals(listOf(site), SignInGrants.sitesOf(phone, "network"))
        assertFalse(SignInGrants.allows(phone, site, Need.Grant("network")))

        VideoWork.save(phone, queue.put("state", "running"))
        assertTrue(SignInGrants.allows(phone, site, Need.Grant("network")))

        VideoWork.save(phone, queue.put("state", "waitingNetwork"))
        assertTrue(SignInGrants.revokeQueue(phone, "network"))
        assertFalse(SignInGrants.revokeQueue(phone, "network"))
        SignInGrants.sweep(phone)
        VideoWork.save(phone, queue.put("state", "running"))
        assertFalse(SignInGrants.hasGrant(phone, "network", site))
    }

    @Test fun obsoleteOrUnknownRowsCannotAuthorizeNewCookies() {
        legacyGrant("queue", site)
        val queue = VideoWork.load(phone, "queue")!!
        for (state in listOf("done", "full", "stopped", "undoing", "undone", "unknown")) {
            VideoWork.save(phone, queue.put("state", state))
            assertFalse(state, SignInGrants.allows(phone, site, Need.Grant("queue")))
        }
        VideoWork.save(phone, queue.put("state", "running").put("kind", "job"))
        assertFalse(SignInGrants.allows(phone, site, Need.Grant("queue")))
    }

    @Test fun restartParksEndedQueuesAndDropsUnrelatedGrants() {
        legacyGrant("full", site)
        legacyGrant("running", site)
        legacyGrant("gone", site)
        SignInGrants.sweep(phone, mapOf("full" to "full", "running" to "running"))
        assertFalse(SignInGrants.hasGrant(phone, "full", site))
        assertTrue(SignInGrants.hasGrant(phone, "running", site))
        assertFalse(SignInGrants.resumeQueue(phone, "gone"))
        assertTrue(SignInGrants.resumeQueue(phone, "full"))
    }

    @Test fun siteRevocationRemovesOnlyThatSiteAcrossActiveAndParkedQueues() {
        legacyGrant("parked", site)
        legacyGrant("parked", "other.example")
        legacyGrant("running", site)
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

    @Test fun preparedAccountGrantWaitsForTheMatchingQueueSave() {
        val q = JSONObject().put("kind", "queue").put("id", "queue").put("state", "done")
        VideoWork.save(phone, q)
        SignInGrants.prepareQueue(phone, "queue", previousRun = null, run = "failed", sites = setOf(site))
        assertFalse(SignInGrants.resumeQueue(phone, "queue"))
        assertFalse(SignInGrants.hasGrant(phone, "queue", site))

        SignInGrants.prepareQueue(phone, "queue", previousRun = null, run = "accepted", sites = setOf("other.example"))
        VideoWork.save(phone, q.put("state", "running").put("accountGrantRun", "accepted"))
        assertFalse(SignInGrants.hasGrant(phone, "queue", site))
        assertTrue(SignInGrants.hasGrant(phone, "queue", "other.example"))

        VideoWork.save(phone, q.put("state", "undoing"))
        assertFalse(SignInGrants.hasGrant(phone, "queue", "other.example"))
    }

    @Test fun explicitAccountRetryCanReactivateParkedConsent() {
        legacyGrant("queue", site)
        SignInGrants.parkQueue(phone, "queue")
        SignInGrants.prepareQueue(phone, "queue", previousRun = null, run = "new", sites = setOf(site))
        assertFalse(SignInGrants.hasGrant(phone, "queue", site))
        val q = checkNotNull(VideoWork.load(phone, "queue"))
        VideoWork.save(phone, q.put("accountGrantRun", "new"))
        assertTrue(SignInGrants.hasGrant(phone, "queue", site))
    }


    @Test fun inheritedReadProofMustStillBeCurrentAtTheCookieFileCheck() {
        val proof = Need.Handoff(SignInGrants.postGeneration(), SignInFiles.readCacheGeneration())
        assertTrue(SignInGrants.allows(phone, site, proof))
        SignInFiles.invalidateReadGeneration()
        assertFalse(SignInGrants.allows(phone, site, proof))
        assertFalse(SignInGrants.allows(phone, site, Need.Handoff("old-post")))
        assertTrue(SignInGrants.allows(phone, site, Need.Explicit))
    }

    @Test fun privatePostGrantRequiresTheReadSiteAndSurvivesOnlyUntilRevocation() {
        val generation = SignInGrants.postGeneration()
        val post = mapOf("signIn" to "auto", "pageUrl" to "https://example.com/photo")
        val j = JSONObject().put("url", post["pageUrl"]).put("explicitAccount", true).put("noSession", true)
            .put("postGeneration", generation).put("postReadSite", site)
        // The card may no longer show a next-time question for a listed or declined site.
        val card = VideoJobs.postQueueSpec(post, post.getValue("pageUrl"), true, site, generation)
        assertEquals(site, card["usedSite"])
        assertEquals(true, card["noSite"])
        assertEquals(generation, card["postGeneration"])
        val implicit = VideoJobs.postQueueSpec(post, post.getValue("pageUrl"), true, null, null)
        assertEquals("off", implicit["signIn"])
        assertFalse(implicit.containsKey("useAccount"))
        assertEquals(post, VideoJobs.postQueueSpec(post, post.getValue("pageUrl"), false, null, null))
        assertEquals("off", VideoJobs.postQueueSpec(post, "https://other.example/", true, site, generation)["signIn"])
        val spec = VideoJobs.privateJobPost(j, post)
        assertEquals(card, spec)
        assertEquals(site, spec["usedSite"])
        assertEquals(true, spec["useAccount"])
        assertEquals(true, spec["noSite"])
        assertEquals(generation, spec["postGeneration"])
        for (key in listOf("explicitAccount", "postReadSite", "postGeneration")) {
            val old = JSONObject(j.toString()).also { it.remove(key) }
            assertEquals("off", VideoJobs.privateJobPost(old, post)["signIn"])
        }
        assertEquals("off", VideoJobs.privateJobPost(j, post + ("pageUrl" to "https://other.example/photo"))["signIn"])
        assertEquals("off", VideoJobs.privateJobPost(j.put("postReadSite", "other.example"), post)["signIn"])
        SignInGrants.prepareQueue(phone, "job", null, "run", setOf(site), generation)
        assertFalse(SignInGrants.hasGrant(phone, "job", site))
        VideoWork.save(phone, JSONObject().put("id","job").put("kind","queue").put("state","running").put("accountGrantRun","run"))
        assertTrue(SignInGrants.allows(phone, site, Need.Grant("job", grantOnly = true)))
        SignInStore.addSite(phone, "other.example")
        assertTrue(SignInGrants.allows(phone, "other.example", Need.Grant("job")))
        assertFalse(SignInGrants.allows(phone, "other.example", Need.Grant("job", grantOnly = true)))
        assertFalse(SignInGrants.allows(phone, site, Need.Grant("other")))
        assertFalse(SignInGrants.allows(phone, site, Need.Listed))
        SignInGrants.revoke(phone, site)
        assertFalse(SignInGrants.hasGrant(phone, "job", site))
        assertEquals("off", VideoJobs.readMode(j))
        assertTrue(runCatching { SignInGrants.prepareQueue(phone, "card", null, "run", setOf(site), card["postGeneration"] as String) }.isFailure)
        assertTrue(runCatching { SignInGrants.prepareQueue(phone, "job", null, "run", setOf(site), generation) }.isFailure)
        assertFalse(SignInGrants.hasGrant(phone, "job", site))
    }
}
