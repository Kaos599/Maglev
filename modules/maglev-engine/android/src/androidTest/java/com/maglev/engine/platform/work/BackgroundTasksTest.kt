package com.maglev.engine.platform.work

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The Kotlin background-task scheduling on a real device: registering enqueues the
 * WorkManager job, and unregistering cancels it. WorkManager answers asynchronously, so each
 * expectation is awaited rather than read once.
 */
@RunWith(AndroidJUnit4::class)
class BackgroundTasksTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val task = "unit-test-watch-task"

    private fun await(expected: Boolean) {
        val deadline = System.currentTimeMillis() + 10_000
        while (System.currentTimeMillis() < deadline && BackgroundTasks.isRegistered(context, task) != expected) {
            Thread.sleep(100)
        }
    }

    @Test
    fun registerThenUnregister() {
        BackgroundTasks.unregister(context, task)
        await(false)
        assertFalse("clean start", BackgroundTasks.isRegistered(context, task))

        BackgroundTasks.register(context, task, 15)
        await(true)
        assertTrue("registered", BackgroundTasks.isRegistered(context, task))

        BackgroundTasks.unregister(context, task)
        await(false)
        assertFalse("unregistered", BackgroundTasks.isRegistered(context, task))
    }
}
