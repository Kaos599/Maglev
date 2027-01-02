/**
 * Words for Settings → Debrid services and its account sheet.
 * Service names come from the one table in utils/debridCopy.ts; the "code" a service shows is a PIN on AllDebrid.
 */
import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg, plural } from '../utils/i18n/messages.ts';

const debridSettingsMessages = defineCopy('debridSettings', {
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
  connectedAsName: msg<{ name: string }>('Connected as {{name}}'),
  connected: 'Connected',
  connectedAsNamePlan: msg<{ name: string; plan: string }>('Connected as {{name}} · {{plan}}'),
  connectedAsPlan: msg<{ plan: string }>('Connected · {{plan}}'),
  planFree: 'Free plan',
  planTrial: 'Trial',
  planPremium: 'Premium',
  premiumUntil: msg<{ date: string }>('Premium until {{date}}'),
  addingHeader: 'Adding torrents',
  useDebridTitle: 'Use debrid',
  useDebridSubtitle: 'Show Direct or Debrid when you add a torrent.',
  defaultTitle: 'Default for new torrents',
  defaultCaption: 'You can change this when adding a torrent.',
  defaultPrivacy: "With Debrid, a magnet isn't looked up through peers.",
  /** The two segments of the one-line choice (Add torrent and this page) and the words under it. */
  directLabel: 'Direct',
  debridLabel: msg<{ service: string }>('Debrid · {{service}}'),
  directCaption: 'From people sharing it',
  debridCaption: msg<{ service: string }>('Fetched by {{service}}, then saved to your phone'),
  /** The fallback button and the "If the service doesn't have it" option. */
  downloadDirectly: 'Download directly',
  notCachedTitle: "If the service doesn't have it",
  notCachedCaption: "Fetching uses one of your account's active downloads.",
  notCachedAsk: 'Ask',
  notCachedFetch: 'Fetch on service',
  notCachedMaglev: 'Download directly',
  removeDoneTitle: 'Remove from the service after download',
  removeDoneSubtitle: "Tries to remove transfers Maglev added after saving your files. This doesn't apply to Premiumize. Premiumize keeps cloud files and folders. Turn this off to pick more files later.",
  seesNote: 'The service sees each torrent you send it and your IP address. Peers see the service, not you.',
  bannerTitle: msg<{ service: string }>('{{service}} signed you out'),
  bannerBody: 'Sign in again to keep your transfers going.',
  bannerAction: 'Sign in again',
  /** Under the Services card. Every service is Experimental. */
  experimentalNote: 'Experimental. Each needs a paid plan and may not work for every account.',
  /** Under a TorBox row on its Free plan. The account stays connected. */
  torboxFreeNote: 'TorBox requires a paid plan for apps.',
} as const);

export const debridSettingsCopy = {
  ...debridSettingsMessages,
  connectedAs: (name: string | null, plan: string | null) => {
    if (name && plan) return debridSettingsMessages.connectedAsNamePlan({ name, plan });
    if (name) return debridSettingsMessages.connectedAsName({ name });
    if (plan) return debridSettingsMessages.connectedAsPlan({ plan });
    return debridSettingsMessages.connected;
  },
  premiumUntil: (date: string) => debridSettingsMessages.premiumUntil({ date }),
  debridLabel: (service: string) => debridSettingsMessages.debridLabel({ service }),
  debridCaption: (service: string) => debridSettingsMessages.debridCaption({ service }),
  bannerTitle: (service: string) => debridSettingsMessages.bannerTitle({ service }),
};

/** One account sheet. `code` is "code" for TorBox and Real-Debrid, "PIN" for AllDebrid; Offcloud and Premiumize use pasted keys. */
const debridSheetMessages = defineCopy('debridSheet', {
  fairUse: msg<{ percent: number }>('Fair use {{percent}}% used'),
  boosterPoints: plural({ one: '{{count}} booster point', other: '{{count}} booster points' }),
  connectTitle: msg<{ service: string }>('Connect {{service}}'),
  connectBody: msg<{ service: string }>("Sign in on {{service}}'s website, or paste your API key."),
  /** For a service with no sign-in on its website (Offcloud). */
  connectBodyKeyOnly: msg<{ service: string }>('Paste your {{service}} API key.'),
  experimental: msg<{ service: string }>('Experimental: it needs a paid {{service}} plan and may not work for every account. Tell us how it goes on GitHub.'),
  /** The sheet's title already names the service. */
  signInButton: 'Sign in',
  pasteKeyButton: 'Enter API key',
  signedOutBody: msg<{ service: string }>('{{service}} signed you out. Sign in again to keep your transfers going.'),
  openBody: msg<{ service: string; word: string }>('Open {{service}} and enter this {{word}}.'),
  codeWord: { torbox: 'code', alldebrid: 'PIN', realdebrid: 'code', offcloud: 'code', premiumize: 'code' },
  /** A long name doesn't fit beside Back. */
  openSite: 'Open site',
  openService: msg<{ service: string }>('Open {{service}}'),
  copyButton: msg<{ word: string }>('Copy {{word}}'),
  pinCopied: 'PIN copied.',
  codeCopied: 'Code copied.',
  copyFailed: "Couldn't copy. Select the text and copy it.",
  openFailed: msg<{ service: string }>("Couldn't open {{service}}. Copy the code and open it yourself."),
  footer: msg<{ minutes: number }>('The code works for {{minutes}} minutes.'),
  footerPin: 'The PIN works for 10 minutes.',
  expired: msg<{ word: string }>('That {{word}} expired.'),
  newCode: msg<{ word: string }>('Get a new {{word}}'),
  denied: msg<{ service: string }>('Sign-in was canceled on {{service}}.'),
  tryAgain: 'Try again',
  noNetwork: msg<{ service: string }>("Couldn't reach {{service}}. Check your connection."),
  waiting: 'Waiting for you to approve it…',
  keyLabel: 'API key',
  keyHelp: {
    torbox: 'Find it on TorBox under Settings, API key.',
    alldebrid: 'Find it at alldebrid.com/apikeys.',
    realdebrid: 'Find your private API token at real-debrid.com/apitoken.',
    offcloud: 'Find it on Offcloud under Account, API key.',
    premiumize: 'Find it on Premiumize under Account, API key.',
  },
  connect: 'Connect',
  keyRefused: msg<{ service: string }>("{{service}} didn't accept this key."),
  back: 'Back',
  close: 'Close',
  connected: msg<{ service: string }>('Connected to {{service}}.'),
  checkingBody: msg<{ service: string }>('Maglev is checking your {{service}} account. Your transfers wait until it answers.'),
  checkAgain: 'Check again',
  signInAgain: 'Sign in again',
  linesName: msg<{ name: string }>('Connected as {{name}}'),
  linesPlan: msg<{ plan: string }>('Plan: {{plan}}'),
  disconnect: 'Disconnect',
  disconnectTitle: msg<{ service: string }>('Disconnect {{service}}?'),
  disconnectBody: msg<{ service: string }>('Maglev forgets your key. Torrents already on {{service}} stay in your {{service}} account.'),
  disconnectJobs: plural({
    one: '{{count}} transfer using {{service}} will stop. Their unfinished files stay in your downloads and nothing is deleted.',
    other: '{{count}} transfers using {{service}} will stop. Their unfinished files stay in your downloads and nothing is deleted.',
  }),
  cancel: 'Cancel',
  disconnected: msg<{ service: string }>('Disconnected from {{service}}.'),
  stopped: plural({ one: 'Stopped {{count}} transfer on {{service}}.', other: 'Stopped {{count}} transfers on {{service}}.' }),
  disconnectFailed: "Couldn't disconnect. Try again.",
} as const, ['codeWord.alldebrid']);

export const debridSheetCopy = {
  ...debridSheetMessages,
  limits: (used?: number | null, points?: number | null) => [
    used == null ? null : debridSheetMessages.fairUse({ percent: Math.round(used * 100) }),
    points == null ? null : debridSheetMessages.boosterPoints(points),
  ].filter(Boolean).join(' · '),
  connectTitle: (service: string) => debridSheetMessages.connectTitle({ service }),
  connectBody: (service: string) => debridSheetMessages.connectBody({ service }),
  connectBodyKeyOnly: (service: string) => debridSheetMessages.connectBodyKeyOnly({ service }),
  experimental: (service: string) => debridSheetMessages.experimental({ service }),
  signInButton: (_service: string) => debridSheetMessages.signInButton,
  signedOutBody: (service: string) => debridSheetMessages.signedOutBody({ service }),
  openBody: (service: string, word: string) => debridSheetMessages.openBody({ service, word }),
  openButton: (service: string) => service.length > 8 ? debridSheetMessages.openSite : debridSheetMessages.openService({ service }),
  copyButton: (word: string) => debridSheetMessages.copyButton({ word }),
  copied: (word: string) => word === 'PIN' ? debridSheetMessages.pinCopied : debridSheetMessages.codeCopied,
  openFailed: (service: string) => debridSheetMessages.openFailed({ service }),
  footer: (minutes: number) => debridSheetMessages.footer({ minutes }),
  expired: (word: string) => debridSheetMessages.expired({ word }),
  newCode: (word: string) => debridSheetMessages.newCode({ word }),
  denied: (service: string) => debridSheetMessages.denied({ service }),
  noNetwork: (service: string) => debridSheetMessages.noNetwork({ service }),
  keyRefused: (service: string) => debridSheetMessages.keyRefused({ service }),
  connected: (service: string) => debridSheetMessages.connected({ service }),
  checkingBody: (service: string) => debridSheetMessages.checkingBody({ service }),
  linesName: (name: string) => debridSheetMessages.linesName({ name }),
  linesPlan: (plan: string) => debridSheetMessages.linesPlan({ plan }),
  disconnectTitle: (service: string) => debridSheetMessages.disconnectTitle({ service }),
  disconnectBody: (service: string) => debridSheetMessages.disconnectBody({ service }),
  disconnectJobs: (n: number, service: string) => debridSheetMessages.disconnectJobs(n, { service }),
  disconnected: (service: string) => debridSheetMessages.disconnected({ service }),
  stopped: (n: number, service: string) => debridSheetMessages.stopped(n, { service }),
};
