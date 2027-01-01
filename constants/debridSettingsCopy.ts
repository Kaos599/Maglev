/**
 * Words for Settings → Debrid services and its account sheet.
 * Service names come from the one table in utils/debridCopy.ts; the "code" a service shows is a PIN on AllDebrid.
 */
export const debridSettingsCopy = {
  rowTitle: 'Debrid services',
  pageTitle: 'Debrid services',
  hubOff: 'Off',
  hubSignIn: 'Sign in again',
  intro:
    'A paid service that downloads torrents for you, then sends the files over a fast link. Optional.',
  servicesHeader: 'Services',
  notConnected: 'Not connected',
  signedOut: 'Signed out · Sign in again',
  /** After an update, Maglev asks the service once whose saved key this is. */
  checkingAccount: 'Checking your account',
  connectedAs: (name: string | null, plan: string | null) => ['Connected', name ? `as ${name}` : null].filter(Boolean).join(' ') + (plan ? ` · ${plan}` : ''),
  planFree: 'Free plan',
  planTrial: 'Trial',
  planPremium: 'Premium',
  premiumUntil: (date: string) => `Premium until ${date}`,
  addingHeader: 'Adding torrents',
  useDebridTitle: 'Use debrid',
  useDebridSubtitle: 'Show Direct or Debrid when you add a torrent.',
  defaultTitle: 'Default for new torrents',
  defaultCaption: 'Add torrent starts on this choice. You can change it each time.',
  defaultPrivacy: "With Debrid, a magnet isn't looked up through peers.",
  /** The two segments of the one-line choice (Add torrent and this page) and the words under it. */
  directLabel: 'Direct',
  debridLabel: (service: string) => `Debrid · ${service}`,
  directCaption: 'From people sharing it',
  debridCaption: (service: string) => `Fetched by ${service}, then saved to your phone`,
  /** The fallback button and the "If the service doesn't have it" option. */
  downloadDirectly: 'Download directly',
  notCachedTitle: "If the service doesn't have it",
  notCachedCaption: "Fetching uses one of your account's active downloads.",
  notCachedAsk: 'Ask',
  notCachedFetch: 'Fetch it there',
  notCachedMaglev: 'Download directly',
  removeDoneTitle: 'Remove from the service after download',
  removeDoneSubtitle: "Tries to remove transfers Maglev added after saving your files. This doesn't apply to Premiumize or Debrid-Link. Both keep cloud files and torrents. Turn this off to pick more files later.",
  seesNote: 'The service sees each torrent you send it and your IP address. Peers see the service, not you.',
  bannerTitle: (service: string) => `${service} signed you out`,
  bannerBody: 'Sign in again to keep your transfers going.',
  bannerAction: 'Sign in again',
  /** Under the Services card. Every service is Experimental. */
  experimentalNote: 'Experimental. Each needs a paid plan and may not work for every account.',
  /** Under a TorBox row on its Free plan. The account stays connected. */
  torboxFreeNote: "TorBox Free doesn't work in apps. A paid plan does.",
} as const;

/** One account sheet. `code` is "code" for TorBox and Real-Debrid, "PIN" for AllDebrid; Offcloud and Premiumize use pasted keys. */
export const debridSheetCopy = {
  limits: (used?: number | null, points?: number | null) =>
    [
      used == null ? null : `Fair use ${Math.round(used * 100)}% used`,
      points == null ? null : `${points} booster point${points === 1 ? '' : 's'}`,
    ].filter(Boolean).join(' · '),
  connectTitle: (service: string) => `Connect ${service}`,
  connectBody: (service: string) => `Sign in on ${service}'s website, or paste your API key.`,
  /** For a service with no sign-in on its website (Offcloud). */
  connectBodyKeyOnly: (service: string) => `Paste your ${service} API key.`,
  experimental: (service: string) =>
    `Experimental: it needs a paid ${service} plan and may not work for every account. Tell us how it goes on GitHub.`,
  /** The sheet's title already names the service. */
  signInButton: (_service: string) => 'Sign in',
  pasteKeyButton: 'Paste API key',
  signedOutBody: (service: string) => `${service} signed you out. Sign in again to keep your transfers going.`,
  openBody: (service: string, word: string) => `Open ${service} and enter this ${word}.`,
  codeWord: { debridlink: 'code', torbox: 'code', alldebrid: 'PIN', realdebrid: 'code', offcloud: 'code', premiumize: 'code' },
  /** A long name doesn't fit beside Back. */
  openButton: (service: string) => (service.length > 8 ? 'Open site' : `Open ${service}`),
  copyButton: (word: string) => `Copy ${word}`,
  copied: (word: string) => (word === 'PIN' ? 'PIN copied.' : 'Code copied.'),
  copyFailed: "Couldn't copy. Select the text and copy it.",
  openFailed: (service: string) => `Couldn't open ${service}. Copy the code and open it yourself.`,
  footer: (minutes: number) => `The code works for ${minutes} minutes.`,
  footerPin: 'The PIN works for 10 minutes.',
  expired: (word: string) => `That ${word} expired.`,
  newCode: (word: string) => `Get a new ${word}`,
  denied: (service: string) => `Sign-in was canceled on ${service}.`,
  tryAgain: 'Try again',
  noNetwork: (service: string) => `Couldn't reach ${service}. Check your connection.`,
  waiting: 'Waiting for you to approve it…',
  keyLabel: 'API key',
  keyHelp: {
    debridlink: 'Create a private API key at debrid-link.com/webapp/apikey.',
    torbox: 'Find it on TorBox under Settings, API key.',
    alldebrid: 'Find it at alldebrid.com/apikeys.',
    realdebrid: 'Find your private API token at real-debrid.com/apitoken.',
    offcloud: 'Find it on Offcloud under Account, API key.',
    premiumize: 'Find it on Premiumize under Account, API key.',
  },
  connect: 'Connect',
  keyRefused: (service: string) => `${service} didn't accept this key.`,
  back: 'Back',
  close: 'Close',
  connected: (service: string) => `Connected to ${service}.`,
  checkingBody: (service: string) => `Maglev is checking your ${service} account. Your transfers wait until it answers.`,
  checkAgain: 'Check again',
  signInAgain: 'Sign in again',
  linesName: (name: string) => `Connected as ${name}`,
  linesPlan: (plan: string) => `Plan: ${plan}`,
  disconnect: 'Disconnect',
  disconnectTitle: (service: string) => `Disconnect ${service}?`,
  disconnectBody: (service: string) => `Maglev forgets your key. Torrents already on ${service} stay in your ${service} account.`,
  disconnectJobs: (n: number, service: string) =>
    `${n === 1 ? '1 transfer using' : `${n} transfers using`} ${service} will stop. Their unfinished files stay in your downloads and nothing is deleted.`,
  cancel: 'Cancel',
  disconnected: (service: string) => `Disconnected from ${service}.`,
  stopped: (n: number, service: string) => `Stopped ${n === 1 ? '1 transfer' : `${n} transfers`} on ${service}.`,
  disconnectFailed: "Couldn't disconnect. Try again.",
} as const;
