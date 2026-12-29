import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

export const WATCH_TASK = 'maglev-watch-check';
export const TRACKER_TASK = 'maglev-tracker-refresh';
export const BACKUP_TASK = 'maglev-hourly-backup';
const HOURLY_TASKS = [TRACKER_TASK, BACKUP_TASK] as const;
const HOURLY = 60;
let watchMinutes: number | null | undefined;
let pending = Promise.resolve();

type Change = { watchMinutes: number | null } | { task: typeof HOURLY_TASKS[number]; enabled: () => Promise<boolean> };

/** Expo keeps the first pending wake until the last consumer unregisters. */
async function apply(change: Change) {
  const watch = await TaskManager.getTaskOptionsAsync<BackgroundTask.BackgroundTaskOptions | null>(WATCH_TASK);
  const registered = new Set<string>();
  if (watch) registered.add(WATCH_TASK);
  for (const task of HOURLY_TASKS) {
    if (await TaskManager.isTaskRegisteredAsync(task)) registered.add(task);
  }
  const wanted = new Set(registered);
  if ('watchMinutes' in change) watchMinutes = change.watchMinutes;
  else if (await change.enabled()) wanted.add(change.task);
  else wanted.delete(change.task);

  const requested = watchMinutes === undefined ? watch?.minimumInterval : watchMinutes;
  if (requested) wanted.add(WATCH_TASK);
  else wanted.delete(WATCH_TASK);
  const hourly = HOURLY_TASKS.some(task => wanted.has(task));
  const minutes = hourly ? HOURLY : requested;
  // On older installs the first and last registrations can have different intervals.
  const mixed = watch && watch.minimumInterval !== HOURLY && HOURLY_TASKS.some(task => registered.has(task));
  const reset = mixed || (watch && watch.minimumInterval !== minutes);
  const restricted = hourly && await BackgroundTask.getStatusAsync() !== BackgroundTask.BackgroundTaskStatus.Available;
  for (const name of registered) {
    if ((reset && !restricted) || !wanted.has(name)) {
      await BackgroundTask.unregisterTaskAsync(name);
      registered.delete(name);
    }
  }
  if (restricted) throw new Error('Background work unavailable');
  for (const name of wanted) {
    if (registered.has(name)) continue;
    await BackgroundTask.registerTaskAsync(name, { minimumInterval: minutes ?? HOURLY });
    if (!await TaskManager.isTaskRegisteredAsync(name)) throw new Error('Background work unavailable');
  }
}

/** Apply one change at a time, including retries after a failed scheduler request. */
export function syncBackgroundJobs(change: Change) {
  const next = pending.then(() => apply(change));
  pending = next.catch(() => {});
  return next;
}
