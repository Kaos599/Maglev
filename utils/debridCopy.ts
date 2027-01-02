/**
 * What a stopped debrid job says and offers, per error code.
 * Pure: no React. Rust picks the code; these are the words. A code the app doesn't know reads as `DEBRID_UNKNOWN`.
 * A direct handoff is available only before any previous files need preserving.
 */
import type { DebridCode, DebridService } from 'maglev-engine';
import { defineCopy } from './i18n/defineCopy.ts';
import { msg, plural } from './i18n/messages.ts';

const debridErrors = defineCopy('debridErrors', {
  vpnCheck: 'Try another VPN server, or turn off "Only download over a VPN" in Settings and leave your VPN.',
  checkTitle: msg<{ service: string }>('Couldn\'t check your {{service}} account'),
  checkBody: msg<{ service: string }>('{{service}} answered, but Maglev can\'t use the answer. Check again, or sign in again.'),
  signedOut: msg<{ service: string }>('{{service}} signed you out'),
  signInAgain: 'Sign in again to keep going.',
  earlierDownloadsKept: 'Your earlier downloads are still in Transfers.',
  wantsConfirm: msg<{ service: string }>('{{service}} wants to confirm this sign-in'),
  emailSent: msg<{ service: string }>('Open the email {{service}} sent you, then try again.'),
  accountClosed: msg<{ service: string }>('{{service}} has closed this account'),
  disconnectDirect: 'Disconnect it, or download it directly instead.',
  disconnectSettings: 'Disconnect this account in Settings.',
  planDisallows: msg<{ service: string }>('Your {{service}} plan doesn\'t allow this'),
  directDownload: 'Download it directly instead.',
  planNoApps: msg<{ service: string }>('Your {{service}} plan can\'t be used from apps'),
  switchPaid: msg<{ service: string }>('Download it directly, or switch to a paid {{service}} plan.'),
  switchPaidOnly: msg<{ service: string }>('Switch to a paid {{service}} plan.'),
  tooBig: msg<{ service: string }>('Too big for your {{service}} plan'),
  freePlanLimit: msg<{ service: string }>('{{service}} Free accounts take torrents up to 10 GB. Download it directly, or use a paid {{service}} plan.'),
  sizeLimit: msg<{ service: string }>('This torrent is over your {{service}} plan\'s size limit. Download it directly instead.'),
  premiumLimit: 'Premiumize reached a limit',
  premiumLimitBody: 'Check your fair-use points and service limits on Premiumize, then try again.',
  accountFull: msg<{ service: string }>('Your {{service}} account is full'),
  allActive: 'All its active downloads are in use. Try again when one finishes.',
  quotaTitle: msg<{ service: string }>('You\'ve used today\'s {{service}} download allowance'),
  tryLaterDirect: 'Try again later, or download it directly.',
  tryLater: 'Try again later.',
  notAnswering: msg<{ service: string }>('{{service}} isn\'t answering'),
  tryByItself: 'Maglev will try again by itself.',
  failedFetch: msg<{ service: string }>('{{service}} couldn\'t fetch this torrent'),
  noPeers: 'It may have no one sharing it.',
  refused: msg<{ service: string }>('{{service}} refused this torrent'),
  tryNetwork: 'Try another network.',
  vpnDirect: 'Maglev\'s VPN only setting keeps you on a VPN. Download it directly instead.',
  vpnOff: 'Turn off your VPN or try another network.',
  networkTitle: msg<{ service: string }>('{{service}} doesn\'t allow this network'),
  torrentGone: msg<{ service: string }>('This torrent is no longer on {{service}}'),
  removedThere: 'It was removed there.',
  otherAccount: msg<{ service: string }>('This was sent with another {{service}} account'),
  sendAgainCurrent: 'Send it again with the account you use now.',
  accountUnknown: msg<{ service: string }>('Maglev can\'t tell which {{service}} account this was sent with'),
  otherAccountBody: msg<{ service: string }>('Send it again with the account you use now. A copy may already be on {{service}}.'),
  premiumResponse: 'Couldn\'t confirm the Premiumize response',
  premiumResponseBody: 'Check your Premiumize account. If the torrent isn\'t there, remove it here and add it again.',
  problem: msg<{ service: string }>('{{service}} had a problem'),
  somethingWrong: 'Something went wrong. Try again, or download it directly.',
});
const debridStatus = defineCopy('debridStatus', {
  actionWait: msg<{ service: string }>('Wait for {{service}}'),
  actionFetch: msg<{ service: string }>('Fetch it on {{service}}'),
  direct: 'Download directly',
  remove: 'Remove',
  retry: 'Try again',
  chooseFiles: 'Choose files',
  downloadAll: 'Download all',
  pause: 'Pause',
  resume: 'Resume',
  signIn: 'Sign in again',
  sendAgain: 'Send again',
  disconnect: 'Disconnect',
  open: 'Open',
  openFolder: 'Open folder',
  share: 'Share',
  freshLinkGeneric: 'Getting a fresh link',
  removeChanged: 'This transfer changed. Select it again.',
  removePartial: 'Removed the job. Couldn\'t confirm file cleanup.',
  removeJobStayed: 'The job is still in Transfers. Some of its downloads were removed.',
  removeJobStayedUnconfirmed: 'The job is still in Transfers. Couldn\'t confirm cleanup for some of its downloads.',
  via: msg<{ service: string }>('via {{service}}'),
  checking: msg<{ service: string }>('Checking {{service}}'),
  sending: msg<{ service: string }>('Sending to {{service}}'),
  addCheck: msg<{ service: string; mins: number }>('Waiting to hear from {{service}}. Checking in {{mins}} min.'),
  waitingAnswer: msg<{ service: string }>('Waiting for {{service}} to answer before removing'),
  waitingAnswerNotice: msg<{ service: string }>('Waiting for {{service}} to answer before removing.'),
  alreadyThere: msg<{ service: string }>('{{service}} has this, but it isn\'t ready yet'),
  doesNotHave: msg<{ service: string }>('{{service}} doesn\'t have this yet'),
  limit: msg<{ service: string }>('Your {{service}} account is full'),
  fetching: msg<{ service: string }>('{{service}} is fetching it'),
  noPeers: msg<{ service: string }>('{{service}} can\'t find anyone sharing this yet'),
  chooseOn: msg<{ service: string }>('Choose the files on {{service}} first'),
  ready: msg<{ service: string }>('Ready on {{service}} · Choose files'),
  getLink: msg<{ service: string }>('Getting a link from {{service}}'),
  freshLink: msg<{ service: string }>('Getting a fresh link from {{service}}'),
  signInto: msg<{ service: string }>('Sign in to {{service}} again'),
  failed: msg<{ service: string }>('{{service}} couldn\'t fetch this'),
  removing: msg<{ service: string }>('Removing from {{service}}'),
  downloaded: 'Downloaded',
  paused: 'Paused',
  offline: 'Waiting for a connection',
  notAnswering: msg<{ service: string }>('{{service}} isn\'t answering'),
  retrying: msg<{ service: string; mins: number }>('{{service}} isn\'t answering. Trying again in {{mins}} min.'),
});
const debridDetail = defineCopy('debridDetail', {
  loading: 'Loading…',
  missingTitle: 'This transfer is gone',
  missingBody: 'It may have been removed.',
  back: 'Back to transfers',
  filesHeading: 'Files',
  noFiles: 'The file list shows up once the service has the torrent.',
  askExisting: msg<{ service: string }>(
    'This torrent is already on your {{service}} account, and Maglev will leave it there. Wait for {{service}} to fetch it.',
  ),
  askExistingOrDirect: msg<{ service: string }>(
    'This torrent is already on your {{service}} account, and Maglev will leave it there. Wait for {{service}} to fetch it, or download it directly from people sharing it.',
  ),
  askNew: msg<{ service: string }>('{{service}} can fetch it for you, which uses one of your active downloads there.'),
  askNewOrDirect: msg<{ service: string }>(
    '{{service}} can fetch it for you, which uses one of your active downloads there. Or download it directly from people sharing it.',
  ),
  moreFiles: 'Download more files',
  moreHint: 'Only the files you haven’t picked are listed. Your earlier downloads stay in place.',
  manage: msg<{ service: string }>('Manage files on {{service}}'),
  chooseHint: 'Pick what to download. The rest stays on the service.',
  selectFile: 'Select a file to start',
  startDownload: msg<{ bytes: string }>('Start download · {{bytes}}'),
  copyMagnet: 'Copy magnet link',
  magnetCopied: 'Magnet link copied',
  magnetFailed: 'Couldn\'t copy the magnet link',
  removeTitle: 'Remove this transfer?',
  removeAlso: msg<{ service: string }>('Maglev also tries to remove it from {{service}} if the account matches.'),
  removeStays: msg<{ service: string }>('Maglev will leave any existing copy on {{service}}.'),
  removeKeep: 'Remove (keep files)',
  removeDelete: 'Remove and delete files',
  checkCopies: msg<{ service: string }>('Cancelled transfers may still be on {{service}}.'),
  stillOnPremiumize: 'A transfer or file may still be on Premiumize. Check your account.',
  stillOnService: msg<{ service: string }>('A copy may still be on {{service}}. Check the account you used.'),
  openService: msg<{ service: string }>('Open {{service}}'),
  archives: plural({ one: 'Saved as they came: {{count}} {{ext}} file.', other: 'Saved as they came: {{count}} {{ext}} files.' }),
  fileSkipped: 'Not downloading',
  fileWaiting: 'Waiting for a link',
  handedToMaglev: 'Downloading directly.',
  handedMayStay: msg<{ service: string }>('Downloading directly. A copy may stay on {{service}}.'),
  actionFailed: 'Couldn\'t do that. Try again.',
  copyStays: msg<{ service: string }>('The copy stays on {{service}}.'),
  premiumizeRemoveNote: 'Maglev will try to remove the transfer. Cloud files and folders stay on Premiumize.',
  premiumizeCheckNote: 'Check Premiumize for a transfer. Maglev leaves it there if it cannot confirm who added it.',
});

export type DebridErrorAction =
  | 'signInAgain'
  | 'tryAgain'
  | 'downloadWithMaglev'
  | 'remove'
  | 'disconnect'
  | 'sendAgain';

export interface DebridErrorCopy {
  title: string;
  body: string;
  /** In the order they are shown. */
  actions: DebridErrorAction[];
}

// i18n-ok: These are the services' fixed product names, which are not translated.
export const DEBRID_NAMES: Record<DebridService, string> = defineCopy('debridServiceNames', {
  torbox: 'TorBox',
  alldebrid: 'AllDebrid',
  realdebrid: 'Real-Debrid',
  offcloud: 'Offcloud',
  premiumize: 'Premiumize',
}, ['torbox', 'alldebrid', 'realdebrid', 'offcloud', 'premiumize']);

/**
 * Every service is marked Experimental: each needs a paid plan with that service, and none has been proven across
 * account types. TorBox's Free plan is refused every app call, which only a real account showed.
 */
export const DEBRID_EXPERIMENTAL: ReadonlySet<DebridService> = new Set<DebridService>(['torbox', 'alldebrid', 'realdebrid', 'offcloud', 'premiumize']);

export const isExperimentalService = (service: DebridService): boolean => DEBRID_EXPERIMENTAL.has(service);

const CODES: ReadonlySet<string> = new Set<DebridCode>([
  'DEBRID_SIGN_IN', 'DEBRID_CONFIRM', 'DEBRID_ACCOUNT_CLOSED', 'DEBRID_PLAN', 'DEBRID_PLAN_NO_APPS', 'DEBRID_TOO_LARGE', 'DEBRID_LIMIT', 'DEBRID_QUOTA', 'DEBRID_UNAVAILABLE',
  'DEBRID_FAILED', 'DEBRID_REFUSED', 'DEBRID_NETWORK_REFUSED', 'DEBRID_GONE', 'DEBRID_OTHER_ACCOUNT', 'DEBRID_ACCOUNT_UNKNOWN', 'DEBRID_UNKNOWN',
]);

export function isDebridCode(code: string): code is DebridCode {
  return CODES.has(code);
}

/**
 * `vpnOnly`: the user's VPN only setting is on, which changes what a refused network should try. `freePlan`: the
 * service's account is on its Free plan, which is when the size cap is worth naming.
 */
export function debridErrorCopy(code: string, service: DebridService, opts: { vpnOnly?: boolean; freePlan?: boolean; allowDirect?: boolean } = {}): DebridErrorCopy {
  const copy = serviceErrorCopy(code, service, opts);
  if (opts.allowDirect !== false) return copy;
  const actions = copy.actions.filter(action => action !== 'downloadWithMaglev');
  if (!actions.includes('remove')) actions.push('remove');
  return { ...copy, actions };
}

/**
 * What a service said about a saved key when its answer did not settle whose key it is. The screens show it with
 * "Check again" and a new sign-in. The words for a torrent don't fit here, so only the two answers the user can act on
 * keep their own. `vpnOnly`: Maglev's own setting is what keeps the phone on a VPN, so that is what to change.
 */
export function accountCheckCopy(code: string, service: DebridService, opts: { vpnOnly?: boolean } = {}): { title: string; body: string } {
  if (code === 'DEBRID_CONFIRM' || code === 'DEBRID_NETWORK_REFUSED') {
    const { title, body } = serviceErrorCopy(code, service, {});
    if (code === 'DEBRID_NETWORK_REFUSED' && opts.vpnOnly) {
      return { title, body: debridErrors.vpnCheck };
    }
    return { title, body };
  }
  const n = DEBRID_NAMES[service];
  return { title: debridErrors.checkTitle({ service: n }), body: debridErrors.checkBody({ service: n }) };
}

function serviceErrorCopy(code: string, service: DebridService, opts: { vpnOnly?: boolean; freePlan?: boolean; allowDirect?: boolean }): DebridErrorCopy {
  const direct = opts.allowDirect !== false;
  const keep = debridErrors.earlierDownloadsKept;
  const n = DEBRID_NAMES[service];
  const c: DebridCode = isDebridCode(code) ? code : 'DEBRID_UNKNOWN';
  switch (c) {
    case 'DEBRID_SIGN_IN':
      return { title: debridErrors.signedOut({ service: n }), body: debridErrors.signInAgain, actions: ['signInAgain', 'downloadWithMaglev'] };
    case 'DEBRID_CONFIRM':
      return {
        title: debridErrors.wantsConfirm({ service: n }),
        body: debridErrors.emailSent({ service: n }),
        actions: ['tryAgain', 'downloadWithMaglev'],
      };
    case 'DEBRID_ACCOUNT_CLOSED':
      return { title: debridErrors.accountClosed({ service: n }), body: direct ? debridErrors.disconnectDirect : debridErrors.disconnectSettings, actions: ['disconnect', 'downloadWithMaglev'] };
    case 'DEBRID_PLAN':
      return { title: debridErrors.planDisallows({ service: n }), body: direct ? debridErrors.directDownload : keep, actions: ['downloadWithMaglev', 'remove'] };
    case 'DEBRID_PLAN_NO_APPS':
      return {
        title: debridErrors.planNoApps({ service: n }),
        body: direct ? debridErrors.switchPaid({ service: n }) : debridErrors.switchPaidOnly({ service: n }),
        actions: ['downloadWithMaglev', 'remove'],
      };
    case 'DEBRID_TOO_LARGE':
      return {
        title: debridErrors.tooBig({ service: n }),
        body: !direct ? keep : opts.freePlan
          ? debridErrors.freePlanLimit({ service: n })
          : debridErrors.sizeLimit({ service: n }),
        actions: ['downloadWithMaglev', 'remove'],
      };
    case 'DEBRID_LIMIT':
      if (service === 'premiumize') {
        return {
          title: debridErrors.premiumLimit,
          body: debridErrors.premiumLimitBody,
          actions: ['tryAgain', 'downloadWithMaglev'],
        };
      }
      return {
        title: debridErrors.accountFull({ service: n }),
        body: debridErrors.allActive,
        actions: ['tryAgain', 'downloadWithMaglev'],
      };
    case 'DEBRID_QUOTA':
      return { title: debridErrors.quotaTitle({ service: n }), body: direct ? debridErrors.tryLaterDirect : debridErrors.tryLater, actions: ['tryAgain', 'downloadWithMaglev'] };
    case 'DEBRID_UNAVAILABLE':
      return { title: debridErrors.notAnswering({ service: n }), body: debridErrors.tryByItself, actions: ['downloadWithMaglev'] };
    case 'DEBRID_FAILED':
      return { title: debridErrors.failedFetch({ service: n }), body: debridErrors.noPeers, actions: ['downloadWithMaglev', 'remove'] };
    case 'DEBRID_REFUSED':
      return { title: debridErrors.refused({ service: n }), body: direct ? debridErrors.directDownload : keep, actions: ['downloadWithMaglev', 'remove'] };
    case 'DEBRID_NETWORK_REFUSED':
      return {
        title: debridErrors.networkTitle({ service: n }),
        body: !direct ? debridErrors.tryNetwork : opts.vpnOnly ? debridErrors.vpnDirect : debridErrors.vpnOff,
        actions: ['tryAgain', 'downloadWithMaglev'],
      };
    case 'DEBRID_GONE':
      return { title: debridErrors.torrentGone({ service: n }), body: debridErrors.removedThere, actions: ['sendAgain', 'downloadWithMaglev', 'remove'] };
    case 'DEBRID_OTHER_ACCOUNT':
      return { title: debridErrors.otherAccount({ service: n }), body: debridErrors.sendAgainCurrent, actions: ['sendAgain', 'remove'] };
    case 'DEBRID_ACCOUNT_UNKNOWN':
      return {
        title: debridErrors.accountUnknown({ service: n }),
        body: debridErrors.otherAccountBody({ service: n }),
        actions: ['sendAgain', 'remove'],
      };
    case 'DEBRID_UNKNOWN':
    default:
      if (service === 'premiumize') {
        return {
          title: debridErrors.premiumResponse,
          body: debridErrors.premiumResponseBody,
          actions: ['downloadWithMaglev', 'remove'],
        };
      }
      return { title: debridErrors.problem({ service: n }), body: direct ? debridErrors.somethingWrong : debridErrors.tryLater, actions: ['tryAgain', 'downloadWithMaglev'] };
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Transfers row and detail screen. Words only; the phase logic is in components/transfers/model.ts.
// ---------------------------------------------------------------------------------------------------------------------

/** What a debrid row or the detail screen can offer. The label is `debridActionLabel`. */
export type DebridRowActionKind =
  | 'fetch'
  | 'maglev'
  | 'remove'
  | 'retry'
  | 'chooseFiles'
  | 'downloadAll'
  | 'pause'
  | 'resume'
  | 'signIn'
  | 'resend'
  | 'disconnect'
  | 'open'
  | 'openFolder'
  | 'share';

/** The error table's action names, as row actions. */
export const ERROR_ACTION_KIND: Record<DebridErrorAction, DebridRowActionKind> = defineCopy('debridActionKind', {
  signInAgain: 'signIn',
  tryAgain: 'retry',
  downloadWithMaglev: 'maglev',
  remove: 'remove',
  disconnect: 'disconnect',
  sendAgain: 'resend',
}, ['signInAgain', 'tryAgain', 'downloadWithMaglev', 'remove', 'disconnect', 'sendAgain']);

/** `onService`: a copy Maglev can't call its own is on the account, so there is nothing left to send. */
export function debridActionLabel(kind: DebridRowActionKind, service: DebridService, onService = false): string {
  switch (kind) {
    case 'fetch':
      return onService ? debridStatus.actionWait({ service: DEBRID_NAMES[service] }) : debridStatus.actionFetch({ service: DEBRID_NAMES[service] });
    case 'maglev':
      return debridStatus.direct;
    case 'remove':
      return debridStatus.remove;
    case 'retry':
      return debridStatus.retry;
    case 'chooseFiles':
      return debridStatus.chooseFiles;
    case 'downloadAll':
      return debridStatus.downloadAll;
    case 'pause':
      return debridStatus.pause;
    case 'resume':
      return debridStatus.resume;
    case 'signIn':
      return debridStatus.signIn;
    case 'resend':
      return debridStatus.sendAgain;
    case 'disconnect':
      return debridStatus.disconnect;
    case 'open':
      return debridStatus.open;
    case 'openFolder':
      return debridStatus.openFolder;
    case 'share':
      return debridStatus.share;
  }
}

/** The status line of a row, one phrase per phase (the error table has the rest). */
export const debridRowCopy = {
  removeChanged: debridStatus.removeChanged,
  removePartial: debridStatus.removePartial,
  removeJobStayed: debridStatus.removeJobStayed,
  removeJobStayedUnconfirmed: debridStatus.removeJobStayedUnconfirmed,
  via: (service: DebridService) => debridStatus.via({ service: DEBRID_NAMES[service] }),
  checking: (service: DebridService) => debridStatus.checking({ service: DEBRID_NAMES[service] }),
  adding: (service: DebridService) => debridStatus.sending({ service: DEBRID_NAMES[service] }),
  /** A create got no answer. Maglev looks for the torrent once the service had time to finish it. */
  addCheck: (service: DebridService, atMs: number, nowMs: number) =>
    debridStatus.addCheck({ service: DEBRID_NAMES[service], mins: Math.max(1, Math.ceil((atMs - nowMs) / 60_000)) }),
  /** Removed while the request was still out: its answer says what there is to remove. */
  waitingForAnswer: (service: DebridService) => debridStatus.waitingAnswer({ service: DEBRID_NAMES[service] }),
  waitingForAnswerNotice: (service: DebridService) => debridStatus.waitingAnswerNotice({ service: DEBRID_NAMES[service] }),
  ask: (service: DebridService, onService = false) =>
    onService ? debridStatus.alreadyThere({ service: DEBRID_NAMES[service] }) : debridStatus.doesNotHave({ service: DEBRID_NAMES[service] }),
  limit: (service: DebridService) => debridStatus.limit({ service: DEBRID_NAMES[service] }),
  fetching: (service: DebridService) => debridStatus.fetching({ service: DEBRID_NAMES[service] }),
  noPeers: (service: DebridService) => debridStatus.noPeers({ service: DEBRID_NAMES[service] }),
  /** A torrent that was already on the account waits for its owner to pick the files there. Maglev doesn't pick for them. */
  chooseOnService: (service: DebridService) => debridStatus.chooseOn({ service: DEBRID_NAMES[service] }),
  choose: (service: DebridService) => debridStatus.ready({ service: DEBRID_NAMES[service] }),
  ready: (service: DebridService) => debridStatus.getLink({ service: DEBRID_NAMES[service] }),
  freshLink: (service: DebridService | null) => (service ? debridStatus.freshLink({ service: DEBRID_NAMES[service] }) : debridStatus.freshLinkGeneric),
  signIn: (service: DebridService) => debridStatus.signInto({ service: DEBRID_NAMES[service] }),
  failed: (service: DebridService) => debridStatus.failed({ service: DEBRID_NAMES[service] }),
  removing: (service: DebridService) => debridStatus.removing({ service: DEBRID_NAMES[service] }),
  done: debridStatus.downloaded,
  paused: debridStatus.paused,
  /** The phone is offline: the transfer waits for its link to come back, nothing is wrong. */
  offline: debridStatus.offline,
  /** "TorBox isn't answering. Trying again in 2 min." `retryAtMs` is the next try; whole minutes, at least 1. */
  notAnswering: (service: DebridService, retryAtMs: number | null, nowMs: number) => {
    const n = DEBRID_NAMES[service];
    if (retryAtMs == null) return debridStatus.notAnswering({ service: n });
    const mins = Math.max(1, Math.ceil((retryAtMs - nowMs) / 60_000));
    return debridStatus.retrying({ service: n, mins });
  },
};

/** The detail screen. */
export const debridDetailCopy = {
  /** Before the engine's first list after a cold start (a notification tap): the job may well be there. */
  loading: debridDetail.loading,
  missingTitle: debridDetail.missingTitle,
  missingBody: debridDetail.missingBody,
  back: debridDetail.back,
  filesHeading: debridDetail.filesHeading,
  noFiles: debridDetail.noFiles,
  askBody: (service: DebridService, direct = true, onService = false) => {
    const name = { service: DEBRID_NAMES[service] };
    if (onService) return direct ? debridDetail.askExistingOrDirect(name) : debridDetail.askExisting(name);
    return direct ? debridDetail.askNewOrDirect(name) : debridDetail.askNew(name);
  },
  moreFiles: debridDetail.moreFiles,
  moreHint: debridDetail.moreHint,
  manageCopy: (service: DebridService) => debridDetail.manage({ service: DEBRID_NAMES[service] }),
  chooseHint: debridDetail.chooseHint,
  chooseStart: (count: number, bytes: string) => (count === 0 ? debridDetail.selectFile : debridDetail.startDownload({ bytes })),
  copyMagnet: debridDetail.copyMagnet,
  magnetCopied: debridDetail.magnetCopied,
  magnetFailed: debridDetail.magnetFailed,
  removeTitle: debridDetail.removeTitle,
  removeAlso: (service: DebridService) => debridDetail.removeAlso({ service: DEBRID_NAMES[service] }),
  /** The torrent was already on the service before Maglev sent it, so Remove leaves that copy alone. */
  removeStays: (service: DebridService) => debridDetail.removeStays({ service: DEBRID_NAMES[service] }),
  removeKeep: debridDetail.removeKeep,
  removeDelete: debridDetail.removeDelete,
  checkCopies: (service: DebridService) => debridDetail.checkCopies({ service: DEBRID_NAMES[service] }),
  stillOnService: (service: DebridService) =>
    service === 'premiumize' ? debridDetail.stillOnPremiumize : debridDetail.stillOnService({ service: DEBRID_NAMES[service] }),
  openService: (service: DebridService) => debridDetail.openService({ service: DEBRID_NAMES[service] }),
  archives: (n: number, ext: string) => debridDetail.archives(n, { ext }),
  fileSkipped: debridDetail.fileSkipped,
  fileWaiting: debridDetail.fileWaiting,
  handedToMaglev: debridDetail.handedToMaglev,
  handedMayStay: (service: DebridService) => debridDetail.handedMayStay({ service: DEBRID_NAMES[service] }),
  actionFailed: debridDetail.actionFailed,
  viaLine: (service: DebridService) => debridStatus.via({ service: DEBRID_NAMES[service] }),
};

/**
 * The line on the Remove sheet about the service's copy: a torrent Maglev put there comes off again (until the job is
 * over); one that was already there stays. Null when an older engine did not say, or nothing is left to say.
 */
export function debridRemoveNote(job: { service: DebridService; phase: string; addedByMaglev?: boolean; retainedSelection?: boolean; onService?: boolean }): string | null {
  if (job.retainedSelection) return debridDetail.copyStays({ service: DEBRID_NAMES[job.service] });
  if (job.service === 'premiumize') {
    if (job.phase === 'done') return null;
    if (job.addedByMaglev) {
      return debridDetail.premiumizeRemoveNote;
    }
    if (job.phase === 'failed' || job.phase === 'adding' || job.addedByMaglev == null) {
      return debridDetail.premiumizeCheckNote;
    }
    return null;
  }
  if (job.addedByMaglev === true) return job.phase !== 'done' ? debridDetailCopy.removeAlso(job.service) : null;
  if (job.addedByMaglev === false) {
    // Nothing was sent yet, so there is nothing to say about a copy.
    if (job.onService === false) return null;
    return debridDetailCopy.removeStays(job.service);
  }
  return null;
}

/** Service sites the detail screen can open ("It's still on TorBox"). Plain pages, no account data. */
export const DEBRID_SITES: Record<DebridService, string> = {
  torbox: 'https://torbox.app',
  alldebrid: 'https://alldebrid.com',
  realdebrid: 'https://real-debrid.com',
  offcloud: 'https://offcloud.com',
  premiumize: 'https://www.premiumize.me',
};

/** What a failed call says: the error table's title for a debrid code, else the plain "couldn't do that". Never the engine's own text. */
export function debridFailText(code: string | undefined, service: DebridService): string {
  return code && isDebridCode(code) ? debridErrorCopy(code, service).title : debridDetailCopy.actionFailed;
}
