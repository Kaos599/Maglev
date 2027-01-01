import type { EngineResult } from '../modules/maglev-engine/src/MaglevEngine.types';

export const mediaHelp = {
  missing: 'Missing a video?',
  failed: 'Why did this fail?',
  refused: 'The site refused this download. The video may still play on the page.',
  back: 'Back to page',
  hide: 'Hide details',
  none: 'No video link is listed. Play the video, then scan the page again. Some players never share a download link.',
  hidden: 'A video or stream is hidden. Check your filters and the option to show small files.',
  unreadable: 'Maglev found the stream but couldn’t read its playlist.',
};

type Failure = Extract<EngineResult, { ok: false }>;

/** A rejected playlist request says nothing about whether the site allows playback. */
export function isPlaylistRefusal({ code, mediaStage, mediaReason, httpStatus }: Failure): boolean {
  return (code === 'LINK_REFUSED' || code === 'HTTP_STATUS') && httpStatus === 403 &&
    mediaReason === 'http' && (mediaStage === 'root' || mediaStage === 'quality');
}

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
  const stage = mediaStage === 'quality' ? 'Video quality' : mediaStage === 'root' ? 'Playlist' : 'Stream';
  const reason = mediaReason ?? fallbackReason(code);
  let detail: string;
  switch (reason) {
    case 'empty': detail = 'The playlist has no playable entries.'; break;
    case 'nested': detail = 'The site sent another quality list instead of the video parts.'; break;
    case 'changed_init': detail = 'The stream changes how its parts start. Maglev can’t join them.'; break;
    case 'page': detail = 'The site sent a web page instead of a playlist. Open the page and play the video again.'; break;
    case 'live': detail = 'This stream is live. Try again when a recording is available.'; break;
    case 'protected': detail = 'This stream is protected. Check the site for a download option.'; break;
    case 'unsupported': detail = 'Maglev found a stream but can’t save this format.'; break;
    case 'network': detail = 'Maglev couldn’t reach the site. Check your connection and try again.'; break;
    case 'too_large': detail = 'The playlist exceeds the size Maglev can read.'; break;
    case 'http':
      detail = httpStatus && Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599
        ? `The site returned error ${httpStatus}. Try playing the video again.`
        : 'The site didn’t send the playlist. Try playing the video again.';
      break;
    default: detail = mediaHelp.unreadable;
  }
  return `${stage} · ${detail}`;
}
