package com.maglev.engine.platform.work

import android.content.Context
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * The background-task entries the TypeScript facade calls (platform/work.ts). They live apart
 * from MaglevEngineModule.definition() for the same 64 KB reason as the other parts.
 *
 * The JS task itself is registered with AppRegistry in the headless run, so these only schedule
 * and inspect the WorkManager job.
 */
internal fun ModuleDefinitionBuilder.backgroundTaskFunctions(context: () -> Context?) {
    AsyncFunction("backgroundTaskRegister") { task: String, intervalMinutes: Double ->
        context()?.let { BackgroundTasks.register(it, task, intervalMinutes.toLong()) }
    }
    AsyncFunction("backgroundTaskUnregister") { task: String ->
        context()?.let { BackgroundTasks.unregister(it, task) }
    }
    AsyncFunction("backgroundTaskIsRegistered") { task: String ->
        context()?.let { BackgroundTasks.isRegistered(it, task) } ?: false
    }
}
