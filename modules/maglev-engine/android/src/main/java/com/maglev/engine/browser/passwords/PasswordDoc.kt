package com.maglev.engine.browser.passwords

import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer

/** A sealed password. [wrap] names the entry of [Doc.wraps] whose key opens it. [print] tells same from changed. */
internal data class Sealed(val wrap: String, val data: String, val print: String) {
    override fun toString() = "Sealed"
}

/** A content key, sealed with the Keystore key pair [keyId]. One for each save, or one for a whole import. */
internal data class Wrap(val keyId: String, val data: String)

internal data class Row(
    val id: String,
    val origin: String,
    /** The site's name for the area, for a sign-in from a small box. Null for one from a page. */
    val realm: String?,
    val username: String,
    val current: Sealed,
    /** Newest first. */
    val older: List<Sealed>,
    /** A sign-in with [current] seems to have worked since it was saved. */
    val worked: Boolean,
    /** [Doc.rev] of the last change of the name or a password. */
    val rev: Long,
    val by: String,
    val changedAt: Long,
    val usedAt: Long?,
) {
    val account get() = Account(origin, realm, username)

    /** Not the fields: an address and a name have no place in a log line either. */
    override fun toString() = "Row"
}

/** One account: the site, the area of a small sign-in box and the name. Two areas never share a password. */
internal class Account(val origin: String, realm: String?, val username: String) {
    /** Null for a page, and for a box that names no area. */
    val realm: String? = realm?.trim()?.ifEmpty { null }
    val key: List<String?> get() = listOf(PasswordSite.key(origin), realm, username)
    override fun toString() = "Account"
}

/** A row an import wrote as [rev]. [before] is null when it was new. */
internal data class UndoRow(val id: String, val rev: Long, val before: Row?)
internal data class ImportUndo(val at: Long, val rows: List<UndoRow>) {
    /** Null when nothing is left. */
    fun without(id: String): ImportUndo? = rows.filterNot { it.id == id }.ifEmpty { null }?.let { ImportUndo(at, it) }
}

/** What lies on the disk: a version, the document's own key sealed with the list key, and the document sealed with that. */
internal object Envelope {
    private const val VERSION = 1
    private const val BOUND = "maglev passwords 1"

    /** [stored]: there is a document already, so a missing list key may not be replaced by a new one. */
    fun seal(crypto: PasswordCrypto, doc: Doc, stored: Boolean): ByteArray {
        val key = Aead.newKey()
        val head = crypto.sealList(key, stored)
        val body = Aead.seal(key, doc.encode(), BOUND)
        return ByteBuffer.allocate(3 + head.size + body.size).put(VERSION.toByte()).putShort(head.size.toShort()).put(head).put(body).array()
    }

    /** Anything that doesn't fit is "can't be read", and then nothing writes over it. */
    fun open(crypto: PasswordCrypto, bytes: ByteArray): Doc {
        try {
            val all = ByteBuffer.wrap(bytes)
            require(all.get().toInt() == VERSION)
            val head = ByteArray(all.short.toInt() and 0xffff).also { all.get(it) }
            val body = ByteArray(all.remaining()).also { all.get(it) }
            return Doc.decode(Aead.open(crypto.openList(head), body, BOUND))
        } catch (e: PasswordException) {
            throw e
        } catch (_: Exception) {
            fail(PwCode.STORE_UNREADABLE)
        }
    }
}

internal class Doc(
    /** Goes up with every write. */
    val rev: Long,
    val printKey: ByteArray,
    /** The Keystore key pair new passwords are sealed with. */
    val keyId: String?,
    val wraps: Map<String, Wrap>,
    val rows: List<Row>,
    val never: List<String>,
    val undo: ImportUndo?,
    /** The key pairs that Android has erased for good. Written down, because an old Android doesn't always say so again. */
    val lostKeys: Set<String> = emptySet(),
    /** The old HTTP sign-ins have already been committed to this store. */
    val oldSignInsMoved: Boolean = false,
    /** Compatibility field from older vaults; new deletions do not add fingerprints. */
    val oldSignInsRemoved: Set<String> = emptySet(),
) {
    fun with(
        keyId: String? = this.keyId,
        wraps: Map<String, Wrap> = this.wraps,
        rows: List<Row> = this.rows,
        never: List<String> = this.never,
        undo: ImportUndo? = this.undo,
        lostKeys: Set<String> = this.lostKeys,
        oldSignInsMoved: Boolean = this.oldSignInsMoved,
        oldSignInsRemoved: Set<String> = this.oldSignInsRemoved,
    ) = Doc(rev, printKey, keyId, wraps, rows, never, undo, lostKeys, oldSignInsMoved, oldSignInsRemoved)

    /** Two divergent writes from the same document can have the same revision and print key. */
    fun sameSnapshot(other: Doc): Boolean =
        rev == other.rev && printKey.contentEquals(other.printKey) && keyId == other.keyId &&
            wraps == other.wraps && rows == other.rows && never == other.never && undo == other.undo &&
            lostKeys == other.lostKeys && oldSignInsMoved == other.oldSignInsMoved && oldSignInsRemoved == other.oldSignInsRemoved

    /** The next version, without the content keys nothing uses any more. */
    fun next(): Doc {
        val used = HashSet<String>()
        fun note(r: Row) {
            used += r.current.wrap
            r.older.forEach { used += it.wrap }
        }
        rows.forEach { note(it) }
        undo?.rows?.forEach { u -> u.before?.let { note(it) } }
        val left = wraps.filterKeys { it in used }
        val keys = left.values.mapTo(HashSet()) { it.keyId }
        return Doc(rev + 1, printKey, keyId, left, rows, never, undo, lostKeys.filterTo(LinkedHashSet()) { it in keys || it == keyId }, oldSignInsMoved, oldSignInsRemoved)
    }

    fun keyIds(): Set<String> = (wraps.values.map { it.keyId } + listOfNotNull(keyId)).toSet()

    fun encode(): ByteArray = JSONObject()
        .put("v", VERSION)
        .put("rev", rev)
        .put("printKey", Hex.of(printKey))
        .put("keyId", keyId ?: JSONObject.NULL)
        .put("wraps", JSONObject().also { o -> wraps.forEach { (id, w) -> o.put(id, JSONArray().put(w.keyId).put(w.data)) } })
        .put("rows", JSONArray().also { a -> rows.forEach { a.put(json(it)) } })
        .put("never", JSONArray().also { a -> never.forEach { a.put(it) } })
        .put("undo", undo?.let { json(it) } ?: JSONObject.NULL)
        .put("lostKeys", JSONArray().also { a -> lostKeys.forEach { a.put(it) } })
        .put("oldSignInsMoved", oldSignInsMoved)
        .put("oldSignInsRemoved", JSONArray().also { a -> oldSignInsRemoved.forEach { a.put(it) } })
        .toString().toByteArray(Charsets.UTF_8)

    companion object {
        private const val VERSION = 1

        fun empty(rev: Long) = Doc(rev, Aead.newKey(), null, emptyMap(), emptyList(), emptyList(), null)

        /** Throws on anything it doesn't know, so that a newer or damaged document is never written over. */
        fun decode(bytes: ByteArray): Doc {
            val o = JSONObject(String(bytes, Charsets.UTF_8))
            require(o.getInt("v") == VERSION)
            val sealedKeys = o.getJSONObject("wraps")
            val wraps = LinkedHashMap<String, Wrap>()
            for (id in sealedKeys.keys()) wraps[id] = sealedKeys.getJSONArray(id).let { Wrap(it.getString(0), it.getString(1)) }
            return Doc(
                rev = o.getLong("rev"),
                printKey = Hex.bytes(o.getString("printKey")),
                keyId = text(o, "keyId"),
                wraps = wraps,
                rows = objects(o.getJSONArray("rows")).map { row(it) },
                never = strings(o.getJSONArray("never")),
                undo = if (o.isNull("undo")) null else undo(o.getJSONObject("undo")),
                // A file of an early test build has none.
                lostKeys = if (!o.has("lostKeys")) emptySet() else strings(o.getJSONArray("lostKeys")).toSet(),
                oldSignInsMoved = if (o.has("oldSignInsMoved")) o.getBoolean("oldSignInsMoved") else false,
                oldSignInsRemoved = if (o.has("oldSignInsRemoved")) strings(o.getJSONArray("oldSignInsRemoved")).toSet() else emptySet(),
            )
        }

        private fun undo(o: JSONObject) = ImportUndo(o.getLong("at"), objects(o.getJSONArray("rows")).map { r ->
            UndoRow(r.getString("id"), r.getLong("rev"), if (r.isNull("before")) null else row(r.getJSONObject("before")))
        })

        private fun json(u: ImportUndo): JSONObject = JSONObject().put("at", u.at).put("rows", JSONArray().also { a ->
            for (r in u.rows) {
                a.put(JSONObject().put("id", r.id).put("rev", r.rev).put("before", r.before?.let { json(it) } ?: JSONObject.NULL))
            }
        })

        private fun json(r: Row): JSONObject = JSONObject()
            .put("id", r.id)
            .put("origin", r.origin)
            .put("realm", r.realm ?: JSONObject.NULL)
            .put("username", r.username)
            .put("current", json(r.current))
            .put("older", JSONArray().also { a -> r.older.forEach { a.put(json(it)) } })
            .put("worked", r.worked)
            .put("rev", r.rev)
            .put("by", r.by)
            .put("changedAt", r.changedAt)
            .put("usedAt", r.usedAt ?: JSONObject.NULL)

        private fun json(s: Sealed): JSONArray = JSONArray().put(s.wrap).put(s.data).put(s.print)

        private fun row(o: JSONObject) = Row(
            id = o.getString("id"),
            origin = o.getString("origin"),
            realm = text(o, "realm"),
            username = o.getString("username"),
            current = sealed(o.getJSONArray("current")),
            older = o.getJSONArray("older").let { a -> List(a.length()) { sealed(a.getJSONArray(it)) } },
            worked = o.getBoolean("worked"),
            rev = o.getLong("rev"),
            by = o.getString("by"),
            changedAt = o.getLong("changedAt"),
            usedAt = if (o.isNull("usedAt")) null else o.getLong("usedAt"),
        )

        private fun sealed(a: JSONArray) = Sealed(a.getString(0), a.getString(1), a.getString(2))
        private fun text(o: JSONObject, name: String): String? = if (o.isNull(name)) null else o.getString(name)
        private fun strings(a: JSONArray): List<String> = List(a.length()) { a.getString(it) }
        private fun objects(a: JSONArray): List<JSONObject> = List(a.length()) { a.getJSONObject(it) }
    }
}
