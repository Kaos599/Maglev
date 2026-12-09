import { AppRegistry } from 'react-native';
import { callNative } from './bridge.ts';

/**
 * The expo-background-task and expo-task-manager calls the app uses, in the same shape.
 *
 * A task is a JS function. The Kotlin side (platform/work) schedules a WorkManager job; when it
 * fires, a headless JS run asks AppRegistry for the task by name and runs it. So a task must be
 * defined in global scope, from the app entry, before any screen renders.
 */

export enum BackgroundTaskResult {
  Success = 1,
  Failed = 2,
}

export type TaskExecutor = () => Promise<BackgroundTaskResult>;

const executors = new Map<string, TaskExecutor>();

export function defineTask(name: string, executor: TaskExecutor): void {
  executors.set(name, executor);
  AppRegistry.registerHeadlessTask(name, () => async () => {
    const run = executors.get(name);
    // React Native's headless task returns nothing; the executor's result is its own bookkeeping.
    if (run) await run();
  });
}

export async function registerTaskAsync(name: string, options: { minimumInterval?: number } = {}): Promise<void> {
  // expo's default is once a day, in minutes.
  await callNative('backgroundTaskRegister', name, options.minimumInterval ?? 24 * 60);
}

export async function unregisterTaskAsync(name: string): Promise<void> {
  await callNative('backgroundTaskUnregister', name);
}

export async function isTaskRegisteredAsync(name: string): Promise<boolean> {
  return (await callNative<boolean>('backgroundTaskIsRegistered', name)) ?? false;
}
