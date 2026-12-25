package com.maglev.engine.browser.passwords

/** A password on its way through. Its text form says nothing, so a log line or an exception that holds one leaks nothing. */
internal class Secret(private val bytes: ByteArray) {
    constructor(text: String) : this(text.toByteArray(Charsets.UTF_8))

    val size get() = bytes.size
    fun isEmpty() = bytes.isEmpty()
    fun text() = String(bytes, Charsets.UTF_8)
    fun <T> use(block: (ByteArray) -> T): T = block(bytes)
    fun wipe() = bytes.fill(0)
    override fun toString() = "Secret"
}

internal object Hex {
    private const val DIGITS = "0123456789abcdef"

    fun of(b: ByteArray): String {
        val out = StringBuilder(b.size * 2)
        for (x in b) {
            val v = x.toInt() and 0xff
            out.append(DIGITS[v ushr 4]).append(DIGITS[v and 15])
        }
        return out.toString()
    }

    fun bytes(s: String): ByteArray {
        require(s.length % 2 == 0)
        return ByteArray(s.length / 2) { i ->
            val hi = Character.digit(s[i * 2], 16)
            val lo = Character.digit(s[i * 2 + 1], 16)
            require(hi >= 0 && lo >= 0)
            (hi * 16 + lo).toByte()
        }
    }
}
