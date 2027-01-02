package com.maglev.engine.service

import com.maglev.engine.WithEnglishTexts
import org.junit.Assert.assertEquals
import org.junit.Test

class DownloadNoticeProgressTest : WithEnglishTexts() {
    private fun item(id: String, phase: DownloadNoticeModel.Phase, done: Long, total: Long) =
        DownloadNoticeModel.Item("d:$id", id, DownloadNoticeModel.Kind.LINK, phase, done, total)

    @Test fun barAndChipShareOnlyTheDownloadingItems() {
        val active = item("a", DownloadNoticeModel.Phase.DOWNLOADING, 25, 100)
        val queued = item("b", DownloadNoticeModel.Phase.QUEUED, 80, 100)
        val notice = DownloadNoticeModel.build(listOf(active, queued), emptySet(), TransferSummary(downloading = 1, queued = 1), emptyList())
        assertEquals(25, notice.barPct)
        assertEquals("25%", notice.chip)
    }

    @Test fun unknownSizesAndQueuedOnlyRemainIndeterminate() {
        val active = item("a", DownloadNoticeModel.Phase.DOWNLOADING, 0, 0)
        val noSize = DownloadNoticeModel.build(listOf(active), emptySet(), TransferSummary(downloading = 1), emptyList())
        assertEquals(-1, noSize.barPct)
        assertEquals(null, noSize.chip)
        val queued = item("b", DownloadNoticeModel.Phase.QUEUED, 25, 100)
        val waiting = DownloadNoticeModel.build(listOf(queued), emptySet(), TransferSummary(queued = 1), emptyList())
        assertEquals(25, waiting.barPct)
        assertEquals(null, waiting.chip)
    }
}
