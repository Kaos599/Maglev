import { requireOptionalNativeModule } from 'expo-modules-core';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { BACKUP_TASK, syncBackgroundJobs } from '../backgroundJobs';
import { type ScheduledRun } from './scheduled';
import type { recoverPeriodicBackup } from './rotation';

const native = requireOptionalNativeModule<{ periodicBackup(command: string, payload: string): Promise<string> }>('MaglevEngine');
type Store = Parameters<typeof recoverPeriodicBackup>[0];
export type Schedule = Awaited<ReturnType<Store['load']>> & {
  folder?: string; name?: string; failed?: boolean; running?: boolean; retained?: number; options?: ScheduledRun['options'];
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
    readVerified: doc => run<Awaited<ReturnType<Store['readVerified']>>>('read', doc),
    commit: (_, expected, next) => run('commit', {
      old: expected.current, copy: next.current, safeguard: expected.safeguard,
      seedCurrent: !!expected.current && !expected.safeguard && next.safeguard?.id === expected.current.id,
    }),
    retainLegacy: (current, cleanup) => run('retainLegacy', { current, id: cleanup.id }),
    retainPartial: doc => run('retainPartial', doc),
    confirmedAbsent: doc => run('absent', doc),
    removeIfUnchanged: doc => run('remove', doc),
    clearCleanup: doc => run('clear', doc),
  };
}

TaskManager.defineTask(BACKUP_TASK, async () => {
  const { Success, Failed } = BackgroundTask.BackgroundTaskResult;
  try {
    const claim = await periodic<Schedule | null>('claim');
    if (!claim) return Success;
    let saved = false;
    try {
      const { publishPeriodicBackup, recoverPeriodicBackup } = await import('./rotation');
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
  await syncBackgroundJobs({ task: BACKUP_TASK, enabled: async () => (state ?? await periodic<Schedule>('load')).enabled });
}
