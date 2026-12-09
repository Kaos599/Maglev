package com.maglev.engine.platform.work

import android.content.Context
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkInfo
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/**
 * expo-background-task replacement: one periodic WorkManager job per registered JS task.
 * WorkManager's shortest period is 15 minutes; a shorter ask is raised to it.
 */
internal object BackgroundTasks {
    private const val MIN_INTERVAL_MINUTES = 15L

    private fun uniqueName(task: String) = "maglev-task-$task"

    fun register(context: Context, task: String, intervalMinutes: Long) {
        val data = Data.Builder().putString(BackgroundTaskWorker.EXTRA_TASK, task).build()
        val request = PeriodicWorkRequestBuilder<BackgroundTaskWorker>(
            intervalMinutes.coerceAtLeast(MIN_INTERVAL_MINUTES),
            TimeUnit.MINUTES,
        )
            .setInputData(data)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        // UPDATE keeps one job per task and applies a new interval without a cancel/reschedule gap.
        WorkManager.getInstance(context)
            .enqueueUniquePeriodicWork(uniqueName(task), ExistingPeriodicWorkPolicy.UPDATE, request)
    }

    fun unregister(context: Context, task: String) {
        WorkManager.getInstance(context).cancelUniqueWork(uniqueName(task))
    }

    fun isRegistered(context: Context, task: String): Boolean {
        val infos = WorkManager.getInstance(context).getWorkInfosForUniqueWork(uniqueName(task)).get()
        return infos.any { it.state == WorkInfo.State.ENQUEUED || it.state == WorkInfo.State.RUNNING }
    }
}
