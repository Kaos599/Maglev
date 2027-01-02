package com.maglev.engine.videosites

import java.io.File
import java.io.FileNotFoundException
import java.security.MessageDigest

/** Coarse storage timestamps alone cannot identify same-length edits within a second. */
internal data class LateCoverProof(val stamp: String, val digest: String) {
    fun matches(song: File, identity: (File) -> String?): Boolean =
        stamp == identity(song) && this == capture(song, identity)

    companion object {
        fun capture(song: File, identity: (File) -> String?): LateCoverProof? {
            val before = identity(song) ?: return null
            val sha = MessageDigest.getInstance("SHA-256")
            val buffer = ByteArray(64 * 1024)
            val stream = try {
                song.inputStream()
            } catch (_: FileNotFoundException) {
                // A move or deletion can race the identity check. No proof means no replacement.
                return null
            }
            stream.use { input ->
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    sha.update(buffer, 0, n)
                }
            }
            if (identity(song) != before) return null
            return LateCoverProof(before, sha.digest().joinToString("") { (it.toInt() and 255).toString(16).padStart(2, '0') })
        }
    }
}

/** A private receipt records the random filename before native code creates a sibling copy. */
internal class LateCoverCopy(song: File, token: String) {
    val file = File(requireNotNull(song.parentFile), ".${java.util.UUID.fromString(token)}.cover.tmp")
    fun clear(): Boolean = file.parentFile?.canRead() == true && (!file.exists() || (file.isFile && file.delete()))
}
