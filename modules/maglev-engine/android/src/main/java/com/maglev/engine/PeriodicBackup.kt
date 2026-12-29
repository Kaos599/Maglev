package com.maglev.engine

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract as Docs
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** A process lease covers JS collection too. Only the hour and rotation journal survive process death. */
internal object PeriodicBackup {
    private const val alias = "maglev.periodic.v1"
    private const val prefix = "MAGLEV-AES1:"
    private const val limit = 32 * 1024 * 1024
    private var running = false

    private fun key(sealed: Boolean): SecretKey = KeystoreKey.obtain(alias, sealed) {
        KeyGenerator.getInstance("AES", "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    private fun encrypt(value: String, sealed: Boolean): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(sealed))
        check(cipher.iv.size == 12)
        return (prefix + Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray()), Base64.NO_WRAP))
            .toByteArray().also { check(it.size <= limit) }
    }

    private fun decrypt(value: String): String {
        require(value.startsWith(prefix) && value.length <= limit)
        val bytes = Base64.decode(value.substring(prefix.length), Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(true), GCMParameterSpec(128, bytes, 0, 12))
        return String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
    }

    private fun digest(bytes: ByteArray) =
        Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes), Base64.NO_WRAP)

    /** Neither a partial listing nor a failed read is evidence of absence. */
    internal fun folderIds(count: Int, loading: Boolean, failed: Boolean, childId: (Int) -> String?): Set<String> {
        check(!loading && !failed && count >= 0)
        return buildSet {
            repeat(count) { row -> add(checkNotNull(childId(row)).also { check(it.isNotEmpty()) }) }
        }
    }

    /** Called with the journal lock held, including when undoing a failed registration. */
    internal fun configure(state: JSONObject, args: JSONObject) {
        val revision = state.optLong("revision")
        if (args.has("expectedRevision")) check(args.getLong("expectedRevision") == revision)
        state.put("revision", revision + 1).put("enabled", args.getBoolean("enabled"))
        if (args.has("folder")) {
            state.put("folder", args.getString("folder")).put("name", args.getString("name"))
                .put("options", args.getJSONObject("options"))
        }
    }

    @Synchronized
    fun execute(c: Context, command: String, payload: String): String {
        val args = JSONObject(payload)
        val prefs = c.getSharedPreferences(alias, Context.MODE_PRIVATE)
        val state = JSONObject(prefs.getString("journal", "{}")!!)
        fun save() { check(prefs.edit().putString("journal", state.toString()).commit()) }
        val resolver = c.contentResolver
        val revision = state.optLong("revision")
        val enabled = state.optBoolean("enabled")
        val id = args.optString("id")
        val uri = Uri.parse(id)
        fun ref(name: String) = state.optJSONObject(name)?.optString("id")
        fun active() = running && enabled && args.getLong("revision") == revision
        fun read(): ByteArray = checkNotNull(resolver.openInputStream(uri)).use { input ->
            val out = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(65536)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                check(out.size() + n <= limit)
                out.write(buffer, 0, n)
            }
            out.toByteArray()
        }
        fun childrenOf(tree: Uri): Set<String> {
            val children = Docs.buildChildDocumentsUriUsingTree(tree, Docs.getTreeDocumentId(tree))
            val column = Docs.Document.COLUMN_DOCUMENT_ID
            return checkNotNull(resolver.query(children, arrayOf(column), null, null, null)).use { cursor ->
                val index = cursor.getColumnIndexOrThrow(column)
                val extras = cursor.extras
                folderIds(cursor.count, extras.getBoolean(Docs.EXTRA_LOADING), extras.containsKey(Docs.EXTRA_ERROR)) { row ->
                    check(cursor.moveToPosition(row))
                    cursor.getString(index)
                }
            }
        }
        // After deletion a provider can reject the child URI. Check its original tree even if setup changed.
        fun absent() = Docs.getDocumentId(uri) !in childrenOf(uri)
        when (command) {
            "decrypt" -> return JSONObject.quote(decrypt(args.getString("text")))
            "configure" -> {
                configure(state, args)
                save()
            }
            "claim" -> {
                val hour = System.currentTimeMillis() / 3600000L
                if (!enabled || running || hour <= state.optLong("hour")) return "null"
                state.put("hour", hour).put("failed", true)
                save()
                running = true
            }
            "release" -> {
                running = false
                if (args.optBoolean("saved") && enabled && args.optLong("revision") == revision) {
                    state.put("failed", false)
                    save()
                }
            }
            "load" -> Unit
            "create" -> {
                check(active() && ref("pending") == null && ref("cleanup") == null)
                val tree = Uri.parse(state.getString("folder"))
                val parent = Docs.buildDocumentUriUsingTree(tree, Docs.getTreeDocumentId(tree))
                val existing = childrenOf(tree)
                val file = checkNotNull(Docs.createDocument(resolver, parent, "application/octet-stream",
                    "Maglev-${java.util.UUID.randomUUID()}.maglev"))
                check(file.authority == tree.authority && Docs.getTreeDocumentId(file) == Docs.getTreeDocumentId(tree))
                check(Docs.getDocumentId(file) !in existing)
                val old = ref("current")?.let { Uri.parse(it) }
                check(old == null || old.authority != file.authority || Docs.getDocumentId(old) != Docs.getDocumentId(file))
                check(checkNotNull(resolver.openInputStream(file)).use { it.read() == -1 })
                state.put("pending", JSONObject().put("id", file.toString()).put("fingerprint", digest(byteArrayOf())))
                save()
                return state.getJSONObject("pending").toString()
            }
            "pending" -> return (active() && ref("pending") == id).toString()
            "write" -> {
                check(active() && ref("pending") == id && read().isEmpty())
                val sealed = state.optBoolean("keyUsed") || ref("current") != null || state.has("retained")
                val bytes = encrypt(args.getString("serialized"), sealed)
                state.put("keyUsed", true)
                state.getJSONObject("pending").put("fingerprint", digest(bytes))
                save()
                checkNotNull(resolver.openOutputStream(uri, "wt")).use { it.write(bytes) }
                return "true"
            }
            "read" -> {
                check(id == ref("pending") || id == ref("current"))
                return runCatching {
                    val bytes = read()
                    JSONObject().put("identity", JSONObject().put("id", id)).put("fingerprint", digest(bytes))
                        .put("serialized", decrypt(String(bytes, Charsets.UTF_8))).toString()
                }.getOrDefault("null")
            }
            "commit" -> {
                val copy = args.getJSONObject("copy")
                check(active() && ref("pending") == copy.getString("id") && ref("current") == args.optJSONObject("old")?.getString("id"))
                check(copy.getString("fingerprint") == state.getJSONObject("pending").getString("fingerprint"))
                state.put("cleanup", state.optJSONObject("current")).put("current", copy).remove("pending")
                save()
                return "true"
            }
            "retainPartial" -> {
                check(active() && ref("pending") == id && ref("cleanup") == null && id != ref("current"))
                if (absent() || digest(read()) == state.getJSONObject("pending").getString("fingerprint")) return "false"
                // A provider may have reused the identity. Never delete a file with different bytes.
                state.put("retained", state.optLong("retained") + 1).remove("pending")
                save()
                return "true"
            }
            "absent" -> return absent().toString()
            "remove", "clear" -> {
                val field = if (ref("pending") == id) "pending" else "cleanup"
                check(active() && ref(field) == id && id != ref("current"))
                if (command == "remove" && !absent()) {
                    val fingerprint = state.getJSONObject(field).getString("fingerprint")
                    check(digest(read()) == fingerprint)
                    check(Docs.deleteDocument(resolver, uri))
                }
                check(absent())
                if (command == "clear") {
                    state.remove(field)
                    save()
                }
                return "true"
            }
            else -> error("Unknown backup command")
        }
        // Only this process knows whether a claim is live. Never persist it across a crash.
        return state.put("running", running).toString()
    }
}
