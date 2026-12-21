package com.maglev.engine.ui.screens.search

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.maglev.engine.ui.kit.Button
import com.maglev.engine.ui.kit.ButtonVariant
import com.maglev.engine.ui.kit.Chip
import com.maglev.engine.ui.kit.ChipRole
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.kit.SegmentedControl
import com.maglev.engine.ui.kit.SegmentOption
import com.maglev.engine.ui.kit.Sheet
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTypeSize
import kotlinx.coroutines.launch

/**
 * The Search screen's sheets, each a port of its React Native part: UnansweredSheet,
 * SortFilterSheet with CustomSizeSheet, ResultPreviewSheet and the risky-source confirm.
 * They are presentational: the screen owns every value and passes changes back.
 */

/** Which link the preview can pass on: a magnet or a plain file link. */
internal enum class LinkKind { MAGNET, FILE }

/** The preview's two link actions, so each button knows which one is running. */
internal enum class PreviewAction { SHARE, COPY }

/** Which sources did not respond, each with a plain reason. */
@Composable
internal fun UnansweredSheet(sources: List<UnansweredSource>?, onClose: () -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    Sheet(visible = sources != null, onClose = onClose, title = SearchCopy.unansweredTitle, subtitle = SearchCopy.unansweredSubtitle) {
        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            for (s in sources ?: emptyList()) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 44.dp)
                        .padding(vertical = 2.dp)
                        .semantics(mergeDescendants = true) { contentDescription = SearchCopy.unansweredRow(s.name, s.reason) },
                    verticalArrangement = Arrangement.Center,
                ) {
                    KitText(s.name, type.body, colors.text, fontSize = MaglevTypeSize.lg)
                    KitText(s.reason, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                }
            }
            Button(SearchCopy.close, onClose, variant = ButtonVariant.Secondary, fullWidth = true)
        }
    }
}

/**
 * Sort, source, size and the no-one-sharing switch. The size slider is not here (the kit has no
 * RangeSlider yet): the filter in use is shown, and the custom size sheet sets it.
 */
@Composable
internal fun SortFilterSheet(
    visible: Boolean,
    onClose: () -> Unit,
    sort: SortKey,
    onSortChange: (SortKey) -> Unit,
    sources: List<Pair<String, Int>>,
    sourceName: (String) -> String,
    sourceFilter: String?,
    onSourceChange: (String?) -> Unit,
    sizeFilter: SizeFilter,
    onSizeFilterChange: (SizeFilter) -> Unit,
    hideNoShare: Boolean,
    onHideNoShareChange: (Boolean) -> Unit,
    shownCount: Int,
    totalCount: Int,
    onReset: () -> Unit,
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    var customOpen by remember { mutableStateOf(false) }
    val dirty = sort != SortKey.BEST || sourceFilter != null || hasSizeFilter(sizeFilter) || !hideNoShare
    Sheet(visible = visible, onClose = onClose, title = SearchCopy.sortAndFilter) {
        Column {
            SectionHeader(SearchCopy.sortBy)
            Column(Modifier.selectableGroup().semantics { contentDescription = SearchCopy.sortBy }) {
                for (s in SortKey.entries) {
                    ListRow(
                        title = SearchCopy.sortLabel(s),
                        subtitle = SearchCopy.sortCaption(s),
                        selected = sort == s,
                        onPress = { onSortChange(s) },
                    )
                }
            }
            if (sources.size > 1) {
                SectionHeader(SearchCopy.source)
                KitText(
                    SearchCopy.sourceCaption,
                    type.body,
                    colors.textMuted,
                    Modifier.padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
                    MaglevTypeSize.sm,
                )
                Row(
                    Modifier
                        .padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs)
                        .selectableGroup()
                        .semantics { contentDescription = SearchCopy.source },
                    horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
                ) {
                    Chip(SearchCopy.all, selected = sourceFilter == null, onPress = { onSourceChange(null) }, role = ChipRole.Radio)
                    for ((id, count) in sources) {
                        Chip(sourceName(id), selected = sourceFilter == id, count = count, onPress = { onSourceChange(id) }, role = ChipRole.Radio)
                    }
                }
            }
            SectionHeader(SearchCopy.size)
            KitText(
                sizeLabel(sizeFilter),
                type.mono,
                colors.text,
                Modifier.padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
                MaglevTypeSize.base,
            )
            Box(Modifier.padding(horizontal = MaglevSpacing.sm)) {
                Button(SearchCopy.customSize, { customOpen = true }, variant = ButtonVariant.Ghost)
            }
            KitText(
                SearchCopy.unknownSizeNote,
                type.body,
                colors.textMuted,
                Modifier.padding(horizontal = MaglevSpacing.lg, vertical = MaglevSpacing.xs),
                MaglevTypeSize.sm,
            )
            ListRow(
                title = SearchCopy.hideNoShare,
                subtitle = SearchCopy.hideNoShareBody,
                accessory = { Toggle(hideNoShare, onHideNoShareChange, accessibilityLabel = SearchCopy.hideNoShare) },
            )
            Column(Modifier.padding(top = MaglevSpacing.md), verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                KitText(
                    SearchCopy.showing(shownCount, totalCount),
                    type.body,
                    colors.textMuted,
                    Modifier.padding(horizontal = MaglevSpacing.lg),
                    MaglevTypeSize.sm,
                )
                Row(Modifier.padding(horizontal = MaglevSpacing.lg), horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(SearchCopy.done, onClose, fullWidth = true, modifier = Modifier.weight(1f))
                    if (dirty) Button(SearchCopy.reset, onReset, variant = ButtonVariant.Ghost, fullWidth = true, modifier = Modifier.weight(1f))
                }
            }
        }
    }
    CustomSizeSheet(
        visible = customOpen,
        onClose = { customOpen = false },
        current = sizeFilter,
        onApply = {
            onSizeFilterChange(it)
            customOpen = false
        },
    )
}

/** Type a smallest and a largest size. What you type is a draft: nothing is filtered until Apply. */
@Composable
internal fun CustomSizeSheet(visible: Boolean, onClose: () -> Unit, current: SizeFilter, onApply: (SizeFilter) -> Unit) {
    var minText by remember { mutableStateOf("") }
    var minUnit by remember { mutableStateOf("MB") }
    var maxText by remember { mutableStateOf("") }
    var maxUnit by remember { mutableStateOf("GB") }
    // Only on open: a later change to `current` must not overwrite what you are typing.
    LaunchedEffect(visible) {
        if (!visible) return@LaunchedEffect
        val lo = fieldFor(current.minBytes, "MB")
        val hi = fieldFor(current.maxBytes, "GB")
        minText = lo.first
        minUnit = lo.second
        maxText = hi.first
        maxUnit = hi.second
    }
    val check = remember(minText, minUnit, maxText, maxUnit) { checkCustomSize(readSize(minText, minUnit), readSize(maxText, maxUnit)) }
    val filter = check.filter
    val unitOptions = SIZE_UNITS.map { SegmentOption(it, it) }
    Sheet(visible = visible, onClose = onClose, title = SearchCopy.customSize, subtitle = SearchCopy.customSizeSubtitle) {
        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.lg)) {
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                TextField(
                    value = minText,
                    onValueChange = { minText = it },
                    label = SearchCopy.smallest,
                    placeholder = SearchCopy.noMinimum,
                    error = check.minError?.let(SearchCopy::sizeError),
                    clearable = true,
                    clearLabel = SearchCopy.clearSmallest,
                    mono = true,
                    onSurface = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                SegmentedControl(unitOptions, minUnit, { minUnit = it }, accessibilityLabel = SearchCopy.smallestUnit)
            }
            Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                TextField(
                    value = maxText,
                    onValueChange = { maxText = it },
                    label = SearchCopy.largest,
                    placeholder = SearchCopy.noMaximum,
                    error = check.maxError?.let(SearchCopy::sizeError),
                    clearable = true,
                    clearLabel = SearchCopy.clearLargest,
                    mono = true,
                    onSurface = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                SegmentedControl(unitOptions, maxUnit, { maxUnit = it }, accessibilityLabel = SearchCopy.largestUnit)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                Button(
                    SearchCopy.apply,
                    { filter?.let(onApply) },
                    fullWidth = true,
                    disabled = filter == null,
                    modifier = Modifier.weight(1f),
                )
                Button(SearchCopy.cancel, onClose, variant = ButtonVariant.Secondary, fullWidth = true, modifier = Modifier.weight(1f))
            }
        }
    }
}

/**
 * One result before adding it: size, people, source and age, what a low share means, Add, and
 * Share / Copy / Open page when the result has a link. Port of ResultPreviewSheet.tsx.
 */
@Composable
internal fun ResultPreviewSheet(
    result: SearchResult?,
    onClose: () -> Unit,
    onAdd: () -> Unit,
    linkKind: LinkKind?,
    getLink: (suspend (SearchResult) -> String)?,
    sourceName: (String) -> String,
    added: Boolean = false,
    onOpenPage: ((String) -> Unit)? = null,
    now: Long = System.currentTimeMillis(),
) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf<PreviewAction?>(null) }
    var failed by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    val noun = if (linkKind == LinkKind.FILE) SearchCopy.fileLink else SearchCopy.magnetLink
    val hint = result?.let { sharingHint(it.seeders) }
    val lines =
        if (result == null) {
            emptyList()
        } else {
            listOf(
                SearchCopy.sizeRow to (if (result.sizeBytes != null && result.sizeBytes != 0L) formatBytes(result.sizeBytes) else SearchCopy.unknown),
                SearchCopy.people to sharingWords(result.seeders, result.leechers),
                SearchCopy.sourceRow to result.sources.joinToString(" · ") { sourceName(it) },
                SearchCopy.addedRow to (formatAge(result.publishedAt, now).takeIf { it.isNotEmpty() }?.let(SearchCopy::ageAgo) ?: SearchCopy.unknown),
            )
        }
    val run: (PreviewAction) -> Unit = { action ->
        val r = result
        val link = getLink
        if (r == null || link == null || busy != null) {
            Unit
        } else {
            busy = action
            failed = false
            scope.launch {
                try {
                    val url = link(r)
                    if (action == PreviewAction.SHARE) shareLink(context, url) else clipboard.setText(AnnotatedString(url))
                    if (action == PreviewAction.COPY) copied = true
                } catch (_: Throwable) {
                    failed = true
                } finally {
                    busy = null
                }
            }
        }
    }
    Sheet(visible = result != null, onClose = onClose, title = result?.name.orEmpty()) {
        Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            for ((key, value) in lines) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    KitText(key, type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
                    KitText(
                        value,
                        type.mono,
                        colors.text,
                        Modifier.weight(1f),
                        MaglevTypeSize.md,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (hint != null) KitText(hint, type.body, colors.warning, fontSize = MaglevTypeSize.md)
            Button(
                if (added) SearchCopy.alreadyAdded else SearchCopy.add,
                onAdd,
                icon = "download",
                fullWidth = true,
                disabled = added,
            )
            if (linkKind != null && getLink != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
                    Button(
                        SearchCopy.share,
                        { run(PreviewAction.SHARE) },
                        icon = "share",
                        variant = ButtonVariant.Secondary,
                        fullWidth = true,
                        stacked = true,
                        loading = busy == PreviewAction.SHARE,
                        disabled = busy != null && busy != PreviewAction.SHARE,
                        accessibilityLabel = SearchCopy.shareNoun(noun),
                        modifier = Modifier.weight(1f),
                    )
                    Button(
                        SearchCopy.copy,
                        { run(PreviewAction.COPY) },
                        icon = if (copied) "check" else "copy",
                        variant = ButtonVariant.Secondary,
                        fullWidth = true,
                        stacked = true,
                        loading = busy == PreviewAction.COPY,
                        disabled = busy != null && busy != PreviewAction.COPY,
                        accessibilityLabel = SearchCopy.copyNoun(noun),
                        modifier = Modifier.weight(1f),
                    )
                }
            }
            if (result?.detailUrl != null && onOpenPage != null) {
                Button(
                    SearchCopy.openPage,
                    { result.detailUrl?.let(onOpenPage) },
                    icon = "network",
                    variant = ButtonVariant.Secondary,
                    fullWidth = true,
                    stacked = true,
                    accessibilityLabel = SearchCopy.openSourcePage,
                )
            }
            if (busy != null) {
                KitText(SearchCopy.getting(noun), type.body, colors.textMuted, fontSize = MaglevTypeSize.md)
            } else if (failed) {
                KitText(SearchCopy.couldNotGet(noun), type.body, colors.danger, fontSize = MaglevTypeSize.md)
            }
        }
    }
}

/** Asks first: a source known for fake or harmful uploads. */
@Composable
internal fun RiskySourceSheet(visible: Boolean, reason: String?, onAddAnyway: () -> Unit, onCancel: () -> Unit) {
    Sheet(visible = visible, onClose = onCancel, title = SearchCopy.riskyTitle, subtitle = reason) {
        Row(horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
            Button(SearchCopy.addAnyway, onAddAnyway, fullWidth = true, modifier = Modifier.weight(1f))
            Button(SearchCopy.cancel, onCancel, variant = ButtonVariant.Secondary, fullWidth = true, modifier = Modifier.weight(1f))
        }
    }
}

/** The system share sheet with one text link. */
private fun shareLink(context: Context, link: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, link)
    }
    context.startActivity(Intent.createChooser(send, null))
}
