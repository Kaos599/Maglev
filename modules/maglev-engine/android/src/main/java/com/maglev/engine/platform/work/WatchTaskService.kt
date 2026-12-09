package com.maglev.engine.platform.work

import android.content.Context
import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs one registered JS task in a headless JS context, started by [BackgroundTaskWorker].
 * The task key is the name the TS facade registered with AppRegistry (platform/work.ts).
 */
class WatchTaskService : HeadlessJsTaskService() {
    override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
        val name = intent?.getStringExtra(EXTRA_TASK) ?: return null
        return HeadlessJsTaskConfig(name, Arguments.createMap(), TASK_TIMEOUT_MS, true)
    }

    companion object {
        const val EXTRA_TASK = "taskName"
        private const val TASK_TIMEOUT_MS = 10 * 60 * 1000L

        fun intent(context: Context, task: String): Intent =
            Intent(context, WatchTaskService::class.java).putExtra(EXTRA_TASK, task)
    }
}
