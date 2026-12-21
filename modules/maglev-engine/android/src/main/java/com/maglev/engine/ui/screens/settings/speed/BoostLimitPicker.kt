package com.maglev.engine.ui.screens.settings.speed

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import com.maglev.engine.ui.data.DEFAULT_BOOST_LIMIT_MB
import com.maglev.engine.ui.kit.KitText
import com.maglev.engine.ui.kit.ListRow
import com.maglev.engine.ui.kit.MaglevHaptic
import com.maglev.engine.ui.kit.PressableScale
import com.maglev.engine.ui.kit.TextField
import com.maglev.engine.ui.kit.Toggle
import com.maglev.engine.ui.kit.a11yHidden
import com.maglev.engine.ui.theme.MaglevRadius
import com.maglev.engine.ui.theme.MaglevSpacing
import com.maglev.engine.ui.theme.MaglevTheme
import com.maglev.engine.ui.theme.MaglevTouch
import com.maglev.engine.ui.theme.MaglevTypeSize

/**
 * The mobile data limit: port of components/settings/BoostLimitPicker.tsx. A switch (off is No
 * limit, saved as 0), and when on a typed amount with a unit button that cycles MB, GB, TB. It
 * takes and gives whole MB. A typed amount is a draft that saves when it is valid, on Done or
 * when the unit changes; an invalid draft is dropped and the last valid limit stays.
 *
 * Divergence: the RN draft also saves on blur and when the screen goes away. The Compose
 * TextField has no blur hook yet, so Done and the unit button are the ways to save.
 */
@Composable
internal fun BoostLimitPicker(valueMb: Int, onChange: (Int) -> Unit) {
    val colors = MaglevTheme.colors
    val type = MaglevTheme.type
    val on = valueMb > 0
    val start = tidyBoostLimit(if (on) valueMb else DEFAULT_BOOST_LIMIT_MB)
    var text by rememberSaveable { mutableStateOf(start.text) }
    var unit by rememberSaveable { mutableStateOf(start.unit) }
    var invalid by rememberSaveable { mutableStateOf(false) }
    // The last limit in use, so turning the switch off and on brings it back.
    var lastMb by rememberSaveable { mutableStateOf(if (on) valueMb else DEFAULT_BOOST_LIMIT_MB) }
    // What this control last saved, so its own save is not mistaken for a change from outside.
    var savedMb by rememberSaveable { mutableStateOf(valueMb) }

    LaunchedEffect(valueMb) {
        if (valueMb <= 0) return@LaunchedEffect
        lastMb = valueMb
        if (valueMb == savedMb) return@LaunchedEffect
        savedMb = valueMb
        val tidy = tidyBoostLimit(valueMb)
        text = tidy.text
        unit = tidy.unit
        invalid = false
    }

    fun save(normalise: Boolean) {
        val mb = boostMbFrom(text, unit)
        invalid = mb == null
        if (mb == null) return
        savedMb = mb
        if (mb != valueMb) onChange(mb)
        if (normalise) {
            val tidy = tidyBoostLimit(mb)
            text = tidy.text
            unit = tidy.unit
        }
    }

    ListRow(
        title = SpeedCopy.boostLimit,
        subtitle = if (on) null else SpeedCopy.boostNoLimit,
        accessory = {
            Toggle(
                value = on,
                onValueChange = { next ->
                    if (!next) {
                        onChange(0)
                    } else {
                        val mb = if (lastMb != 0) lastMb else DEFAULT_BOOST_LIMIT_MB
                        val tidy = tidyBoostLimit(mb)
                        text = tidy.text
                        unit = tidy.unit
                        invalid = false
                        savedMb = mb
                        onChange(mb)
                    }
                },
                accessibilityLabel = SpeedCopy.boostLimit,
            )
        },
    )
    if (!on) return
    Row(
        Modifier.padding(horizontal = MaglevSpacing.lg).padding(bottom = MaglevSpacing.md),
        horizontalArrangement = Arrangement.spacedBy(MaglevSpacing.sm),
        verticalAlignment = Alignment.Top,
    ) {
        TextField(
            value = text,
            onValueChange = {
                text = it
                invalid = false
            },
            modifier = Modifier.weight(1f),
            onSurface = true,
            mono = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { save(normalise = true) }),
            error = if (invalid) SpeedCopy.boostLimitRange else null,
            accessibilityLabel = SpeedCopy.boostLimitAmountLabel,
        )
        PressableScale(
            onPress = {
                unit = nextBoostUnit(unit)
                save(normalise = false)
            },
            haptic = MaglevHaptic.Select,
            shape = RoundedCornerShape(MaglevRadius.md),
            modifier = Modifier.semantics { contentDescription = SpeedCopy.boostLimitUnit(unit) },
        ) {
            Box(
                Modifier
                    .size(MaglevTouch.min)
                    .background(colors.surfaceRaised, RoundedCornerShape(MaglevRadius.md)),
                contentAlignment = Alignment.Center,
            ) {
                KitText(unit, type.mono, colors.text, Modifier.a11yHidden(), MaglevTypeSize.base)
            }
        }
    }
}
