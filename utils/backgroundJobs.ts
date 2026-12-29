import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

export const WATCH_TASK = 'maglev-watch-check';
export const BACKUP_TASK = 'maglev-hourly-backup';
const HOURLY = 60;
let watchMinutes: number | null | undefined;
let pending = Promise.resolve();

type Change = { watchMinutes: number | null } | { backupEnabled: () => Promise<boolean> };

/** Expo shares one worker. Its first task sets the pending wake and its last sets later wakes. */
async function apply(change: Change) {
  const watch = await TaskManager.getTaskOptionsAsync<BackgroundTask.BackgroundTaskOptions | null>(WATCH_TASK);
  const registered = await TaskManager.isTaskRegisteredAsync(BACKUP_TASK);
  if ('watchMinutes' in change) watchMinutes = change.watchMinutes;
  const enabled = 'backupEnabled' in change ? await change.backupEnabled() : registered;
  const requested = watchMinutes === undefined ? watch?.minimumInterval : watchMinutes;
  const minutes = enabled && requested ? HOURLY : requested;
  // Unregistering one task leaves Expo's shared delay unchanged on older mixed registrations.
  const leavingHourly = registered && !enabled && minutes !== HOURLY;
  const replaceWatch = watch && (watch.minimumInterval !== minutes || leavingHourly);
  // A persisted long watch can have left a day-long wake even if backups are already registered.
  const reset = enabled && replaceWatch && watch.minimumInterval !== HOURLY;
  if (enabled && await BackgroundTask.getStatusAsync() !== BackgroundTask.BackgroundTaskStatus.Available) {
    throw new Error('Background work unavailable');
  }
  if (registered && (!enabled || reset)) await BackgroundTask.unregisterTaskAsync(BACKUP_TASK);
  if (replaceWatch) await BackgroundTask.unregisterTaskAsync(WATCH_TASK);
  if (minutes && (!watch || replaceWatch)) {
    await BackgroundTask.registerTaskAsync(WATCH_TASK, { minimumInterval: minutes });
  }
  if (enabled && (!registered || reset)) {
    await BackgroundTask.registerTaskAsync(BACKUP_TASK, { minimumInterval: HOURLY });
    if (!await TaskManager.isTaskRegisteredAsync(BACKUP_TASK)) throw new Error('Background work unavailable');
  }
}

/** Startup, watch edits and backup toggles must finish one registration change at a time. */
export function syncBackgroundJobs(change: Change) {
  const next = pending.then(() => apply(change));
  pending = next.catch(() => {});
  return next;
}
