package com.maglev.engine.browser

import java.net.InetAddress
import java.net.UnknownHostException
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalHostTest {
    private fun lan(h: String?) = LocalHost.isLanHost(h)

    @Test fun privateAndLoopbackV4() {
        for (h in listOf("127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.1.1", "100.64.0.1", "0.0.0.0")) {
            assertTrue(h, lan(h))
        }
    }

    @Test fun publicV4() {
        for (h in listOf("8.8.8.8", "1.1.1.1", "172.15.0.1", "172.32.0.1", "100.63.0.1", "100.128.0.1", "93.184.216.34")) {
            assertFalse(h, lan(h))
        }
    }

    @Test fun shortAndNumericIpForms() {
        assertTrue(lan("127.1"))
        assertTrue(lan("2130706433"))
        assertTrue(lan("0x7f.0.0.1"))
        assertTrue(lan("0177.0.0.1"))
        assertFalse(lan("134744072"))
    }

    @Test fun ipv6Forms() {
        assertTrue(lan("[::1]"))
        assertTrue(lan("::"))
        assertTrue(lan("[fe80::1]"))
        assertTrue(lan("[fd00::1234]"))
        assertTrue(lan("[::ffff:192.168.1.1]"))
        assertTrue(lan("[64:ff9b::c0a8:101]"))
        assertFalse(lan("[2606:4700:4700::1111]"))
        assertFalse(lan("[::ffff:8.8.8.8]"))
    }

    @Test fun lanNames() {
        for (h in listOf("localhost", "LOCALHOST", "a.localhost", "printer.local", "nas", "router.lan", "x.home.arpa", "box.localdomain")) {
            assertTrue(h, lan(h))
        }
    }

    @Test fun publicNames() {
        for (h in listOf("example.com", "a.b.example.org", "sub.example.co.uk")) assertFalse(h, lan(h))
    }

    @Test fun trailingDotAndEmpty() {
        assertTrue(lan("localhost."))
        assertFalse(lan(""))
        assertFalse(lan(null))
    }

    @Test fun isLocalAddressCoversPrivateCgnatUlaMulticastAndReserved() {
        val localIps = listOf(
            "0.0.0.0",
            "127.0.0.1",
            "10.0.0.1",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "224.0.0.1",
            "240.0.0.1",
            "::1",
            "::",
            "fc00::1",
            "fd12:3456::1",
            "fe80::1",
            "ff02::1",
            "64:ff9b::7f00:1",
        )
        for (ip in localIps) {
            assertTrue(ip, LocalHost.isLocalAddress(InetAddress.getByName(ip)))
        }
        val publicIps = listOf("93.184.216.34", "1.1.1.1", "8.8.8.8", "2606:4700:4700::1111")
        for (ip in publicIps) {
            assertFalse(ip, LocalHost.isLocalAddress(InetAddress.getByName(ip)))
        }
    }

    @Test fun resolvesLocallyRejectsDualStackPrivateAndFailures() {
        val pubV4 = InetAddress.getByName("93.184.216.34")
        val pubV6 = InetAddress.getByName("2606:4700:4700::1111")
        val privV4 = InetAddress.getByName("127.0.0.1")
        val ulaV6 = InetAddress.getByName("fd00::1")

        assertFalse(LocalHost.resolvesLocally("public.example") { arrayOf(pubV4, pubV6) })
        assertTrue(LocalHost.resolvesLocally("dualstack.example") { arrayOf(pubV4, ulaV6) })
        assertTrue(LocalHost.resolvesLocally("loopback-alias.example") { arrayOf(privV4) })
        assertTrue(LocalHost.resolvesLocally("empty.example") { emptyArray() })
        assertTrue(LocalHost.resolvesLocally("nxdomain.example") { throw UnknownHostException("nx") })
        assertTrue(LocalHost.resolvesLocally(""))
        assertTrue(LocalHost.resolvesLocally(null))
    }
}
