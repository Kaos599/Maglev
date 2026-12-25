package com.maglev.engine.browser

import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter

/**
 * The rules of Save as PDF: when a page may go to Android's print screen, and what the file is called. The model is
 * specs/save-page/. The answers are part of the boundary (handbook/engine-boundary.md, savePage).
 */
internal object SavePage {
    const val OPENED = "opened"
    const val NO_PAGE = "noPage"
    const val LOADING = "loading"
    const val BUSY = "busy"
    const val NO_PRINT = "noPrint"
    const val FAILED = "failed"

    /** What a page with no title and no site is called, and the only name a private tab gives Android's print queue. */
    private const val PLAIN_NAME = "Web page"
    private const val ENDING = ".pdf"
    // A file name may take 255 bytes; the rest is room for the ending and the " (1)" a file manager adds.
    private const val MAX_BYTES = 200
    private const val MAX_CHARS = 100

    /** Why this page can't go to the print screen now, or null when it can. */
    fun refusal(page: Boolean, loading: Boolean, saving: Boolean): String? = when {
        // A page printed before it has loaded comes out cut off or blank:
        // https://developer.android.com/training/printing/html-docs
        loading -> LOADING
        !page -> NO_PAGE
        saving -> BUSY
        else -> null
    }

    /** The page's title as a PDF file name, or its site when it has none. */
    fun fileName(title: String?, url: String?): String {
        val name = clean(title).ifEmpty { clean(HttpsFirst.hostOf(url)?.let { HttpsFirst.bareHost(it) }) }.ifEmpty { PLAIN_NAME }
        return if (name.endsWith(ENDING, ignoreCase = true)) name else name + ENDING
    }

    /** The name Android shows in its print queue and notifications. A private tab's title stays out of both. */
    fun jobName(fileName: String, privateMode: Boolean): String =
        if (privateMode) PLAIN_NAME else fileName.removeSuffix(ENDING)

    /** Safe as a file name. Unlike a download's name, a slash in a title is no folder: both sides stay. */
    private fun clean(raw: String?): String {
        if (raw == null) return ""
        val spaced = raw.map { if (it.isISOControl() || it in "/\\<>:\"|?*") ' ' else it }.joinToString("")
        return PageFileName.clean(cut(spaced.replace(Regex(" +"), " ").trim()))
    }

    /** At most [MAX_CHARS] characters and [MAX_BYTES] bytes, never ending in half a character. */
    private fun cut(s: String): String {
        var end = 0
        var chars = 0
        var bytes = 0
        while (end < s.length && chars < MAX_CHARS) {
            val point = s.codePointAt(end)
            bytes += when {
                point < 0x80 -> 1
                point < 0x800 -> 2
                point < 0x10000 -> 3
                else -> 4
            }
            if (bytes > MAX_BYTES) break
            end += Character.charCount(point)
            chars++
        }
        return s.substring(0, end)
    }
}

/**
 * Stands between Android's print screen and the page. The print screen asks for the PDF on its own time, so the page can
 * be gone by then: such a question is answered "failed", which the print screen shows, and the page is not touched. What
 * WebView throws ends the same way. It throws "printing is already pending" when it is asked again while it still writes:
 * https://chromium.googlesource.com/chromium/src/+/refs/heads/main/android_webview/java/src/org/chromium/android_webview/AwPdfExporter.java
 * Android makes every call here on the main thread.
 */
internal class SavePageAdapter(
    private val page: PrintDocumentAdapter,
    private val finished: () -> Unit,
) : PrintDocumentAdapter() {
    private var gone = false

    /** The page is about to be destroyed: nothing is passed on to it after this. */
    fun pageGone() {
        gone = true
    }

    override fun onStart() {
        if (!gone) page.onStart()
    }

    override fun onLayout(
        oldAttributes: PrintAttributes?,
        newAttributes: PrintAttributes?,
        cancellationSignal: CancellationSignal?,
        callback: LayoutResultCallback,
        extras: Bundle?,
    ) {
        if (gone) {
            callback.onLayoutFailed(null)
            return
        }
        try {
            page.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras)
        } catch (e: RuntimeException) {
            callback.onLayoutFailed(null)
        }
    }

    override fun onWrite(
        pages: Array<out PageRange>?,
        destination: ParcelFileDescriptor?,
        cancellationSignal: CancellationSignal?,
        callback: WriteResultCallback,
    ) {
        if (gone) {
            callback.onWriteFailed(null)
            return
        }
        try {
            page.onWrite(pages, destination, cancellationSignal, callback)
        } catch (e: RuntimeException) {
            callback.onWriteFailed(null)
        }
    }

    override fun onFinish() {
        if (!gone) page.onFinish()
        finished()
    }
}
