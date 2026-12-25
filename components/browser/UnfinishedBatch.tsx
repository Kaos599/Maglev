import { useEffect } from 'react';
import { sanitizeFileName } from 'maglev-engine';
import { useEngineActions } from '../../context/EngineContext';
import { foundTray, notices } from '../../constants/copy';
import { batchJournal } from '../../utils/browser/batchStore';
import { downloadHeaders } from './FoundDownload';
import { runAllowingDevice } from './foundBatch';
import { startBatchFile } from './startBatch';

/** Long enough to read and tap. Until it is over the files stay written down, so closing the app again loses nothing. */
const ASK_MS = 12000;

/** After a restart: says how many files of a batch were not added yet, and adds them on a tap. */
export function UnfinishedBatch() {
  const { showNotice, probeUrl, startDownload } = useEngineActions();
  useEffect(() => {
    const batches = batchJournal.earlier();
    const left = batches.reduce((n, b) => n + b.left, 0);
    if (left === 0) return;
    const run = async () => {
      let added = 0, duplicate = 0, failed = 0;
      for (const { plan, items } of batches) {
        if (!plan || !items) continue;
        // Written down again as a batch of this run before the old note goes.
        const journal = batchJournal.begin(items, plan, false);
        const r = await runAllowingDevice(items, [], async (item, allowLan) => {
          const res = await startBatchFile({ headersFor: downloadHeaders, probeUrl, startDownload }, plan, item, allowLan, sanitizeFileName);
          if (res.ok || res.code === 'DUPLICATE') journal.added(item);
          return res;
        });
        added += r.added;
        duplicate += r.duplicate;
        failed += r.failed.length;
        journal.end();
      }
      const again = failed > 0 ? { actionLabel: 'Retry', onAction: () => void run() } : {};
      showNotice({ message: notices.browser.batchDone(added, duplicate, failed, batches.every((b) => b.plan?.queued)), ...again }, failed > 0 ? 8000 : 5000);
    };
    const over = setTimeout(() => batchJournal.forgetEarlier(), ASK_MS);
    // A private tab's files have no address here, so there is nothing to add: only the number is told.
    const canAdd = batches.some((b) => b.items?.length);
    showNotice(
      {
        message: notices.browser.batchUnfinished(left),
        ...(canAdd ? { actionLabel: foundTray.addMissing(left), onAction: () => { clearTimeout(over); void run().finally(() => batchJournal.forgetEarlier()); } } : {}),
      },
      ASK_MS,
    );
    // Once per start of the app.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
