package com.maglev.engine.ui.screens.settings

/**
 * One choice in a chip group: the saved value and what it says. Its own file so the copy that
 * lists options stays plain Kotlin (the group itself is a composable).
 */
internal data class SettingsOption<T>(val value: T, val label: String)
