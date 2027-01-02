package com.maglev.engine

import com.maglev.engine.network.NetworkUpdates
import com.maglev.engine.network.NetworkLink
import com.maglev.engine.network.NetworkRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NetworkRulesTest {
    private val wifi = NetworkLink(monitoring = true, connected = true, unmeteredLink = true)
    private val lost = NetworkLink(monitoring = true)
    private val meteredVpn = wifi.copy(unmeteredLink = false, vpn = true)
    private val portal = wifi.copy(captivePortal = true)
    private val flags = listOf(false, true)

    @Test fun callbackWinsEvenWhenTheInitialQueryReturnsLast() {
        for (newer in listOf(meteredVpn, portal, lost)) {
            for (initialFirst in flags) {
                val updates = NetworkUpdates()
                val published = mutableListOf<NetworkLink>()
                if (initialFirst) updates.initial { published.add(wifi) }
                updates.changed { published.add(newer) }
                if (!initialFirst) updates.initial { published.add(wifi) }
                assertEquals(if (initialFirst) listOf(wifi, newer) else listOf(newer), published)
                updates.changed { published.add(wifi) }
                assertEquals(wifi, published.last())
            }
        }
    }

    @Test fun theSeedingRuleDoesNotHoldBackALinksRetry() {
        val answers = mutableMapOf<String, Boolean?>()
        NetworkRules(meteredVpn, wifiOnly = false, vpnOnly = false, seedOnMobileData = false).applyTo(scheduleBlocked = false) { tag, allowed ->
            answers[tag] = allowed
            true
        }
        assertEquals(false, answers["seed_metered"])
        assertEquals(false, NetworkRules.holdsLinks(answers))
        assertEquals(false, NetworkRules.holdsLinks(answers + ("seed_metered" to null)))
        for (tag in answers.keys - "seed_metered") {
            assertTrue(tag, NetworkRules.holdsLinks(answers + (tag to false)))
            assertTrue("$tag unconfirmed", NetworkRules.holdsLinks(answers + (tag to null)))
        }
    }

    /** Each callback represents a possible Rust tick, including forced replays. */
    private fun transition(old: Set<String>, rules: NetworkRules, expected: Set<String>) {
        val held = old.toMutableSet()
        val seen = mutableSetOf<String>()
        val mustStayPaused = (old - "seed_metered").isNotEmpty() && (expected - "seed_metered").isNotEmpty()
        rules.applyTo { tag, allowed ->
            assertTrue("duplicate $tag", seen.add(tag))
            if (allowed && tag in held) {
                assertTrue("releasing $tag with $held before $expected", held.containsAll(expected))
                held.remove(tag)
            } else if (!allowed) held.add(tag)
            if (mustStayPaused) assertTrue("link admitted after $tag", (held - "seed_metered").isNotEmpty())
            true
        }
        assertEquals(expected, held)
        assertTrue("missing storage verdict", "storage_full" in seen)
        assertEquals(8, seen.size)
    }

    @Test fun meteredVpnToWifiWithoutVpn() {
        val held = setOf("wifi_only", "seed_metered")
        transition(emptySet(), NetworkRules(meteredVpn, true, true, false), held)
        transition(held, NetworkRules(wifi, true, true, false), setOf("vpn_required"))
    }

    @Test fun portalToLoss() {
        val held = setOf("network_unvalidated")
        transition(emptySet(), NetworkRules(portal.copy(vpn = true), false, false, false), held)
        transition(held, NetworkRules(lost, false, false, false), setOf("offline"))
        transition(setOf("offline"), NetworkRules(wifi, false, false, false), emptySet())
    }

    @Test fun failedHoldKeepsOldRules() {
        val sent = mutableListOf<String>()
        NetworkRules(portal, true, true, false).applyTo { tag, allowed ->
            assertTrue("released $tag after failure", !allowed)
            sent.add(tag)
            tag != "vpn_required"
        }
        assertEquals(listOf("vpn_required", "network_unvalidated"), sent)
    }

    @Test fun allNetworkAndPreferenceChanges() {
        val cases = buildList<Pair<NetworkRules, Set<String>>> {
            for (w in flags) for (v in flags) for (seed in flags) {
                fun addCase(link: NetworkLink, vararg tags: String?) {
                    add(NetworkRules(link, w, v, seed) to tags.filterNotNull().toSet())
                }
                val noVpn = if (v) "vpn_required" else null
                addCase(NetworkLink(), noVpn)
                addCase(lost, "offline", noVpn, if (w) "wifi_only" else null)
                for (metered in flags) for (vpn in flags) for (signIn in flags) {
                    val link = wifi.copy(unmeteredLink = !metered, vpn = vpn, captivePortal = signIn)
                    addCase(link, if (vpn) null else noVpn, if (signIn) "network_unvalidated" else null,
                        if (w && metered) "wifi_only" else null, if (!seed && metered) "seed_metered" else null)
                }
            }
        }
        for ((_, old) in cases) for ((rules, expected) in cases) transition(old, rules, expected)
    }

    @Test fun reconnectInstallsDeviceHoldsBeforeOfflineLifts() {
        for (tag in listOf("battery", "charging_only", "storage_full", "schedule")) {
            val held = mutableSetOf("offline")
            NetworkRules(wifi, false, false, true).applyTo(
                batteryBlocked = tag == "battery", chargingBlocked = tag == "charging_only",
                storageBlocked = tag == "storage_full", scheduleBlocked = tag == "schedule",
            ) { reason, allowed ->
                if (allowed) held.remove(reason) else held.add(reason)
                assertTrue("gap before $tag", held.isNotEmpty())
                true
            }
            assertEquals(setOf(tag), held)
        }
    }

    @Test fun startupRetriesAfterFailedInstallationAndWaitsForStop() {
        val held = mutableSetOf("startup")
        fun pass(fail: String?, stop: Boolean): Boolean =
            NetworkRules(portal, false, false, true).applyTo(
                batteryBlocked = true, chargingBlocked = true, storageBlocked = true, scheduleBlocked = true,
                startupTag = if (stop) null else "startup",
            ) { tag, allowed ->
                if (allowed) held.remove(tag) else if (tag != fail) held.add(tag)
                tag != fail
            }
        for (tag in listOf("network_unvalidated", "battery", "charging_only", "storage_full", "schedule")) {
            held.clear()
            held.add("startup")
            assertTrue(!pass(tag, false))
            assertTrue("failed $tag", "startup" in held)
            assertTrue(pass(null, true))
            assertTrue("startup" in held)
            assertTrue(pass(null, false))
            assertTrue("startup" !in held && tag in held)
        }
    }

    @Test fun retryReconcilesPersistedStorageEvenWithoutANewStorageEvent() {
        for (stop in flags) for (offline in flags) for (storage in flags) {
            val held = mutableSetOf("startup")
            if (offline) held.add("offline")
            if (storage) held.add("storage_full")
            val rules = NetworkRules(wifi, false, false, true)
            fun pass(fail: Boolean, waiting: Boolean) = rules.applyTo(
                batteryBlocked = true, startupTag = if (waiting) null else "startup",
            ) { tag, allowed ->
                if (fail && tag == "battery") return@applyTo false
                if (allowed) {
                    assertTrue("released $tag before battery", "battery" in held)
                    held.remove(tag)
                } else held.add(tag)
                true
            }
            assertTrue(!pass(true, stop))
            assertEquals(storage, "storage_full" in held)
            assertTrue(pass(false, stop))
            assertEquals(if (stop) setOf("startup", "battery") else setOf("battery"), held)
            if (stop) assertTrue(pass(false, false))
            assertEquals(setOf("battery"), held)
        }
    }
}
