package com.maglev.engine.videosites

import com.yausername.youtubedl_android.YoutubeDLException
import java.io.IOException

internal enum class ReaderFailure { READER, JAVASCRIPT }

/** youtubedl-android 0.18.1 wraps ProcessBuilder.start's IOException. A nonzero exit carries stderr alone. */
internal fun readerLaunchFailed(error: Throwable): Boolean =
    error is YoutubeDLException && error.cause is IOException

internal fun readerFailure(error: Throwable, youtube: Boolean, jsWorks: () -> Boolean): ReaderFailure? = when {
    readerLaunchFailed(error) -> ReaderFailure.READER
    youtube && !jsWorks() -> ReaderFailure.JAVASCRIPT
    else -> null
}
