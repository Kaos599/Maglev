/** Save as PDF in the browser's page menu (utils/browser/savePage.ts). */
export const savePdfCopy = {
  /** Under the row. "Save as PDF" is Android's own name for the choice on its print screen. */
  next: "Opens Android's print screen. Pick Save as PDF there.",
  waiting: 'Ready when the page has loaded.',
  noPage: 'Open a web page first.',
  stillLoading: 'The page is still loading. Try again when it has loaded.',
  busy: 'This page is already on the print screen.',
  noPrint: "This phone has no print screen, so it can't save pages as PDF.",
  failed: "The print screen didn't open. Try again.",
} as const;
