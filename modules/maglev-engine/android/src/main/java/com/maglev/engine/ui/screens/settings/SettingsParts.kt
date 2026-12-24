package com.maglev.engine.ui.screens.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.runtime.Composable
import com.maglev.engine.ui.kit.SectionHeader
import com.maglev.engine.ui.theme.MaglevSpacing

/** A SectionHeader, then the section's cards (and an optional caption under them). */
@Composable
internal fun SettingsSection(
    title: String,
    caption: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(MaglevSpacing.sm)) {
        SectionHeader(title)
        content()
        if (caption != null) SettingsCaption(caption)
    }
}
