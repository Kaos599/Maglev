package com.maglev.engine.debrid

import com.maglev.engine.WithEnglishTexts
import org.junit.Assert.assertEquals
import org.junit.Test

class DebridAlertsTest : WithEnglishTexts() {
    private fun textOf(vararg fields: Pair<String, Any?>): String =
        DebridAlerts.plan(emptyMap(), listOf(mapOf("id" to "j", "name" to "n", *fields)), announce = true).post.single().text

    @Test fun aTorrentThatIsOnTheAccountIsNotCalledMissing() {
        assertEquals("AllDebrid has this, but it isn't ready yet", textOf("service" to "alldebrid", "phase" to "ask", "on_service" to true))
        assertEquals("TorBox doesn't have this yet", textOf("service" to "torbox", "phase" to "ask", "on_service" to false))
    }

    @Test fun aUsedAllowanceIsNotCalledAFullAccount() {
        fun stopped(code: String) = textOf("service" to "torbox", "phase" to "limit", "error" to mapOf("code" to code))
        assertEquals("You've used today's TorBox download allowance", stopped("DEBRID_QUOTA"))
        assertEquals("Your TorBox account is full", stopped("DEBRID_LIMIT"))
    }

    @Test fun aJobOfAnUnknownAccountDoesNotBlameTheService() {
        fun failed(code: String) = textOf("service" to "torbox", "phase" to "failed", "error" to mapOf("code" to code))
        assertEquals("Maglev can't tell which TorBox account this was sent with", failed("DEBRID_ACCOUNT_UNKNOWN"))
        assertEquals("This was sent with another TorBox account", failed("DEBRID_OTHER_ACCOUNT"))
        assertEquals("TorBox couldn't fetch this", failed("DEBRID_FAILED"))
    }
}
