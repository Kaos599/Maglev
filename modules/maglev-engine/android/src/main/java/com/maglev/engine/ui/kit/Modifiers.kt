package com.maglev.engine.ui.kit

import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.clearAndSetSemantics

/** The React Native `testID`, only when there is one. */
internal fun Modifier.testTagIf(tag: String?): Modifier = if (tag == null) this else testTag(tag)

/**
 * Keeps a child out of the accessibility tree. Use it on the text inside a control that already
 * sets its own contentDescription, so TalkBack reads the control once, not the label twice.
 */
internal fun Modifier.a11yHidden(): Modifier = clearAndSetSemantics {}
