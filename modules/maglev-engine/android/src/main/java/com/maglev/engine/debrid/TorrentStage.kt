package com.maglev.engine.debrid

import java.io.File
import java.io.InputStream

/** Holds an immutable, size-limited copy for one synchronous native call. */
internal object TorrentStage {
    private const val MAX_BYTES = 10L * 1024 * 1024

    fun <T> withCopy(dir: File, input: InputStream, limit: Long = MAX_BYTES, use: (File) -> T): T {
        check(dir.isDirectory || dir.mkdirs()) { "Could not prepare torrent file" }
        val file = File.createTempFile("debrid-", ".torrent", dir)
        try {
            input.use { src ->
                file.outputStream().use { dst ->
                    val buffer = ByteArray(16 * 1024)
                    var total = 0L
                    while (true) {
                        val n = src.read(buffer)
                        if (n < 0) break
                        total += n
                        require(total <= limit) { "Torrent file is too large" }
                        dst.write(buffer, 0, n)
                    }
                }
            }
            return use(file)
        } finally {
            file.delete()
        }
    }
}
