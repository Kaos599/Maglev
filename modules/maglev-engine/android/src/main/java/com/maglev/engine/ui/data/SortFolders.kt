package com.maglev.engine.ui.data

/**
 * The pure rules of "Sort by type" folder names, the Kotlin side of
 * modules/maglev-engine/src/sortFolders.ts: the category ids and defaults, the name cleaner
 * (same cluster-aware cap as Rust's `clean_folder_name`) and the rename check.
 *
 * Both the settings payload reader and the Storage screen use these, so the folder names the
 * screen shows are the ones the engine would use.
 */

/** Every type folder, in the RN order (SORT_CATEGORY_IDS). */
internal val SORT_CATEGORY_IDS: List<String> =
    listOf("videos", "music", "documents", "archives", "apps", "images", "other")

/** The name each type folder has until a person renames it (DEFAULT_SORT_FOLDERS). */
internal val DEFAULT_SORT_FOLDERS: Map<String, String> =
    linkedMapOf(
        "videos" to "Videos",
        "music" to "Music",
        "documents" to "Documents",
        "archives" to "Archives",
        "apps" to "Apps",
        "images" to "Images",
        "other" to "Other",
    )

/** The folder name of a category, or its id for an unknown one. */
internal fun defaultSortFolder(id: String): String = DEFAULT_SORT_FOLDERS[id] ?: id

/** UTF-8 bytes of one code point, as the TypeScript counts them. */
private fun utf8Length(cp: Int): Int = if (cp > 0xffff) 4 else if (cp > 0x7ff) 3 else if (cp > 0x7f) 2 else 1

/** Code points that continue the cluster before them: the same table as Rust's `extends_cluster`. */
private fun extendsCluster(cp: Int): Boolean =
    (cp in 0x0300..0x036f) ||
        (cp in 0x1ab0..0x1aff) ||
        (cp in 0x1dc0..0x1dff) ||
        cp == 0x200d ||
        (cp in 0x20d0..0x20ff) ||
        (cp in 0xfe00..0xfe0f) ||
        (cp in 0xfe20..0xfe2f) ||
        (cp in 0x1f3fb..0x1f3ff) ||
        (cp in 0xe0020..0xe007f) ||
        (cp in 0xe0100..0xe01ef)

private fun isRegionalIndicator(cp: Int): Boolean = cp in 0x1f1e6..0x1f1ff

/**
 * Keeps whole clusters while the text stays within [maxChars] code points and [maxBytes] UTF-8
 * bytes. A cluster is a base code point with its joiner chains, selectors, marks and skin tones,
 * and a flag is its two regional indicators, so the cut never splits one.
 */
internal fun capOnClusters(text: String, maxChars: Int, maxBytes: Int): String {
    val out = StringBuilder()
    var chars = 0
    var bytes = 0
    var i = 0
    while (i < text.length) {
        val start = i
        val first = text.codePointAt(i)
        i += Character.charCount(first)
        if (isRegionalIndicator(first) && i < text.length && isRegionalIndicator(text.codePointAt(i))) {
            i += Character.charCount(text.codePointAt(i))
        }
        while (i < text.length) {
            val next = text.codePointAt(i)
            if (!extendsCluster(next)) break
            val joiner = next == 0x200d
            i += Character.charCount(next)
            if (joiner && i < text.length) i += Character.charCount(text.codePointAt(i))
        }
        var clusterChars = 0
        var clusterBytes = 0
        var k = start
        while (k < i) {
            val cp = text.codePointAt(k)
            clusterChars++
            clusterBytes += utf8Length(cp)
            k += Character.charCount(cp)
        }
        if (chars + clusterChars > maxChars || bytes + clusterBytes > maxBytes) break
        out.append(text, start, i)
        chars += clusterChars
        bytes += clusterBytes
    }
    return out.toString()
}

/**
 * Cleans one folder name segment like the Rust engine: strips control and reserved characters,
 * removes `..`, drops leading dots, caps at 64 characters and 200 UTF-8 bytes between clusters,
 * and trims a trailing dot or space.
 */
internal fun cleanSortFolderName(input: String): String {
    var name = input.replace(CONTROL_CHARS, "").replace(RESERVED_CHARS, "")
    while (name.contains("..")) name = name.replace("..", "")
    name = name.replace(WHITESPACE_RUN, " ").trim { isJsWhitespace(it) }.replace(LEADING_DOTS, "").trim { isJsWhitespace(it) }
    return capOnClusters(name, 64, 200).replace(TRAILING_DOT_SPACE, "")
}

private val CONTROL_CHARS = Regex("[\\u0000-\\u001f\\u007f]")
private val RESERVED_CHARS = Regex("[\\\\/:*?\"<>|]")

/** Exactly JavaScript's `\s`, which `trim()` in Kotlin does not match (a no-break space, say). */
private fun isJsWhitespace(c: Char): Boolean =
    c == '\u0009' || c == '\u000a' || c == '\u000b' || c == '\u000c' || c == '\u000d' ||
        c == '\u0020' || c == '\u00a0' || c == '\u1680' || c in '\u2000'..'\u200a' ||
        c == '\u2028' || c == '\u2029' || c == '\u202f' || c == '\u205f' || c == '\u3000' || c == '\ufeff'

private val WHITESPACE_RUN =
    Regex("[\\t\\n\\u000b\\u000c\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]+")
private val LEADING_DOTS = Regex("^\\.+")
private val TRAILING_DOT_SPACE = Regex("[. ]+$")

/** The seven names after cleaning, with every empty or clashing one reset (sanitizeSortByType). */
internal data class SanitizedSortByType(
    val enabled: Boolean,
    val folders: Map<String, String>,
    /** Categories whose name was reset, so the caller can say so. */
    val resetCategories: List<String>,
)

/**
 * Cleans a saved `sortByType` body: a name that is empty or repeats another (ignoring case)
 * goes back to its default, until all seven are distinct. `enabled` is true only when the saved
 * value is literally true, as the RN sanitizer reads it.
 */
internal fun sanitizeSortByType(raw: Map<*, *>?): SanitizedSortByType {
    val enabled = raw?.get("enabled") == true
    val rawFolders = raw?.get("folders") as? Map<*, *>
    val names = LinkedHashMap<String, String>()
    val reset = linkedSetOf<String>()
    val seenLower = HashMap<String, String>()
    for (id in SORT_CATEGORY_IDS) {
        val rawValue = rawFolders?.get(id)
        val cleaned = if (rawValue is String) cleanSortFolderName(rawValue) else defaultSortFolder(id)
        val lower = cleaned.lowercase()
        if (cleaned.isEmpty() || seenLower.containsKey(lower)) {
            reset.add(id)
            names[id] = defaultSortFolder(id)
        } else {
            seenLower[lower] = id
            names[id] = cleaned
        }
    }
    // A kept name may equal the default of a reset category: reset that one too, until stable.
    var changed = true
    while (changed) {
        changed = false
        for (id in SORT_CATEGORY_IDS) {
            if (id in reset) continue
            val lower = names.getValue(id).lowercase()
            // A snapshot: the loop below adds to `reset` when a clash is found.
            for (resetId in reset.toList()) {
                if (names.getValue(resetId).lowercase() == lower) {
                    reset.add(id)
                    names[id] = defaultSortFolder(id)
                    changed = true
                    break
                }
            }
        }
    }
    return SanitizedSortByType(enabled, names, SORT_CATEGORY_IDS.filter { it in reset })
}

/** The result of checking a rename: the cleaned name, or why it can't be used. */
internal sealed interface SortFolderValidation {
    data class Ok(val name: String) : SortFolderValidation

    data object Empty : SortFolderValidation

    data class Taken(val takenBy: String, val takenName: String) : SortFolderValidation
}

/**
 * Checks a rename of one type folder against the other six, ignoring case
 * (validateSortFolderRename in sortFolders.ts).
 */
internal fun validateSortFolderRename(id: String, raw: String, current: Map<String, String>): SortFolderValidation {
    val cleaned = cleanSortFolderName(raw)
    if (cleaned.isEmpty()) return SortFolderValidation.Empty
    val lower = cleaned.lowercase()
    for (other in SORT_CATEGORY_IDS) {
        if (other == id) continue
        val name = current[other] ?: continue
        if (name.trim().lowercase() == lower) return SortFolderValidation.Taken(other, name)
    }
    return SortFolderValidation.Ok(cleaned)
}
