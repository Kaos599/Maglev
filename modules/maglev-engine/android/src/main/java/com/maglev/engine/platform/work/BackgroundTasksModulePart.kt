package com.maglev.engine.platform.work

import android.content.Context

/**
 * The background-task entries the TypeScript facade calls (platform/work.ts).
 *
 * The JS task itself is registered with AppRegistry in the headless run, so these only schedule
 * and inspect the WorkManager job.
 */
internal class BackgroundTasksPart(private val context: () -> Context?) {
    fun backgroundTaskRegister(task: String, intervalMinutes: Double) {
        context()?.let { BackgroundTasks.register(it, task, intervalMinutes.toLong()) }
    }

    fun backgroundTaskUnregister(task: String) {
        context()?.let { BackgroundTasks.unregister(it, task) }
    }

    fun backgroundTaskIsRegistered(task: String): Boolean =
        context()?.let { BackgroundTasks.isRegistered(it, task) } ?: false
}
