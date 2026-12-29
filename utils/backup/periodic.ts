import { requireOptionalNativeModule } from 'expo-modules-core';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { type ScheduledRun } from './scheduled';
import { publishPeriodicBackup, recoverPeriodicBackup } from './rotation';
import { parseBackup } from './migrate';

const task = 'maglev-hourly-backup';
const native = requireOptionalNativeModule<{ periodicBackup(command: string, payload: string): Promise<string> }>('MaglevEngine');
type Store = Parameters<typeof recoverPeriodicBackup>[0];
export type Schedule = Awaited<ReturnType<Store['load']>> & {
  name?: string; failed?: boolean; retained?: number; options?: ScheduledRun['options'];
};

export async function periodic<T = Schedule>(command: string, args: object = {}): Promise<T> {
  if (!native) throw new Error('Android backups unavailable');
  return JSON.parse(await native.periodicBackup(command, JSON.stringify(args)));
}

function adapter(revision: number): Store {
  const run = <T>(command: string, args: object = {}) => periodic<T>(command, { revision, ...args });
  return {
    now: Date.now,
    load: () => run('load'),
    create: () => run('create'),
    savePending: (_, doc) => run('pending', doc),
    writeAndClose: (doc, serialized) => run('write', { id: doc.id, serialized }),
    async readVerified(doc) {
      const result = await run<Awaited<ReturnType<Store['readVerified']>>>('read', doc);
      return result && parseBackup(result.serialized).ok ? result : null;
    },
    commit: (_, expected, next) => run('commit', { old: expected.current, copy: next.current }),
    retainPartial: doc => run('retainPartial', doc),
    confirmedAbsent: doc => run('absent', doc),
    removeIfUnchanged: doc => run('remove', doc),
    clearCleanup: doc => run('clear', doc),
  };
}

TaskManager.defineTask(task, async () => {
  const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
  try {
    const claim = await periodic<Schedule | null>('claim');
    if (!claim) return Success;
    let saved = false;
    try {
      const store = adapter(claim.revision);
      if (!claim.options || !await recoverPeriodicBackup(store)) return Failed;
      if (claim.options.parts.some(part => part === 'downloads' || part === 'torrents')) {
        const { maglevEngine, settingsStore } = await import('maglev-engine');
        const status = await maglevEngine.start(settingsStore.getSettings());
        if (status.kind !== 'ready' || status.simulated) return Failed;
      }
      const { collectBackup } = await import('./io');
      const result = await publishPeriodicBackup(store, { revision: claim.revision, collect: collectBackup, options: claim.options });
      saved = result === 'saved';
      return saved ? Success : Failed;
    } finally {
      await periodic('release', { saved, revision: claim.revision });
    }
  } catch {
    return Failed;
  }
});

export async function syncPeriodic(state?: Schedule) {
  if (!native) return;
  if ((state ?? await periodic<Schedule>('load')).enabled) {
    await BackgroundTask.registerTaskAsync(task, { minimumInterval: 60 });
  } else if (await TaskManager.isTaskRegisteredAsync(task)) {
    await BackgroundTask.unregisterTaskAsync(task);
  }
}
