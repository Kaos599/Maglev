package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.util.Json
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Which tabs show and in what order: the Kotlin side of components/tabs/tabPrefs.ts and
 * tabPrefsStore.ts, over the same saved payload (`maglev.tabs.prefs.v1`). UI only: the engine
 * never sees it.
 *
 * Ids are the route names under app/(tabs). Transfers and Settings are always shown. The
 * Assistant tab also needs Settings › Assistant to be on; this list only says where it sits.
 */
internal enum class TabId(val wire: String) {
    INDEX("index"),
    SEARCH("search"),
    FEEDS("feeds"),
    SETTINGS("settings"),
    ASSISTANT("assistant"),
    BROWSE("browse"),
    ;

    companion object {
        fun fromWire(value: String?): TabId? = entries.firstOrNull { it.wire == value }
    }
}

/** Every tab, in the order ids were added. A stored payload that misses one gets it appended. */
internal val TAB_IDS: List<TabId> = TabId.entries

/** Tabs that cannot be hidden. */
internal val LOCKED_TABS: Set<TabId> = setOf(TabId.INDEX, TabId.SETTINGS)

private val DEFAULT_ORDER: List<TabId> =
    listOf(TabId.INDEX, TabId.SEARCH, TabId.BROWSE, TabId.SETTINGS, TabId.ASSISTANT, TabId.FEEDS)

/** Off on a new install. */
private val HIDDEN_BY_DEFAULT: List<TabId> = listOf(TabId.FEEDS)

/** utils/prefs/assistant.ts ASSISTANT_PREFS_KEY: the Assistant's own saved prefs. */
internal const val ASSISTANT_PREFS_KEY = "maglev.assistant.prefs.v1"

/** Whether the Assistant exists in this build, from the one saved prefs payload that decides it. */
internal fun assistantEnabled(context: Context): Boolean =
    try {
        val parsed = Json.parseObject(KvStore.get(context, ASSISTANT_PREFS_KEY))
        parsed["enabled"] as? Boolean ?: false
    } catch (_: Exception) {
        false
    }

internal data class TabPrefs(
    /** Every tab id, in bar order (hidden ones keep their place). */
    val order: List<TabId>,
    /** Tabs the person turned off. */
    val hidden: List<TabId>,
)

internal fun defaultTabPrefs(): TabPrefs = TabPrefs(DEFAULT_ORDER, HIDDEN_BY_DEFAULT)

/** Tolerant parse, as normaliseTabPrefs: missing prefs give defaults, unknown ids are dropped, new ids are appended. */
internal fun normalizeTabPrefs(raw: Map<String, Any?>?): TabPrefs {
    val order = raw?.get("order")
    val hidden = raw?.get("hidden")
    // Nothing saved: a new install, so the new-install bar.
    if (order !is List<*> && hidden !is List<*>) return defaultTabPrefs()
    val storedOrder = (order as? List<*>)?.mapNotNull { TabId.fromWire(it as? String) }?.distinct().orEmpty()
    val nextOrder = storedOrder + TAB_IDS.filter { it !in storedOrder }
    val storedHidden = (hidden as? List<*>)?.mapNotNull { TabId.fromWire(it as? String) }
    val nextHidden = (storedHidden ?: emptyList()).distinct().filter { it !in LOCKED_TABS }
    return TabPrefs(nextOrder, nextHidden)
}

/**
 * The one-time step for installs that saved prefs before the Browser tab was offered: show it
 * right after Feeds (or right before Settings when Feeds does not come before Settings). A
 * Browser the person already turned on stays where it is. The caller records that this ran.
 */
internal fun migrateTabPrefs(prefs: TabPrefs): TabPrefs {
    if (TabId.BROWSE !in prefs.hidden) return prefs
    val rest = prefs.order.filter { it != TabId.BROWSE }.toMutableList()
    val feeds = rest.indexOf(TabId.FEEDS)
    val settings = rest.indexOf(TabId.SETTINGS)
    val at =
        when {
            feeds >= 0 && settings >= 0 && feeds < settings -> feeds + 1
            settings >= 0 -> settings
            else -> rest.size
        }
    rest.add(at, TabId.BROWSE)
    return TabPrefs(rest, prefs.hidden.filter { it != TabId.BROWSE })
}

internal fun setTabShown(prefs: TabPrefs, id: TabId, shown: Boolean): TabPrefs {
    if (id in LOCKED_TABS) return prefs
    val hidden = if (shown) prefs.hidden.filter { it != id } else (prefs.hidden + id).distinct()
    return TabPrefs(prefs.order, hidden)
}

/** Swap a tab with its neighbour. [listed] limits the neighbours to rows the screen shows. */
internal fun moveTab(prefs: TabPrefs, id: TabId, up: Boolean, listed: List<TabId>? = null): TabPrefs {
    val rows = prefs.order.filter { listed == null || it in listed }
    val at = rows.indexOf(id)
    val other = rows.getOrNull(if (up) at - 1 else at + 1)
    if (at < 0 || other == null) return prefs
    val order = prefs.order.toMutableList()
    val a = order.indexOf(id)
    val b = order.indexOf(other)
    order[a] = other
    order[b] = id
    return TabPrefs(order, prefs.hidden)
}

/** A copy of [list] with the item at [from] moved to [to]. Out-of-range or equal indices return a plain copy. */
internal fun <T> moveItem(list: List<T>, from: Int, to: Int): List<T> {
    val out = list.toMutableList()
    if (from == to || from < 0 || to < 0 || from >= out.size || to >= out.size) return out
    val item = out.removeAt(from)
    out.add(to, item)
    return out
}

/**
 * Drag and drop: move the listed row at [from] to listed row index [to]. Tabs that are not
 * listed (Assistant while it is off) keep their slots in the saved order.
 */
internal fun reorderTabs(prefs: TabPrefs, listed: List<TabId>, from: Int, to: Int): TabPrefs {
    val rows = prefs.order.filter { it in listed }
    if (from == to || from < 0 || to < 0 || from >= rows.size || to >= rows.size) return prefs
    val next = moveItem(rows, from, to)
    var at = 0
    val order = prefs.order.map { if (it in listed) next[at++] else it }
    return TabPrefs(order, prefs.hidden)
}

/** The tabs on the bar, in order. Never an empty bar. */
internal fun visibleTabs(prefs: TabPrefs, assistantEnabled: Boolean): List<TabId> {
    val shown = prefs.order.filter { it !in prefs.hidden && (it != TabId.ASSISTANT || assistantEnabled) }
    return LOCKED_TABS.fold(shown) { acc, id -> if (id in acc) acc else acc + id }
}

/**
 * [all] in the saved tab order: the same list the tab bar draws. [tabOf] names the tab an item
 * belongs to (null for something that is not a tab). Items whose tab is hidden, or the
 * Assistant's while it is off, are left out; nothing else is added.
 */
internal fun <T> orderedTabs(all: List<T>, tabOf: (T) -> TabId?, prefs: TabPrefs, assistantEnabled: Boolean): List<T> {
    val byId = all.mapNotNull { item -> tabOf(item)?.let { it to item } }.toMap()
    return visibleTabs(prefs, assistantEnabled).mapNotNull { byId[it] }
}

/**
 * The saved tab prefs, through the same kv keys the React Native store writes. A read that
 * fails gives the defaults for this session; a write that fails keeps the new value in memory.
 */
internal class TabPrefsStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit,
) {
    private val _prefs = MutableStateFlow(load())
    val prefs: StateFlow<TabPrefs> = _prefs.asStateFlow()

    private fun load(): TabPrefs {
        val parsed =
            try {
                val raw = read(PREFS_KEY)
                if (raw.isNullOrBlank()) null else Json.parseObject(raw).takeIf { it["ok"] != false }
            } catch (_: Exception) {
                null
            }
        return try {
            val migrated = read(MIGRATED_KEY) == "1"
            val value = if (parsed != null && !migrated) migrateTabPrefs(normalizeTabPrefs(parsed)) else normalizeTabPrefs(parsed)
            if (!migrated) {
                if (parsed != null) write(PREFS_KEY, Json.toJson(prefsJson(value)))
                write(MIGRATED_KEY, "1")
            }
            value
        } catch (_: Exception) {
            normalizeTabPrefs(parsed)
        }
    }

    /** Re-reads the saved prefs, for a foreground after another writer changed them. */
    fun reload() {
        _prefs.value = load()
    }

    fun update(transform: (TabPrefs) -> TabPrefs) {
        val next = normalizeTabPrefs(prefsJson(transform(_prefs.value)))
        _prefs.value = next
        try {
            write(PREFS_KEY, Json.toJson(prefsJson(next)))
            write(MIGRATED_KEY, "1")
        } catch (_: Exception) {
            // Kept in memory only.
        }
    }

    private fun prefsJson(prefs: TabPrefs): Map<String, Any?> =
        linkedMapOf("order" to prefs.order.map { it.wire }, "hidden" to prefs.hidden.map { it.wire })

    companion object {
        internal const val PREFS_KEY = "maglev.tabs.prefs.v1"

        /** Set once the Browser-tab step has run, so a Browser hidden later stays hidden. */
        internal const val MIGRATED_KEY = "maglev.tabs.browserShown.v1"

        fun open(context: Context): TabPrefsStore {
            val app = context.applicationContext
            return TabPrefsStore({ key -> KvStore.get(app, key) }, { key, value -> KvStore.set(app, key, value) })
        }
    }
}
