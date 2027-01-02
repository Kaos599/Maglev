package com.maglev.engine.service

import com.maglev.engine.R
import com.maglev.engine.quantity
import com.maglev.engine.text

enum class TileUiState { ACTIVE, INACTIVE }

enum class TileTap { PAUSE_ALL, RESUME_ALL, OPEN_APP }

/** What the Quick Settings tile shows and does for a [TransferSummary]. Pure, no Android types. */
data class TileModel(val state: TileUiState, val subtitle: String, val tapAction: TileTap) {
    companion object {
        /** A null summary means the engine is not running. */
        fun from(s: TransferSummary?): TileModel {
            if (s == null) return TileModel(TileUiState.INACTIVE, text(R.string.maglev_notice_tile_no_transfers), TileTap.OPEN_APP)
            if (s.busy > 0) {
                val subtitle = when {
                    s.downloading > 0 -> quantity(R.plurals.maglev_notice_tile_downloading, s.downloading, s.downloading, SpeedText.format(s.downBps))
                    s.seeding > 0 -> quantity(R.plurals.maglev_notice_tile_seeding, s.seeding, s.seeding)
                    s.streaming && s.initializing == 0 && s.checking == 0 && s.queued == 0 -> text(R.string.maglev_notice_tile_streaming)
                    s.lookingForInfo -> text(R.string.maglev_notice_tile_looking)
                    s.checking > 0 -> text(R.string.maglev_notice_tile_checking)
                    else -> text(R.string.maglev_notice_waiting_for_slot)
                }
                return TileModel(TileUiState.ACTIVE, subtitle, TileTap.PAUSE_ALL)
            }
            val paused = s.pausedByUser + s.pausedByRules + s.pausedBySchedule
            // Rows added with Add to queue start in the app only, so the tile opens it instead of offering Resume all.
            if (paused == 0 && s.notStarted > 0) return TileModel(TileUiState.INACTIVE, quantity(R.plurals.maglev_notice_tile_not_started, s.notStarted, s.notStarted), TileTap.OPEN_APP)
            if (paused == 0) return TileModel(TileUiState.INACTIVE, text(R.string.maglev_notice_tile_no_transfers), TileTap.OPEN_APP)
            val subtitle = when {
                s.pausedByUser == 0 && s.pausedByRules > 0 -> when (s.ruleReason) {
                    "battery" -> text(R.string.maglev_notice_tile_low_battery)
                    "charging_only" -> text(R.string.maglev_notice_tile_waiting_for_charger)
                    "network_unvalidated" -> text(R.string.maglev_notice_child_waiting_internet)
                    "vpn_required" -> text(R.string.maglev_notice_child_waiting_vpn)
                    "seed_metered" -> text(R.string.maglev_notice_tile_seeding_wifi)
                    StorageHealth.ACCESS_OFF -> text(R.string.maglev_notice_tile_needs_access)
                    else -> text(R.string.maglev_notice_child_waiting_wifi)
                }
                s.pausedByUser == 0 && s.pausedBySchedule > 0 -> text(R.string.maglev_notice_scheduled_pause)
                else -> text(R.string.maglev_notice_paused)
            }
            return TileModel(TileUiState.INACTIVE, subtitle, TileTap.RESUME_ALL)
        }
    }
}
