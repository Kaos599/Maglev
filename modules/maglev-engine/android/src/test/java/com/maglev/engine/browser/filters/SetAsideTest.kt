package com.maglev.engine.browser.filters

import com.maglev.engine.browser.filters.SetAside.Aside
import com.maglev.engine.browser.filters.SetAside.Phone
import com.maglev.engine.browser.filters.SetAside.Tries
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SetAsideTest {
    private val hour = 60 * 60 * 1000L
    private val day = 24 * hour
    private val now = 20_000 * day
    private val fine = Phone(mayStop = false, batteryLow = false, blocked = false, mayDownload = true)

    private fun aside(id: String, tries: Tries? = null, rules: Int? = 1000, asked: Boolean = false) = Aside(id, tries, rules, asked)

    private fun next(vararg lists: Aside, phone: Phone = fine, at: Long = now) = SetAside.next(lists.toList(), at, phone)

    @Test fun listsGoTogetherUntilTheyFailedTwice() {
        assertEquals(setOf("a", "b"), next(aside("a"), aside("b")))
        val once = SetAside.counted(null, now)
        assertEquals(setOf("a", "b"), next(aside("a", once), aside("b", once)))
        assertEquals(emptySet<String>(), next())
    }

    @Test fun afterTwoFailuresTheyGoOneAtATime() {
        val twice = SetAside.counted(SetAside.counted(null, now), now)
        // Nothing before the wait is over, then the one likeliest to fit.
        assertEquals(emptySet<String>(), next(aside("big", twice, 200_000), aside("small", twice, 900)))
        assertEquals(setOf("small"), next(aside("big", twice, 200_000), aside("small", twice, 900), at = now + day))
        // One list with two failures is enough: nobody knows whether the others were the cause.
        assertEquals(1, next(aside("big", twice), aside("new"), at = now + day).size)
    }

    @Test fun theOneThatWaitedLongestGoesFirst() {
        assertEquals(setOf("early"), next(aside("late", Tries(2, now - hour), 10), aside("early", Tries(4, now - day), 200_000)))
    }

    @Test fun aListThatFitsComesBackBesideOneThatNeverDoes() {
        // Every process tries what it may, as FilterStore does; a compile with "big" in it always fails.
        var tries = mapOf<String, Tries?>("big" to null, "small" to null, "other" to null)
        val rules = mapOf("big" to 200_000, "small" to 900, "other" to 5000)
        var bigTries = 0
        for (d in 0 until 100) {
            var tried = emptySet<String>()
            while (true) {
                val at = now + d * day
                val job = SetAside.next((tries - tried).map { (id, t) -> aside(id, t, rules[id]) }, at, fine)
                if (job.isEmpty()) break
                tried = tried + job
                if ("big" in job) {
                    bigTries++
                    tries = tries + job.associateWith { SetAside.counted(tries[it], at) }
                } else {
                    tries = tries - job
                }
            }
            if (d == 2) assertEquals(setOf("big"), tries.keys)
        }
        // Days 0, 1, 2, 4, 8, 16, 32, 62 and 92: not a hundred times.
        assertEquals(9, bigTries)
    }

    @Test fun theWaitDoublesUpToThirtyDays() {
        var t: Tries? = null
        val waits = (1..10).map {
            t = SetAside.counted(t, now)
            if (t!!.after == 0L) 0L else (t!!.after - now) / day
        }
        assertEquals(listOf(0L, 1L, 2L, 4L, 8L, 16L, 30L, 30L, 30L, 30L), waits)
        assertEquals(30 * day, SetAside.counted(Tries(5000, 0L), now).after - now)
    }

    @Test fun aListIsDueOnceItsWaitIsOver() {
        assertTrue(SetAside.due(null, now))
        assertFalse(SetAside.due(Tries(2, now + 1), now))
        assertTrue(SetAside.due(Tries(2, now), now))
        // The phone's clock was ahead when the wait was saved: no wait is longer than 30 days.
        assertFalse(SetAside.due(Tries(9, now + 30 * day), now))
        assertTrue(SetAside.due(Tries(9, now + 31 * day), now))
    }

    @Test fun aLowBatteryWaits() {
        assertEquals(emptySet<String>(), next(aside("a"), phone = Phone(mayStop = false, batteryLow = true, blocked = false, mayDownload = true)))
    }

    @Test fun aLostTextIsNotDownloadedWhereMaglevMayNotByItself() {
        val metered = Phone(mayStop = false, batteryLow = false, blocked = false, mayDownload = false)
        assertEquals(setOf("here"), next(aside("here"), aside("lost", rules = null), phone = metered))
        assertEquals(setOf("lost"), next(aside("lost", rules = null)))
    }

    @Test fun updateNowAlwaysTries() {
        val waits = Tries(7, now + 30 * day)
        val worst = Phone(mayStop = false, batteryLow = true, blocked = false, mayDownload = false)
        assertEquals(setOf("a"), next(aside("a", waits, asked = true), phone = worst))
        assertEquals(setOf("a"), next(aside("a", waits, rules = null, asked = true), phone = worst))
        // Wi-Fi only and VPN only still hold for a download, and only for a download.
        val blocked = Phone(mayStop = false, batteryLow = false, blocked = true, mayDownload = false)
        assertEquals(setOf("here"), next(aside("lost", rules = null, asked = true), aside("here", asked = true), phone = blocked))
    }

    @Test fun nothingStartsWhileAndroidMayStopMaglev() {
        val away = Phone(mayStop = true, batteryLow = false, blocked = false, mayDownload = true)
        assertEquals(emptySet<String>(), next(aside("a"), aside("b", asked = true), phone = away))
    }

    @Test fun aCutOffTryIsNotCounted() {
        assertEquals(Tries(0, now + hour), SetAside.cutOff(null, now))
        assertEquals(Tries(1, now + hour), SetAside.cutOff(Tries(1, 0L), now))
        // From then on the lists go one at a time: whoever left may never stay for a compile of all of them.
        val cut = SetAside.cutOff(null, now)
        assertEquals(setOf("small"), next(aside("big", cut, 200_000), aside("small", cut, 900), at = now + hour))
    }

    @Test fun aCutOffTryKeepsALongerWait() {
        // Update now went past the wait of 30 days; leaving during that compile doesn't bring the next one forward.
        val waits = Tries(7, now + 30 * day)
        assertEquals(waits, SetAside.cutOff(waits, now))
        assertEquals(Tries(3, now + hour), SetAside.cutOff(Tries(3, now - day), now))
        // One saved while the phone's clock was ahead is no wait, so the hour holds.
        assertEquals(Tries(3, now + hour), SetAside.cutOff(Tries(3, now + 300 * day), now))
    }

    @Test fun aListThatFitsComesBackWhenEveryVisitIsShort() {
        // Three visits of 90 seconds a day. A compile with "big" in it is cut off every time; "small" alone takes 20.
        var tries = mapOf<String, Tries?>("big" to null, "small" to null)
        val rules = mapOf("big" to 200_000, "small" to 900)
        var backAtVisit = 0
        for (visit in 1..270) {
            val at = now + visit * 8 * hour
            var secondsLeft = 90
            while (secondsLeft > 0) {
                val job = SetAside.next(tries.map { (id, t) -> aside(id, t, rules[id]) }, at, fine)
                if (job.isEmpty()) break
                if ("big" in job) {
                    tries = tries + job.associateWith { SetAside.cutOff(tries[it], at) }
                    secondsLeft = 0
                } else {
                    tries = tries - job
                    secondsLeft -= 20
                    backAtVisit = visit
                }
            }
        }
        assertEquals(setOf("big"), tries.keys)
        assertEquals(2, backAtVisit)
    }

    @Test fun aRefusedListWaitsAtLeastADayAndIsTriedAlone() {
        assertEquals(Tries(2, now + day), SetAside.refused(null, now))
        assertEquals(Tries(2, now + day), SetAside.refused(Tries(1, 0L), now))
        assertEquals(Tries(4, now + 4 * day), SetAside.refused(Tries(4, now), now))
    }
}
