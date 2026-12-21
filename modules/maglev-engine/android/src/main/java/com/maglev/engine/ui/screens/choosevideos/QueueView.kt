package com.maglev.engine.ui.screens.choosevideos

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.platform.navigation.ComposeNavigation
import com.maglev.engine.platform.navigation.Href
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonSize
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.EmptyBlock
import com.maglev.engine.ui.kit.EmptyBlockAction
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** One poll of a running queue. */
private const val POLL_MS = 1000L

/** A failed queue read is asked again this often, this many times, before the screen says the list is gone. */
private const val READ_RETRY_MS = 1000L
private const val READ_RETRIES = 15

/**
 * Choose videos with a queue id: the queue's progress, then its results, and what to do about
 * them (app/choose-videos.tsx, QueueView). A link batch is titled Links and gets its entries from
 * the one-queue call; a playlist queue is titled after the playlist.
 */
@Composable
internal fun QueueView(
    id: String,
    onClose: () -> Unit,
    navigation: ComposeNavigation,
    host: ChooseVideosHost,
    prefs: VideoPrefs,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    // The queue screen keeps the video words even for a music queue, exactly as the RN one does.
    val copy = remember { playlistCopy(music = false) }
    var queue by remember { mutableStateOf<VideoQueueModel?>(null) }
    var gone by remember { mutableStateOf(false) }
    var stopping by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var refused by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }
    val scope = androidx.compose.runtime.rememberCoroutineScope()

    // The poll: an ended queue never changes again, so it stops with it.
    LaunchedEffect(id, reload) {
        var failedReads = 0
        while (true) {
            val res = host.workList()
            if (!res.ok) {
                // A read that failed says nothing about the queue: ask again before claiming it is gone.
                failedReads++
                if (failedReads >= READ_RETRIES) {
                    gone = true
                    return@LaunchedEffect
                }
                delay(READ_RETRY_MS)
                continue
            }
            failedReads = 0
            val found = res.queues.firstOrNull { it.id == id }
            if (found == null) {
                gone = true
                return@LaunchedEffect
            }
            // The list carries a batch's counts only; its entries come from the one-queue call.
            var shown = found
            if (found.batch) {
                val full = host.linkQueueGet(id)
                if (full.ok && full.queue != null) shown = full.queue
            }
            queue = shown
            if (!found.running) return@LaunchedEffect
            delay(POLL_MS)
        }
    }

    if (gone && queue == null) {
        ChooseVideosPage(copy.title, onClose) {
            EmptyBlock(
                icon = "warning",
                title = copy.gone,
                primary = EmptyBlockAction(copy.done, onClose),
            )
        }
        return
    }
    val q = queue
    if (q == null) {
        ChooseVideosPage(copy.title, onClose) {
            Column(
                Modifier.fillMaxSize(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg, Alignment.CenterVertically),
            ) {
                KitText(
                    copy.reading,
                    type.bodyStrong,
                    colors.text,
                    Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    MaglevTypeSize.xl,
                    textAlign = TextAlign.Center,
                )
            }
        }
        return
    }

    val retryable = retryableCount(q)
    val retryLabel = queueRetryLabel(q, copy)
    val stoppedLine = queueStoppedLine(q)
    val needAccount = if (q.batch) 0 else needAccountCount(q)

    fun retryFailedHere(entryId: String?) {
        if (busy) return
        busy = true
        scope.launch {
            val res = host.retryFailed(id, entryId)
            busy = false
            if (!res.ok) {
                refused = true
            } else {
                refused = false
                reload++
            }
        }
    }

    ChooseVideosPage(if (q.batch) linkBatchCopy.detailsTitle else q.title.ifEmpty { copy.title }, onClose) {
        LazyColumn(Modifier.weight(1f)) {
            item {
                Column(
                    Modifier.fillMaxWidth().padding(MaglevSpacing.lg),
                    verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    KitText(
                        queueHeadline(q, copy),
                        type.bodyStrong,
                        colors.text,
                        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        MaglevTypeSize.lg,
                    )
                    if (stoppedLine != null) KitText(stoppedLine, type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                    if (needAccount > 0 && !q.running) {
                        KitText(signInCopy.queueNeedAccount(needAccount), type.body, colors.textMuted, fontSize = MaglevTypeSize.sm)
                    }
                    if (refused) KitText(signInCopy.queueRetryFailed, type.body, colors.danger, fontSize = MaglevTypeSize.md)
                    if (q.running && q.usesAccount) {
                        Button(
                            label = signInCopy.queueStopAccount,
                            variant = ButtonVariant.Secondary,
                            disabled = busy,
                            onPress = {
                                if (!busy) {
                                    busy = true
                                    scope.launch {
                                        host.stopAccount(id)
                                        busy = false
                                        reload++
                                    }
                                }
                            },
                        )
                    }
                    if (q.running) {
                        Button(
                            label = if (stopping) copy.stopping else copy.stopAdding,
                            variant = ButtonVariant.Secondary,
                            disabled = stopping,
                            onPress = {
                                if (!stopping) {
                                    stopping = true
                                    scope.launch { host.stopQueue(id) }
                                }
                            },
                        )
                    }
                }
            }
            itemsIndexed(q.entries, key = { i, e -> "${e.id}-$i" }) { index, item ->
                val failed = item.result == "failed"
                val canRetryOne = canRetryOne(q, item)
                Row(
                    Modifier
                        .padding(horizontal = MaglevSpacing.lg)
                        .padding(bottom = MaglevSpacing.sm)
                        .fillMaxWidth()
                        .background(colors.surface, RoundedCornerShape(MaglevRadius.md))
                        .border(1.dp, colors.border, RoundedCornerShape(MaglevRadius.md))
                        .padding(MaglevSpacing.md),
                    horizontalArrangement = Arrangement.spacedBy(if (canRetryOne) MaglevSpacing.md else 0.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        KitText(
                            "${index + 1}. ${item.title}",
                            type.mono,
                            colors.text,
                            fontSize = MaglevTypeSize.md,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val meta =
                            if (q.batch && failed) {
                                batchFailureLabel(item.code) ?: entryResultLabel(item, linkBatchCopy.results, linkBatchCopy.failedByKind)
                            } else {
                                entryResultLabel(item, if (q.batch) linkBatchCopy.results else playlistResultLabels(copy))
                            }
                        KitText(
                            meta,
                            type.mono,
                            if (failed) colors.danger else colors.textMuted,
                            Modifier.padding(top = MaglevSpacing.xs),
                            MaglevTypeSize.sm,
                        )
                    }
                    if (canRetryOne) {
                        Button(
                            label = copy.tryAgain,
                            variant = ButtonVariant.Secondary,
                            disabled = busy,
                            onPress = { if (!busy) retryFailedHere(item.id) },
                        )
                    }
                }
            }
        }
        if (q.settled) {
            Column {
                Box(Modifier.fillMaxWidth().height(1.dp).background(colors.border))
                Column(Modifier.padding(MaglevSpacing.lg), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    if (canTryWithAccount(q)) {
                        Button(
                            label = signInCopy.queueTryWithAccount,
                            size = ButtonSize.Lg,
                            fullWidth = true,
                            disabled = busy,
                            onPress = {
                                if (!busy) {
                                    busy = true
                                    scope.launch {
                                        val res = host.retryWithAccount(id)
                                        refused = !res.ok
                                        busy = false
                                        if (res.ok) reload++
                                    }
                                }
                            },
                        )
                    }
                    if (retryable > 0 && retryLabel != null) {
                        Button(
                            label = retryLabel,
                            variant = ButtonVariant.Secondary,
                            size = ButtonSize.Lg,
                            fullWidth = true,
                            disabled = busy,
                            onPress = {
                                if (busy) return@Button
                                if (q.state == "done") {
                                    retryFailedHere(null)
                                    return@Button
                                }
                                val request = retryRequest(q, prefs, music = false) ?: return@Button
                                busy = true
                                scope.launch {
                                    val res = host.startQueue(request)
                                    if (!res.ok) {
                                        busy = false
                                        return@launch
                                    }
                                    host.dismiss(id)
                                    navigation.replace(Href.Named("/choose-videos", mapOf("queue" to res.id)))
                                }
                            },
                        )
                    }
                    Button(
                        label = copy.done,
                        size = ButtonSize.Lg,
                        fullWidth = true,
                        disabled = busy,
                        onPress = {
                            if (!busy) {
                                busy = true
                                scope.launch {
                                    host.dismiss(id)
                                    onClose()
                                }
                            }
                        },
                    )
                }
            }
        }
    }
}
