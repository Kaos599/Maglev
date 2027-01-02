import { readoutCopy } from './readoutCopy.ts';
import type { EngineResult } from '../modules/maglev-engine/src/MaglevEngine.types';

const C = readoutCopy.media;

export const mediaHelp = C.help;

type Failure = Extract<EngineResult, { ok: false }>;

function fallbackReason(code: Failure['code']): Failure['mediaReason'] {
  switch (code) {
    case 'STREAM_PROTECTED': return 'protected';
    case 'STREAM_LIVE': return 'live';
    case 'STREAM_UNSUPPORTED': return 'unsupported';
    case 'NETWORK': case 'TIMEOUT': return 'network';
    case 'PAGE_INSTEAD': case 'NOT_A_FILE': return 'page';
    case 'HTTP_STATUS': case 'LINK_REFUSED': case 'AUTH_REQUIRED': return 'http';
  }
}

/** Only app-owned text and a validated status can appear here, even with an older engine. */
export function explainStreamFailure({ mediaStage, mediaReason, code, httpStatus }: Failure): string {
  const stage = mediaStage === 'quality' ? C.quality : mediaStage === 'root' ? C.playlist : C.stream;
  const reason = mediaReason ?? fallbackReason(code);
  let detail: string;
  switch (reason) {
    case 'empty': detail = C.empty; break;
    case 'nested': detail = C.nested; break;
    case 'changed_init': detail = C.changedInit; break;
    case 'page': detail = C.page; break;
    case 'live': detail = C.live; break;
    case 'protected': detail = C.protected; break;
    case 'unsupported': detail = C.unsupported; break;
    case 'network': detail = C.network; break;
    case 'too_large': detail = C.tooLarge; break;
    case 'http':
      detail = httpStatus && Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599
        ? C.http({ status: httpStatus })
        : C.httpUnknown;
      break;
    default: detail = mediaHelp.unreadable;
  }
  return C.diagnostic({ stage, detail });
}
