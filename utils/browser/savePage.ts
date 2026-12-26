/**
 * Save as PDF in the page menu: what its row says and what each answer shows. The page goes to Android's print screen,
 * where the person picks Save as PDF and a place, so Maglev never has the file and has no "saved" message of its own.
 */
import { savePdfCopy } from '../../constants/browserSavePdfCopy';

/** The row in the page menu. It waits for the page: one printed before it has loaded comes out cut off or blank. */
export function savePageRow(page: { webPage: boolean; loading: boolean; failed: boolean }): { disabled: boolean; subtitle: string } {
  if (!page.webPage || page.failed) return { disabled: true, subtitle: savePdfCopy.noPage };
  if (page.loading) return { disabled: true, subtitle: savePdfCopy.waiting };
  return { disabled: false, subtitle: savePdfCopy.next };
}

/** The message for an answer of `savePage()`, or null when the print screen opened. */
export function savePageNotice(answer: string): string | null {
  switch (answer) {
    case 'opened': return null;
    case 'noPage': return savePdfCopy.noPage;
    case 'loading': return savePdfCopy.stillLoading;
    case 'busy': return savePdfCopy.busy;
    case 'noPrint': return savePdfCopy.noPrint;
    default: return savePdfCopy.failed;
  }
}
