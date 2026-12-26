// Words for the parts that update themselves with no app update: the video page reader and the ad block
// list. Only About and the licences name yt-dlp.

export const videoSitesCopy = {
  /** "Version 2026.11.23 · checked 2 h ago". */
  readerLine: (version: string | null, checked: string | null) =>
    `Version ${version ?? 'built in'} · ${checked ? `checked ${checked}` : 'not checked yet'}`,
  /** Under the reader line while the copy that came with the app still runs. */
  builtIn: 'Still the version that came with the app, which sites refuse. It updates on Wi-Fi, or tap Check now.',
  results: {
    blocked: 'Your network settings block this download right now.',
    rolledBack: 'The last recorded check restored the previous video reader. Tap Check now to try again.',
    unavailable: "The video reader failed its startup check. Go to Android Settings → Apps → Maglev → Storage. If Maglev is on an SD card, tap Change → Internal storage. Leave your download folder as it is. Then try again.",
    slowStart: 'The video reader took too long to start. Tap Check now to try again.',
    waiting: 'The check is taking too long. It may still finish. Tap Check now to check again.',
    /** Under the rolled-back line: which kind of failure it was. The run's own text stays in the debug log. */
    rolledBackError: 'It stopped with an error.',
    rolledBackTimeout: 'It took too long.',
    failed: (why: string | null) => (why ? `The last check didn't finish: ${why}` : "The last check didn't finish. Maglev tries again later."),
  },
  notices: {
    updated: (version: string | null) => `Updated the video reader to ${version ?? 'the newest version'}`,
    current: (version: string | null) => `The video reader is up to date${version ? ` (${version})` : ''}`,
    blocked: 'Your network settings block this download right now.',
    unavailable: "The video reader failed its startup check. Check where Maglev is installed.",
    failed: "Couldn't check the video reader. Try again.",
  },
  /** The add screen, after a read failed on the copy that came with the app. */
  add: {
    updateNow: 'Update now',
    updating: 'Updating video support…',
    updateFailed: "Couldn't update video support. Try again or check the video reader in Settings.",
  },
} as const;

/** Only this check can explain its own failure. */
export function readerStartHelp(failure: string | null | undefined): string | null {
  if (failure === 'error') return videoSitesCopy.results.unavailable;
  if (failure === 'timeout') return `The video reader took too long to start. Tap ${videoSitesCopy.add.updateNow} to try again.`;
  if (failure === 'blocked') return videoSitesCopy.notices.blocked;
  return null;
}
