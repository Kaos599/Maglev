/**
 * State machine for the self-updating lists. Pure: no React Native
 * imports, so Node tests run it. Two halves report on their own, so one failing never blocks the other:
 *
 *   sources: Idle -> Checking -> Verifying -> Applied(changed n) | Unchanged | Rejected(signature|schema|serial)
 *                                            | Failed(network|http|blocked|storage)
 *   ad list: Idle -> Downloading -> Updated(domains) | NotModified | Failed(network|http|blocked|invalid)
 *                                 | Skipped (no browser to block for, the run waits for it, or a list that is on isn't in use yet)
 *                  Idle -> Skipped (automatic check on a metered link)
 *            A Skipped from a manual check with no browser carries reason 'noBrowser', which the lists screen words.
 */

export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export type RejectedWhy = 'signature' | 'schema' | 'serial';
export type FailedWhy = 'network' | 'http' | 'blocked';

export type SourcesState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'verifying' }
  | { kind: 'applied'; changed: number }
  | { kind: 'unchanged' }
  | { kind: 'rejected'; why: RejectedWhy }
  | { kind: 'failed'; why: FailedWhy | 'storage' };

export type AdState =
  | { kind: 'idle' }
  | { kind: 'downloading' }
  | { kind: 'updated'; domains: number }
  | { kind: 'notModified' }
  | { kind: 'skipped'; reason?: 'noBrowser' }
  | { kind: 'failed'; why: FailedWhy | 'invalid' };

export interface ListsState {
  sources: SourcesState;
  ad: AdState;
  /** Until automatic work actually starts, reservations leave the previous row results visible. */
  sourcesPending?: boolean;
  adPending?: boolean;
  /** A native guard may still defer the automatic run after dispatch. */
  adBeforeAutomatic?: AdState;
  sourcesBeforeAutomatic?: SourcesState;
}

export const initialState: ListsState = { sources: { kind: 'idle' }, ad: { kind: 'idle' } };

export type SourcesResult = Extract<SourcesState, { kind: 'applied' | 'unchanged' | 'rejected' | 'failed' }>;
export type AdResult = Extract<AdState, { kind: 'updated' | 'notModified' | 'skipped' | 'failed' }>;

export type ListsEvent =
  /** A check begins: the sources half moves to Checking. A combined check needs both rows free. `keepAd` leaves the ad list's last result in place (a sources-only check). */
  | { type: 'start'; keepAd?: boolean }
  | { type: 'reserveAutomatic'; sources: boolean; ad: boolean }
  | { type: 'beginReserved'; row: 'sources' | 'ad' }
  /** Release only the rows that have not started work. */
  | { type: 'cancelAutomatic' }
  /** The file and its signature arrived. */
  | { type: 'fetched' }
  | { type: 'sourcesResult'; result: SourcesResult }
  /** The ad list download begins. A combined check waits for its sources first. */
  | { type: 'adStart' }
  | { type: 'adResult'; result: AdResult; deferred?: boolean };

export const sourcesBusy = (s: ListsState): boolean => s.sourcesPending === true || s.sources.kind === 'checking' || s.sources.kind === 'verifying';
export const adBusy = (s: ListsState): boolean => s.adPending === true || s.ad.kind === 'downloading';
export const busy = (s: ListsState, part: 'sources' | 'ad' | 'both' = 'both'): boolean =>
  (part !== 'ad' && sourcesBusy(s)) || (part !== 'sources' && adBusy(s));

export function reduce(state: ListsState, e: ListsEvent): ListsState {
  switch (e.type) {
    case 'start':
      if (busy(state, e.keepAd ? 'sources' : 'both')) return state;
      if (e.keepAd) return { ...state, sources: { kind: 'checking' } };
      return { sources: { kind: 'checking' }, ad: { kind: 'idle' }, adPending: true };
    case 'fetched':
      return state.sources.kind === 'checking' ? { ...state, sources: { kind: 'verifying' } } : state;
    case 'reserveAutomatic':
      if ((e.sources && sourcesBusy(state)) || (e.ad && adBusy(state))) return state;
      return { ...state, sourcesPending: e.sources, adPending: e.ad };
    case 'beginReserved':
      if (e.row === 'sources') {
        return state.sourcesPending ? { ...state, sourcesPending: false, sourcesBeforeAutomatic: state.sources, sources: { kind: 'checking' } } : state;
      }
      return state.adPending ? { ...state, adPending: false, adBeforeAutomatic: state.ad, ad: { kind: 'downloading' } } : state;
    case 'cancelAutomatic':
      return state.sourcesPending || state.adPending ? { ...state, sourcesPending: false, adPending: false } : state;
    case 'sourcesResult':
      if (!sourcesBusy(state)) return state;
      if (state.sourcesBeforeAutomatic) {
        const { sourcesBeforeAutomatic, ...rest } = state;
        const held = e.result.kind === 'failed' && e.result.why === 'blocked';
        return { ...rest, sources: held ? sourcesBeforeAutomatic : e.result };
      }
      return { ...state, sources: e.result };
    case 'adStart':
      if (state.ad.kind === 'downloading' || (state.adPending && sourcesBusy(state))) return state;
      return { ...state, adPending: false, ad: { kind: 'downloading' } };
    case 'adResult':
      if (state.adBeforeAutomatic) {
        const { adBeforeAutomatic, ...rest } = state;
        return { ...rest, ad: e.deferred && adBeforeAutomatic.kind !== 'idle' ? adBeforeAutomatic : e.result };
      }
      // A network skip before dispatch has no new result to replace the visible one.
      if (state.adPending && state.ad.kind !== 'idle' && e.result.kind === 'skipped') {
        return { ...state, adPending: false };
      }
      if (adBusy(state)) return { ...state, adPending: false, ad: e.result };
      // Skipped needs no download: it is reported straight from Idle.
      return e.result.kind === 'skipped' && !sourcesBusy(state) ? { ...state, ad: e.result } : state;
  }
}

/** The 24 h gate for the automatic check. A clock that went backwards counts as due. */
export function autoCheckDue(args: { now: number; lastListCheckAt: number | null; autoCheck: boolean }): boolean {
  if (!args.autoCheck) return false;
  return args.lastListCheckAt === null || args.lastListCheckAt > args.now || args.now - args.lastListCheckAt >= CHECK_INTERVAL_MS;
}

/** What a fetched, verified file means for the stored serial: a serial that goes backwards is rejected. */
export function serialDecision(fileSerial: number, appliedSerial: number): 'apply' | 'unchanged' | 'rollback' {
  if (fileSerial > appliedSerial) return 'apply';
  return fileSerial === appliedSerial ? 'unchanged' : 'rollback';
}

export interface ListsNet {
  connected: boolean;
  metered: boolean;
  wifiOrEthernet: boolean;
  vpn: boolean;
}
export type NetRules = { wifiOnly: boolean; vpnOnly: boolean };

/**
 * Whether the network rules let the check go out at all: offline is 'network', Wi-Fi only on a metered link or VPN
 * only without a VPN is 'blocked' (the same two settings search honours).
 */
export function netVerdict(net: ListsNet | null, rules: NetRules): 'ok' | 'network' | 'blocked' {
  if (!net || !net.connected) return 'network';
  if (rules.wifiOnly && (net.metered || !net.wifiOrEthernet)) return 'blocked';
  if (rules.vpnOnly && !net.vpn) return 'blocked';
  return 'ok';
}

/** The ad list downloads on its own only on an unmetered link; a manual check allows a metered one. */
export function adListAllowed(net: ListsNet | null, rules: NetRules, manual: boolean): boolean {
  if (netVerdict(net, rules) !== 'ok' || net === null) return false;
  return manual || !net.metered;
}
