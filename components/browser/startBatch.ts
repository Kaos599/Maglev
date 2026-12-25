/** One file of a batch into the engine, for the browser and for a batch that is picked up again after a restart. */
import type { DownloadOptions, FoundItem } from 'maglev-engine';
import { batchMark } from '../../utils/browser/batchJournal';
import { queueNaming } from './foundBatch';
import { noteStarted, type Visit } from './foundButtonMarks';
import { startFound, type StartDeps } from './startFound';

/** What a batch was started with. It does not change while the batch is being added. */
export interface BatchPlan {
  /** Add to queue: the files wait on Transfers under Not started. */
  queued: boolean;
  /** What the sheet showed for each file. */
  names: Record<string, string>;
  to: Pick<DownloadOptions, 'sort' | 'category' | 'folder'>;
  page: { url?: string; title?: string; userAgent?: string };
  nameFilesAfterPage: boolean;
  stats?: DownloadOptions['stats'];
  /**
   * Started while private browsing was on: no file carries its page, also once it was turned off. Which cookies a file gets
   * is up to its own tab (`FoundItem.private`): a sign-in tab stays a normal one.
   */
  private?: boolean;
  /** The private session it was started in (`visitOf`). Missing for a normal tab. */
  visit?: Visit;
  /** Set by the journal (batchJournal.ts): the engine keeps it with each file. Missing for a private tab. */
  mark?: string;
}

export async function startBatchFile(deps: StartDeps, plan: BatchPlan, item: FoundItem, allowLan: boolean, sanitize: (raw: string) => string) {
  const naming = queueNaming(item, plan.names, plan.page, plan.nameFilesAfterPage, sanitize);
  const pageUrl = item.pageUrl || plan.page.url || '';
  const res = await startFound(
    deps,
    { url: item.url, pageUrl, userAgent: item.userAgent || plan.page.userAgent || '', referer: item.referer, noReferer: item.noReferer, isPrivate: item.private ?? plan.private, session: item.session, noPage: plan.private },
    { ...plan.to, ...(plan.stats ? { stats: plan.stats } : {}), ...(plan.queued ? { paused: true, queued: true } : {}), ...(allowLan ? { allowLan: true } : {}), ...(plan.mark ? { origin: batchMark(plan.mark, item) } : {}) },
    naming.suggest,
    naming.ifSlow,
  );
  if (res.ok) noteStarted(res.id, pageUrl, plan.private ? (plan.visit ?? 0) : null);
  return res;
}
