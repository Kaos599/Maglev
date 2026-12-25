package com.maglev.engine.browser.passwords

import java.io.IOException

/** A phone's Keystore, as far as Maglev can tell it from outside. */
internal class FakeCrypto : PasswordCrypto {
    var screenLock = true
    /** The person has just unlocked. */
    var fresh = false
    var busy = false
    val states = LinkedHashMap<String, KeyState>()
    private val keys = HashMap<String, ByteArray>()
    private var listKey: ByteArray? = null
    private var made = 0
    var unwraps = 0
    /** What the Keystore says about a key it has just made. */
    var ofNewKeys = KeyState.ALIVE
    /** What happens on the phone right after a key was made. */
    var afterNewKey = {}
    /** Keys from before the phone was updated to Android 12 or later. */
    val fromOldAndroid = HashSet<String>()
    /** Dead keys that ask for the unlock after every unlock. */
    val alwaysAsks = HashSet<String>()
    /** After this many unwraps the phone wants the unlock again. */
    var tiresAfter = Int.MAX_VALUE

    fun removeScreenLock() {
        screenLock = false
        states.keys.toList().forEach { states[it] = KeyState.LOST }
    }

    fun loseListKey() {
        listKey = null
    }

    override fun hasScreenLock() = screenLock

    override fun sealList(key: ByteArray, sealed: Boolean): ByteArray {
        if (busy) fail(PwCode.BUSY)
        if (listKey == null && sealed) fail(PwCode.STORE_UNREADABLE)
        return Aead.seal(listKey ?: Aead.newKey().also { listKey = it }, key, "list")
    }

    override fun openList(data: ByteArray): ByteArray {
        if (busy) fail(PwCode.BUSY)
        return Aead.open(listKey ?: fail(PwCode.STORE_UNREADABLE), data, "list")
    }

    override fun newKey(): String {
        if (busy) fail(PwCode.BUSY)
        val id = "k${++made}"
        keys[id] = Aead.newKey()
        states[id] = ofNewKeys
        afterNewKey()
        return id
    }

    override fun keyState(id: String) = if (busy) KeyState.UNKNOWN else states[id] ?: KeyState.LOST

    override fun mayBeDead(id: String) = id in fromOldAndroid

    /** Works with a lost key too, as the public half does. */
    override fun wrap(id: String, key: ByteArray) = Aead.seal(keys.getValue(id), key, id)

    override fun unwrap(id: String, data: ByteArray): ByteArray {
        if (busy || states[id] == KeyState.UNKNOWN) fail(PwCode.BUSY)
        if (states[id] != KeyState.ALIVE) fail(PwCode.KEY_LOST)
        if (id in alwaysAsks) throw NeedsUnlock()
        if (unwraps >= tiresAfter) {
            fresh = false
            tiresAfter = Int.MAX_VALUE
        }
        if (!fresh) throw NeedsUnlock()
        unwraps++
        return Aead.open(keys.getValue(id), data, id)
    }

    override fun dropKeys(keep: Set<String>) {
        keys.keys.retainAll(keep)
        states.keys.retainAll(keep)
    }

    override fun dropListKey() {
        listKey = null
    }
}

internal class FakeFile : StoreFile {
    var bytes: ByteArray? = null
    var full = false
    /** Whether a power cut can't bring the old file back. */
    var lasts = true
    var writes = 0

    override fun read() = bytes

    override fun write(bytes: ByteArray): Boolean {
        if (full) throw IOException("full")
        writes++
        this.bytes = bytes
        return lasts
    }

    override fun delete() {
        if (full) throw IOException("full")
        bytes = null
    }
}

internal fun codeOf(block: () -> Unit): PwCode? = try {
    block()
    null
} catch (e: PasswordException) {
    e.code
}
