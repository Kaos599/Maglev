package com.maglev.engine.ui.screens.tips

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import kotlin.math.abs

/**
 * The deck's rules, a 1:1 port of components/tips/tipsLogic.ts: which cards a person can see,
 * how topics cycle, what a swipe commits to, and the one remembered position.
 */

/**
 * Whether the video-site feature is in this build. It is, since the feature merged; kept as one
 * switch so the cards that need it can be hidden again if it is ever pulled.
 */
internal const val VIDEO_SITES_AVAILABLE = true

/** A topic and its visible cards. Topics with no visible card are dropped. */
internal data class DeckTopic(val id: TipTopicId, val tips: List<Tip>)

internal fun deckTopics(videoSitesAvailable: Boolean = VIDEO_SITES_AVAILABLE): List<DeckTopic> {
    val tips = TIPS.filter { !it.needsVideoSites || videoSitesAvailable }
    return TIP_TOPICS.mapNotNull { topic ->
        val ofTopic = tips.filter { it.topic == topic }
        if (ofTopic.isEmpty()) null else DeckTopic(topic, ofTopic)
    }
}

/** The topic after [id], wrapping from the last back to the first. */
internal fun nextTopic(topics: List<DeckTopic>, id: TipTopicId): DeckTopic {
    val index = topics.indexOfFirst { it.id == id }
    return topics[(index + 1) % topics.size]
}

/**
 * What a swipe does: 1 next card, -1 previous card, 0 stay. A fling or more than 30% of the
 * width commits. The values match the TypeScript union.
 */
internal fun swipeDirection(dx: Float, vx: Float, width: Float, canPrev: Boolean, canNext: Boolean): Int {
    val far = width > 0f && abs(dx) > width * 0.3f
    val fast = abs(vx) > 800f
    if (!far && !(fast && abs(dx) > 12f)) return 0
    if (dx < 0f) return if (canNext) 1 else 0
    return if (canPrev) -1 else 0
}

/** Remembered topic and card. */
internal data class TipsPosition(val topic: TipTopicId, val index: Int)

/**
 * Reads and writes the remembered position in the app's key-value store. A convenience only:
 * any trouble reading it means the first topic, first card.
 */
internal class TipsPositionStore(private val context: Context) {
    fun read(): TipsPosition? =
        try {
            val raw = KvStore.get(context, LAST_KEY) ?: return null
            val parts = raw.split(':')
            val topic = TipTopicId.fromWire(parts.getOrNull(0))
            val index = parts.getOrNull(1)?.toIntOrNull()
            if (topic == null || index == null || index < 0) null else TipsPosition(topic, index)
        } catch (_: Exception) {
            null
        }

    fun save(position: TipsPosition) {
        try {
            KvStore.set(context, LAST_KEY, "${position.topic.wire}:${position.index}")
        } catch (_: Exception) {
            // Not worth failing a swipe over.
        }
    }

    private companion object {
        const val LAST_KEY = "maglev.tips.last.v1"
    }
}
