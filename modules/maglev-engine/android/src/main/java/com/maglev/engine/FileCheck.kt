package com.maglev.engine

import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest

/** A content hint and digest of one complete read. Neither establishes trust. */
internal object FileCheck {
    data class Result(val sha256: String, val bytes: Long, val kind: String)

    /** Never accept an early EOF or chase a growing file beyond its recorded length. */
    fun read(input: InputStream, expected: Long): Result {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(64 * 1024)
        val prefix = ByteArray(64)
        var bytes = 0L
        while (true) {
            val count = input.read(buffer)
            if (count == -1) break
            if (count <= 0 || count > expected - bytes) throw IOException("File length changed")
            if (bytes < prefix.size) {
                buffer.copyInto(prefix, bytes.toInt(), 0, minOf(count, prefix.size - bytes.toInt()))
            }
            digest.update(buffer, 0, count)
            bytes += count
        }
        if (bytes != expected) throw IOException("Incomplete file")
        val header = String(prefix, 0, minOf(bytes, prefix.size.toLong()).toInt(), Charsets.ISO_8859_1)
        return Result(digest.digest().joinToString("") { "%02x".format(it) }, bytes, signature(header))
    }

    /** ZIP also covers container formats such as EPUB and APK. */
    private fun signature(header: String): String = when {
        header.startsWith("PK\u0003\u0004") || header.startsWith("PK\u0005\u0006") -> "ZIP"
        header.startsWith("%PDF-") -> "PDF"
        header.startsWith("\u0089PNG\r\n\u001a\n") -> "PNG"
        header.startsWith("\u00ff\u00d8\u00ff") -> "JPEG"
        header.startsWith("GIF87a") || header.startsWith("GIF89a") -> "GIF"
        header.startsWith("RIFF") && header.startsWith("WEBP", 8) -> "WebP"
        header.startsWith("ftyp", 4) && header.substring(8).take(4) in setOf("mp41", "mp42", "M4V ") -> "MP4"
        header.startsWith("\u007fELF") -> "ELF"
        header.startsWith("MZ") -> "Windows executable"
        header.startsWith("\u001f\u008b\u0008") -> "gzip"
        header.startsWith("7z\u00bc\u00af\u0027\u001c") -> "7z"
        header.startsWith("Rar!\u001a\u0007") -> "RAR"
        header.trimStart().startsWith("<!doctype html", ignoreCase = true) ||
            header.trimStart().startsWith("<html", ignoreCase = true) -> "HTML"
        else -> ""
    }
}
