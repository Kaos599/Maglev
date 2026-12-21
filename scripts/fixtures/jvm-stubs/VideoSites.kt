package com.maglev.engine.videosites

/**
 * Test-only stand-in for the one VideoSites member VideoSiteInfo.kt names in code, so it compiles
 * off-device. scripts/test-compose-download-options-jvm.js includes this file instead of the real
 * VideoSites; the app always uses the real one.
 */
object VideoSites {
    const val READ_WITH_ACCOUNT = "maglev_read_with_account"
}
