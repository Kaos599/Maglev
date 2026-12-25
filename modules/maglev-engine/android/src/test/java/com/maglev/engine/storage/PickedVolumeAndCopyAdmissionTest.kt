package com.maglev.engine.storage

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PickedVolumeAndCopyAdmissionTest {
    @Test fun pickedVolumeUsesTheCurrentProfileForPrimaryAndHome() {
        val primary = "/storage/emulated/10"
        assertEquals(primary, StorageManager.pickedVolumeRoot("$primary/Download/Maglev", primary))
        assertEquals(primary, StorageManager.pickedVolumeRoot("$primary/Documents/Archive", primary))
        assertEquals(primary, StorageManager.pickedVolumeRoot(primary, primary))
        assertNull(StorageManager.pickedVolumeRoot("/storage/emulated/0/Download", primary))
    }

    @Test fun pickedCardNeverMeasuresAnAncestorOrAnotherVolume() {
        val primary = "/storage/emulated/10"
        assertEquals("/storage/CARD", StorageManager.pickedVolumeRoot("/storage/CARD/Movies/2026", primary))
        assertNull(StorageManager.pickedVolumeRoot("/storage", primary))
    }

    @Test fun temporaryAndFallbackWritesShowProgressAndKeepTheFullReservation() {
        val shown = mutableListOf<Long>()
        val report = SafStorageManager.copyProgressReporter(mayNeedFallback = true) { display, credit ->
            shown.add(display)
            assertEquals(8L, cardDebt(display, credit))
        }
        val writes = listOf(0L, 6L, 8L, 0L, 6L, 8L)
        for (written in writes) checkNotNull(report)(written)
        assertEquals(writes, shown)
    }

    @Test fun displayedProgressNeverOverridesExplicitAdmissionCredit() {
        assertEquals(8L, cardDebt(written = 6L, admitted = 0L))
        assertEquals(2L, cardDebt(written = 6L, admitted = 6L))
        assertEquals(8L, cardDebt(written = 8L, admitted = 0L))
    }

    @Test fun anUnknownDestinationCannotCreditAKnownVolume() {
        assertEquals(8L, cardDebt(written = 6L, admitted = 6L, targetPath = null))
    }

    @Test fun aSingleDirectCopyCanCreditItsProgress() {
        val report = SafStorageManager.copyProgressReporter(mayNeedFallback = false) { display, credit ->
            assertEquals(6L, display)
            assertEquals(2L, cardDebt(display, credit))
        }
        checkNotNull(report)(6L)
    }

    private fun cardDebt(written: Long, admitted: Long, targetPath: String? = "/storage/CARD/Movies"): Long {
        return Admission.cardOwedFromList(
            mapOf("downloads" to listOf(mapOf(
                "state" to "finished",
                "size" to 8L,
                "folder" to "/data/Staging/.picked/card",
                "copy_target_path" to targetPath,
                "copy_pending" to true,
                "copy_progress" to written / 8.0,
                "copy_admission_progress" to admitted / 8.0,
            ))),
            "/data/Staging",
            "/storage/CARD",
        )
    }
}
