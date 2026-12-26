package com.maglev.engine.browser.passwords.file

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class FileAddressesTest {
    private fun site(raw: String): String? = (FileAddresses.read(raw) as? FileAddress.Site)?.origin

    private fun refused(raw: String): FileAddress.Refused {
        val read = FileAddresses.read(raw)
        assertTrue(raw, read is FileAddress.Refused)
        return read as FileAddress.Refused
    }

    @Test fun onlySchemeHostAndPortAreKept() {
        assertEquals("https://shop.example", site("https://shop.example/login?next=/a#b"))
        assertEquals("https://shop.example", site("  HTTPS://Shop.Example:443/ "))
        assertEquals("https://shop.example:8443", site("https://shop.example:8443"))
        assertEquals("https://my_app.shop.example", site("https://my_app.shop.example/"))
        assertEquals("https://192.168.1.4", site("https://192.168.1.4/"))
        assertEquals("https://[fd00::1]:8443", site("https://[fd00::1]:8443/"))
    }

    @Test fun aBareHostNameIsTakenAsHttps() {
        assertEquals("https://shop.example", site("shop.example"))
        assertEquals("https://shop.example", site("shop.example/login?u=https://other.example"))
        assertEquals(LeftOutReason.NOT_A_SITE, refused("Shop").reason)
        val router = refused("192.168.1.1")
        assertEquals(LeftOutReason.HTTP, router.reason)
        assertEquals("http://192.168.1.1", router.label)
    }

    @Test fun plainHttpIsLeftOutAndNamed() {
        val nas = refused("http://nas.example:8080/share?token=abc")
        assertEquals(LeftOutReason.HTTP, nas.reason)
        assertEquals("http://nas.example:8080", nas.label)
        val withName = refused("http://anna:secret@nas.example/")
        assertEquals(LeftOutReason.HTTP, withName.reason)
        assertEquals("", withName.label)
    }

    @Test fun appsAreLeftOutAndNamed() {
        for (raw in listOf("android://c2lnbmF0dXJl==@com.example.shop/", "androidapp://com.example.shop", "iosapp://com.example.shop")) {
            val app = refused(raw)
            assertEquals(raw, LeftOutReason.APP, app.reason)
            assertEquals(raw, "com.example.shop", app.label)
        }
    }

    @Test fun whatNoBrowserWouldOpenIsNotASite() {
        for (raw in listOf("chrome://FirefoxAccounts", "ftp://files.example/", "javascript:alert(1)", "about:blank",
            "mailto:anna@shop.example", "https://", "https:///path", "https://shop.example:0/", "https://shop.example:99999/",
            "https://shop.example:8o/", "https://shop example/", "https://anna@shop.example/",
            "https://good.example\\@evil.example/", "https://.*\\.shop\\.example/", "https://shop%2eexample/", "https://[fd00::1",
            "https://[nonsense]/", "https://a..example/", "https://" + "a".repeat(300) + ".example/")) {
            val read = refused(raw)
            assertEquals(raw, LeftOutReason.NOT_A_SITE, read.reason)
            assertEquals(raw, "", read.label)
        }
        assertEquals(LeftOutReason.NO_ADDRESS, refused("  ").reason)
    }

    @Test fun internationalNamesAreWrittenAsTheBrowserWritesThem() {
        assertEquals("https://xn--mnchen-3ya.example", site("https://München.example/"))
        // The older rules turn the sharp s into ss, which is another site.
        assertEquals(LeftOutReason.NOT_A_SITE, refused("https://faß.example/").reason)
    }

    @Test fun oneCellCanHoldSeveralAddresses() {
        assertEquals(listOf("https://a.example/", "https://b.example"), FileAddresses.split("https://a.example/,https://b.example"))
        assertEquals(listOf("a.example", "b.example"), FileAddresses.split("a.example,b.example"))
        assertEquals(listOf("https://a.example", "b.example"), FileAddresses.split("https://a.example,b.example"))
        assertEquals(listOf("https://a.example/?ids=1,2"), FileAddresses.split("https://a.example/?ids=1,2"))
        assertEquals(emptyList<String>(), FileAddresses.split(" "))
    }

    @Test fun withAndWithoutWwwIsOneSite() {
        assertEquals(FileAddresses.siteKey("https://shop.example"), FileAddresses.siteKey("https://www.shop.example"))
        for (other in listOf("https://login.shop.example", "https://www.shop.example:8443", "https://www2.shop.example")) {
            assertNotEquals(FileAddresses.siteKey("https://shop.example"), FileAddresses.siteKey(other))
        }
        // A site that is itself called www stays what it is.
        assertEquals("https://www.example", FileAddresses.siteKey("https://www.example"))
    }
}
