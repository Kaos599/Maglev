package com.maglev.engine.browser.passwords

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PasswordChargeTest {
    private val phone = InCharge.PHONE
    private val maglev = InCharge.MAGLEV

    @Test fun untilThePersonPicksThePhonesAppIsInChargeWhenThereIsOne() {
        assertEquals(phone, ChargeRules.inCharge(null, PhoneApp.SET))
        assertEquals(maglev, ChargeRules.inCharge(null, PhoneApp.NONE))
    }

    @Test fun noAnswerFromAndroidKeepsMaglevQuiet() {
        assertEquals(phone, ChargeRules.inCharge(null, PhoneApp.UNKNOWN))
        assertEquals(maglev, ChargeRules.inCharge(maglev, PhoneApp.UNKNOWN))
        assertTrue(ChargeRules.phoneAppSet(PhoneApp.UNKNOWN))
    }

    @Test fun aPickStaysWhateverThePhoneHas() {
        for (app in listOf(PhoneApp.SET, PhoneApp.NONE, PhoneApp.UNKNOWN)) {
            assertEquals(phone, ChargeRules.inCharge(phone, app))
            assertEquals(maglev, ChargeRules.inCharge(maglev, app))
        }
    }

    @Test fun aPhoneThatCannotHaveAPasswordAppLeavesItToMaglev() {
        for (chosen in listOf(null, phone, maglev)) assertEquals(maglev, ChargeRules.inCharge(chosen, PhoneApp.UNSUPPORTED))
        assertFalse(ChargeRules.phoneAppSet(PhoneApp.UNSUPPORTED))
    }

    @Test fun onlyTheTwoNamesAreAChoice() {
        assertEquals(phone, InCharge.of("phone"))
        assertEquals(maglev, InCharge.of("maglev"))
        for (other in listOf(null, "", "Maglev", "bitwarden")) assertNull(InCharge.of(other))
    }

    @Test fun androidIsToldNothingBeforeAPageOrWhileMaglevIsInCharge() {
        val page = PagePasswords()
        assertTrue(page.silent)
        page.started(phone)
        assertFalse(page.silent)
        page.started(maglev)
        assertTrue(page.silent)
    }

    @Test fun aNewChoiceClosesWhatIsOpenAndCountsFromTheNextPage() {
        val page = PagePasswords()
        assertFalse("nothing is open before the first page", page.chosen(maglev))
        page.started(phone)
        assertTrue(page.chosen(maglev))
        assertFalse("the page on screen keeps its app", page.silent)
        assertFalse("picked back before a page loaded", page.chosen(phone))
        page.started(maglev)
        assertTrue(page.silent)
    }
}
