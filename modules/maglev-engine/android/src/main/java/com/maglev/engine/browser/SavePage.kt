package com.maglev.engine.browser

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import com.maglev.engine.R
import com.maglev.engine.text
import java.net.IDN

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
    private val PLAIN_NAME get() = clean(text(R.string.maglev_save_page_fallback)).ifBlank { SAFE_PAGE_NAME }
    private const val SAFE_PAGE_NAME = "Web page" // i18n-ok: Safe basename when the translation has no usable characters
    private const val ENDING = ".pdf" // i18n-ok: PDF filename extension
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
        val name = clean(title?.takeUnless { isAddress(it, url) }).ifEmpty { clean(HttpsFirst.hostOf(url)?.let { HttpsFirst.bareHost(it) }) }.ifEmpty { PLAIN_NAME }
        return if (name.endsWith(ENDING, ignoreCase = true)) name else name + ENDING
    }

    /**
     * WebView gives a page without a title its own address as one, without https:// and www. but with the query, and that
     * can hold a sign-in code. It is no name for a file that gets shared.
     * https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/browser/renderer_host/navigation_entry_impl.cc
     */
    private fun isAddress(title: String, url: String?): Boolean {
        val host = HttpsFirst.hostOf(url)?.let { HttpsFirst.bareHost(it) } ?: return false
        val text = title.trim().trimStart { it.category == CharCategory.FORMAT }
            .replaceFirst(Regex("^https?://", RegexOption.IGNORE_CASE), "").replaceFirst(Regex("^www\\.", RegexOption.IGNORE_CASE), "") // i18n-ok: patterns for URL scheme and host prefix
        // A name in other letters is xn-- in the address and can be readable in the title.
        val readable = try { IDN.toUnicode(host) } catch (_: IllegalArgumentException) { host }
        return listOf(host, "[$host]", readable).any { name ->
            text.startsWith(name, ignoreCase = true) && Regex("(?:[/?#]|:\\d|$).*", RegexOption.DOT_MATCHES_ALL).matches(
                text.substring(name.length).trimEnd { it.category == CharCategory.FORMAT },
            )
        }
    }

    /**
     * The name of the print job, which Android shows in its print queue and notifications. A private tab's title stays out
     * of both. It is still the file name the print screen suggests, and a real printer's app gets that name too.
     */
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
 * One save: a page and the print screen opened for it. Each save has its own, so what Android says late about an earlier
 * one never ends the next. Main thread.
 *
 * The print screen asks for the PDF on its own time, so the page can be gone by then: such a question is answered "failed",
 * which the print screen shows, and the page is not touched. What WebView throws ends the same way. It throws "printing is
 * already pending" when it is asked again while it still writes:
 * https://chromium.googlesource.com/chromium/src/+/refs/heads/main/android_webview/java/src/org/chromium/android_webview/AwPdfExporter.java
 */
internal class PageSave(private val onEnd: () -> Unit = {}) {
    /** Save as PDF is refused for this page while its print screen is open, and the page is drawn for paper. */
    var open = true
        private set
    private var gone = false

    /** The print screen has closed: Android said so, or Maglev's screen is in front again. */
    fun ended() {
        if (!open) return
        open = false
        onEnd()
    }

    /** The tab closes or shows another page: the print screen gets nothing more from it. */
    fun pageGone() {
        gone = true
    }

    fun ask(failed: () -> Unit, question: () -> Unit) {
        if (gone) {
            failed()
            return
        }
        try {
            question()
        } catch (e: RuntimeException) {
            failed()
        }
    }
}

/**
 * Sees a print screen close when Android doesn't say so: going back while it still starts, or a print service that dies,
 * never reaches [SavePageAdapter.onFinish]. The print screen runs on top of [screen], in the same task, so Maglev's screen
 * is resumed only once it has gone. The focus of the window says less: closing the page menu gives that back too.
 * https://github.com/aosp-mirror/platform_frameworks_base/blob/main/packages/PrintSpooler/src/com/android/printspooler/ui/PrintActivity.java (doFinish)
 */
internal class SavePageWatch(private val screen: Activity, private val save: PageSave) : Application.ActivityLifecycleCallbacks {
    fun start() {
        screen.application?.registerActivityLifecycleCallbacks(this)
    }

    fun stop() {
        screen.application?.unregisterActivityLifecycleCallbacks(this)
    }

    override fun onActivityResumed(activity: Activity) {
        if (activity !== screen) return
        save.ended()
        stop()
    }

    /** Android closes the print screen with the screen it opened from. */
    override fun onActivityDestroyed(activity: Activity) {
        if (activity !== screen) return
        save.pageGone()
        save.ended()
        stop()
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
    override fun onActivityStarted(activity: Activity) = Unit
    override fun onActivityPaused(activity: Activity) = Unit
    override fun onActivityStopped(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
}

/** Stands between Android's print screen and the [page]. Android makes every call here on the main thread. */
internal class SavePageAdapter(
    private val page: PrintDocumentAdapter,
    private val save: PageSave,
) : PrintDocumentAdapter() {
    override fun onStart() = save.ask({}) { page.onStart() }

    override fun onLayout(
        oldAttributes: PrintAttributes?,
        newAttributes: PrintAttributes?,
        cancellationSignal: CancellationSignal?,
        callback: LayoutResultCallback,
        extras: Bundle?,
    ) {
        save.ask({ callback.onLayoutFailed(null) }) {
            page.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras)
        }
    }

    override fun onWrite(
        pages: Array<out PageRange>?,
        destination: ParcelFileDescriptor?,
        cancellationSignal: CancellationSignal?,
        callback: WriteResultCallback,
    ) {
        save.ask({ callback.onWriteFailed(null) }) {
            page.onWrite(pages, destination, cancellationSignal, callback)
        }
    }

    override fun onFinish() {
        save.ask({}) { page.onFinish() }
        save.ended()
    }
}
