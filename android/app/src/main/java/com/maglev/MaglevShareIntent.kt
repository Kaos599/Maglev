package com.maglev

import android.content.Intent
import android.net.Uri
import android.os.Build

/** Rewrites ACTION_SEND / ACTION_SEND_MULTIPLE into ACTION_VIEW so expo-router sees the payload as intent data. */
object MaglevShareIntent {
    private val MAGNET = Regex("magnet:\\?[^\\s\"'<>]+", RegexOption.IGNORE_CASE)
    private val TORRENT_URL = Regex("https?://[^\\s\"'<>]+\\.torrent(?:\\?[^\\s\"'<>]*)?", RegexOption.IGNORE_CASE)
    /** Any other web link in shared text starts a download from a link. Magnets and .torrent links win. */
    private val WEB_URL = Regex("https?://[^\\s\"'<>]+", RegexOption.IGNORE_CASE)

    @JvmStatic
    fun rewrite(intent: Intent?) {
        if (intent == null) return
        val sources: List<String> = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(streamUri(intent)?.toString() ?: textSource(intent))
            Intent.ACTION_SEND_MULTIPLE -> streamUris(intent).map { it.toString() }
            else -> return
        }
        if (sources.isEmpty()) return
        intent.action = Intent.ACTION_VIEW
        intent.data = if (sources.size == 1) {
            Uri.parse(sources[0])
        } else {
            Uri.parse("maglev://share?" + sources.joinToString("&") { "u=" + Uri.encode(it) })
        }
    }

    private fun textSource(intent: Intent): String? {
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() ?: return null
        return MAGNET.find(text)?.value
            ?: TORRENT_URL.find(text)?.value
            ?: WEB_URL.find(text)?.value?.trimEnd('.', ',', ';', ':', '!', '?', ')', ']', '}')
    }

    @Suppress("DEPRECATION")
    private fun streamUri(intent: Intent): Uri? =
        if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)

    @Suppress("DEPRECATION")
    private fun streamUris(intent: Intent): List<Uri> {
        val list: List<Uri>? =
            if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
        return list ?: emptyList()
    }
}
