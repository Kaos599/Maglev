import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg, plural } from '../utils/i18n/messages.ts';

export const unitsCopy = defineCopy('units', {
  bytes: {
    bytes: msg<{ n: string }>('{{n}} B'),
    kilobytes: msg<{ n: string }>('{{n}} KB'),
    megabytes: msg<{ n: string }>('{{n}} MB'),
    gigabytes: msg<{ n: string }>('{{n}} GB'),
    terabytes: msg<{ n: string }>('{{n}} TB'),
  },
  speed: {
    bytes: msg<{ n: string }>('{{n}} B/s'),
    kilobytes: msg<{ n: string }>('{{n}} KB/s'),
    megabytes: msg<{ n: string }>('{{n}} MB/s'),
    gigabytes: msg<{ n: string }>('{{n}} GB/s'),
    terabytes: msg<{ n: string }>('{{n}} TB/s'),
  },
  estimated: msg<{ n: string }>('~{{n}}'),
  compactAmount: msg<{ done: string; total: string; approx: string }>('{{done}}/{{approx}}{{total}}'),
  bitrate: {
    unknown: 'Bitrate unknown',
    belowKilobit: '<1 kbps',
    kilobits: msg<{ n: number }>('{{n}} kbps'),
    megabits: msg<{ n: string }>('{{n}} Mbps'),
  },
  percent: msg<{ n: string }>('{{n}}%'),
  eta: {
    unknown: '—', // The transfer rows use this placeholder to clear their last ETA.
    compactSeconds: msg<{ seconds: string }>('{{seconds}}s'),
    compactMinutesSeconds: msg<{ minutes: number; seconds: string }>('{{minutes}}m {{seconds}}s'),
    compactHoursMinutes: msg<{ hours: number; minutes: number | string }>('{{hours}}h {{minutes}}m'),
    underMinute: '<1 min',
    minutes: plural({ one: '{{count}} min', other: '{{count}} min' }),
    hours: plural({ one: '{{count}} h', other: '{{count}} h' }),
    hourMinutes: msg<{ hours: string; minutes: string }>('{{hours}} {{minutes}}'),
    overDay: 'over a day',
  },
} as const, ['eta.unknown']);
