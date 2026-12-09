package com.maglev.engine.platform.work

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters

/**
 * The WorkManager job for one registered JS task: it starts the headless JS service that runs
 * the task and reports success. A refused service start is retried rather than lost.
 */
class BackgroundTaskWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val task = inputData.getString(EXTRA_TASK) ?: return Result.failure()
        return try {
            applicationContext.startService(WatchTaskService.intent(applicationContext, task))
            Result.success()
        } catch (t: Throwable) {
            // The system refused the service start (background limit): try again later.
            Result.retry()
        }
    }

    companion object {
        const val EXTRA_TASK = "taskName"
    }
}
