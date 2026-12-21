package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Lines a long name may use before it ends in "…", for a transfer card and for a file
 * list. 0 is the whole name. The Kotlin side of utils/prefs/transfers.ts: the same two
 * kv keys, the same default (2) and the same tolerance for an unknown stored value.
 */
internal const val DEFAULT_NAME_LINES = 2

internal const val TRANSFER_NAME_LINES_KEY = "maglev.transfers.nameLines.v1"
internal const val FILE_NAME_LINES_KEY = "maglev.files.nameLines.v1"

/** Every choice the screen offers, in the RN order: 1, 2, 3, then the whole name. */
internal val NAME_LINES_CHOICES: List<Int> = listOf(1, 2, 3, 0)

/** A stored value that is not 0, 1, 2 or 3 (an old build, a hand-edited store) falls back to the default. */
internal fun normalizeNameLines(raw: String?): Int {
    val n = raw?.trim()?.toIntOrNull() ?: return DEFAULT_NAME_LINES
    return if (n in 0..3) n else DEFAULT_NAME_LINES
}

/**
 * The two saved line counts, read once and kept live like the RN hook: a Settings row and a
 * list share one value, so a change applies at once. Writes go to the same kv keys the React
 * Native store uses, so there is no second preference.
 */
internal class NameLinesStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit,
) {
    private val _transfer = MutableStateFlow(normalizeNameLines(read(TRANSFER_NAME_LINES_KEY)))
    private val _file = MutableStateFlow(normalizeNameLines(read(FILE_NAME_LINES_KEY)))

    val transfer: StateFlow<Int> = _transfer.asStateFlow()
    val file: StateFlow<Int> = _file.asStateFlow()

    fun setTransfer(lines: Int) {
        val next = normalizeNameLines(lines.toString())
        if (next == _transfer.value) return
        write(TRANSFER_NAME_LINES_KEY, next.toString())
        _transfer.value = next
    }

    fun setFile(lines: Int) {
        val next = normalizeNameLines(lines.toString())
        if (next == _file.value) return
        write(FILE_NAME_LINES_KEY, next.toString())
        _file.value = next
    }

    companion object {
        fun open(context: Context): NameLinesStore {
            val app = context.applicationContext
            return NameLinesStore({ key -> KvStore.get(app, key) }, { key, value -> KvStore.set(app, key, value) })
        }
    }
}
